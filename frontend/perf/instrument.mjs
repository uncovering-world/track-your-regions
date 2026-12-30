/**
 * What `use.mjs` puts into a page before its first script: it notes when the
 * page answers an input and how evenly its frames come.
 *
 * The browser runs this function by its text (`addInitScript`), so it uses
 * nothing from outside itself. It leaves the app as it is: the map is found
 * through React's own record of the element it draws in, which a production
 * build keeps too, so an older version can be measured without being changed.
 */
export function instrument() {
  /** What a hovered place's ring is drawn from, on a region's map and on the world's. */
  const RINGS = ['exp-hover', 'world-hover'];
  /** The layers a place's dot is drawn by. */
  const DOTS = ['exp-markers-points', 'exp-turning-small', 'exp-turning-full', 'world-points-markers', 'world-points-capped'];
  /** How long an answer is waited for before the page counts as not having given one. */
  const PATIENCE_MS = 3000;

  const events = [];
  const longFrames = [];
  const movement = { isOn: false, last: 0, gaps: [], draws: 0 };
  let map = null;
  let isRegionMarked = false;
  let armed = null;

  const noteEvent = ({ name, interactionId, startTime, processingEnd, duration }) => {
    events.push({ name, interactionId, codeMs: processingEnd - startTime, duration });
  };
  const noteLongFrame = ({ startTime, duration, blockingDuration, scripts }) => {
    longFrames.push({
      startTime,
      duration,
      blockingDuration,
      scripts: scripts.map((script) => ({
        invoker: script.invoker,
        url: script.sourceURL,
        name: script.sourceFunctionName,
        at: script.sourceCharPosition,
        duration: script.duration,
        layout: script.forcedStyleAndLayoutDuration,
      })),
    });
  };
  const eventWatch = new PerformanceObserver((list) => list.getEntries().forEach(noteEvent));
  const frameWatch = new PerformanceObserver((list) => list.getEntries().forEach(noteLongFrame));
  eventWatch.observe({ type: 'event', durationThreshold: 16 });
  frameWatch.observe({ type: 'long-animation-frame' });
  const flush = () => {
    eventWatch.takeRecords().forEach(noteEvent);
    frameWatch.takeRecords().forEach(noteLongFrame);
  };

  /** Runs `then` once the frame now being made has been handed over to be shown. */
  const afterThisFrame = (then) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => { port1.close(); then(performance.now()); };
    port2.postMessage(null);
  };

  // Asked of the sources and not of the screen: MapLibre finds nothing in a box that reaches past the globe's edge.
  const ringNow = () => RINGS.filter((id) => map?.getSource(id)).flatMap((id) => map.querySourceFeatures(id))
    .map(({ geometry }) => geometry.coordinates.map((degrees) => degrees.toFixed(4)).join()).sort((a, b) => a.localeCompare(b)).join(' ');
  const isDrawn = (id) => {
    const layer = map.getLayer(id);
    const zoom = map.getZoom();
    return Boolean(layer) && zoom >= (layer.minzoom ?? 0) && zoom < (layer.maxzoom ?? 24)
      && map.querySourceFeatures(layer.source, { sourceLayer: layer.sourceLayer }).length > 0;
  };
  const wordsOf = (selector) => [...document.querySelectorAll(selector)].slice(0, 12)
    .map((element) => `${element.dataset.place ?? ''} ${element.textContent}`).join('|');

  const settleWait = (name) => {
    if (!armed || armed.t0 === null || !armed.waits.has(name)) return;
    armed.waits.delete(name);
    const { t0, answers, done } = armed;
    const isLast = armed.waits.size === 0;
    afterThisFrame((now) => {
      answers[name] = now - t0;
      if (isLast) done();
    });
  };
  const isThere = ({ appears, goes, changes, before }) => {
    if (appears) return document.querySelector(appears) !== null;
    if (goes) return document.querySelector(goes) === null;
    const now = changes ? wordsOf(changes) : '';
    return now !== '' && now !== before;
  };
  const look = () => {
    if (!armed) return;
    for (const [name, wait] of [...armed.waits]) {
      if (!wait.map && isThere(wait)) settleWait(name);
    }
    if (armed?.waits.size > 0) requestAnimationFrame(look);
  };
  /** The map has drawn: the ring or the region it was waited for may be in this frame. */
  const mapDrew = () => {
    if (movement.isOn) movement.draws += 1;
    if (!armed) return;
    for (const [name, wait] of [...armed.waits]) {
      if (wait.map === 'region' && isRegionMarked) settleWait(name);
      if (wait.map === 'ring') {
        const ring = ringNow();
        if (ring !== '' && ring !== wait.before) settleWait(name);
      }
    }
  };

  const mapOf = (element) => {
    const key = Object.keys(element).find((name) => name.startsWith('__reactFiber$'));
    for (let hook = element[key]?.return?.memoizedState; hook; hook = hook.next) {
      if (typeof hook.memoizedState?.map?.queryRenderedFeatures === 'function') return hook.memoizedState.map;
    }
    return null;
  };

  const nextFrame = (now) => {
    if (!movement.isOn) return;
    if (movement.last > 0) movement.gaps.push(now - movement.last);
    movement.last = now;
    requestAnimationFrame(nextFrame);
  };

  window.__use = {
    /** Finds the map on screen and listens to it. A page that shows another one is asked again. */
    holdMap() {
      const element = document.querySelector('.maplibregl-map');
      const found = element && mapOf(element);
      if (!found) return false;
      if (found === map) return true;
      map = found;
      map.on('render', mapDrew);
      const setState = map.setFeatureState;
      map.setFeatureState = function markedState(target, state) {
        if (state?.hovered === true) isRegionMarked = true;
        return setState.call(this, target, state);
      };
      return true;
    },
    isMapStill: () => map.loaded() && !map.isMoving(),
    camera: () => ({ center: map.getCenter().toArray(), zoom: map.getZoom() }),
    moveCamera: ({ center, zoom }) => { map.jumpTo({ center, zoom }); },
    layersDrawn: (ids) => ids.filter(isDrawn),

    /** Dots that answer for themselves where they stand, far enough apart to be told apart, in one order for one map. */
    dots(count) {
      const layers = DOTS.filter((id) => map.getLayer(id));
      const canvas = map.getCanvas().getBoundingClientRect();
      const chosen = [];
      const drawn = map.queryRenderedFeatures({ layers })
        .map(({ properties, geometry }) => ({ id: properties.experienceId, place: geometry.coordinates, at: map.project(geometry.coordinates) }))
        .sort((a, b) => a.id - b.id || a.at.x - b.at.x);
      for (const { id, place, at } of drawn) {
        const [x, y] = [canvas.left + at.x, canvas.top + at.y];
        const isOpen = document.elementFromPoint(x, y) === map.getCanvas();
        const isApart = chosen.every((dot) => Math.hypot(dot.x - x, dot.y - y) > 40);
        if (isOpen && isApart && map.queryRenderedFeatures(at, { layers })[0]?.properties.experienceId === id) chosen.push({ id, place, x, y });
        if (chosen.length === count) break;
      }
      return chosen;
    },

    /** Notes the next input of one type, and when the page has shown everything `waits` names. */
    arm(type, waits) {
      events.length = 0;
      isRegionMarked = false;
      const held = Object.entries(waits).map(([name, wait]) => {
        if (wait.map === 'ring') return [name, { ...wait, before: ringNow() }];
        return [name, wait.changes ? { ...wait, before: wordsOf(wait.changes) } : wait];
      });
      const mine = { t0: null, waits: new Map(held), answers: {} };
      mine.answered = new Promise((resolve) => { mine.done = resolve; });
      armed = mine;
      window.addEventListener(type, (event) => {
        mine.t0 = event.timeStamp;
        requestAnimationFrame(look);
      }, { capture: true, once: true });
    },
    /** What `arm` waited for, in milliseconds from the input; an answer that never came is left out. */
    async answers() {
      const mine = armed;
      await Promise.race([mine.answered, new Promise((resolve) => { setTimeout(resolve, PATIENCE_MS); })]);
      armed = null;
      return mine.answers;
    },
    /**
     * The events of the last click, as Event Timing gives them: only once the
     * paint they waited for is on screen, which can be long after. A click the
     * browser stays silent of for all that time was over within 16 ms.
     */
    async events() {
      const isKnown = () => events.some(({ name, interactionId }) => name === 'click' && interactionId > 0);
      for (const deadline = performance.now() + PATIENCE_MS; !isKnown() && performance.now() < deadline;) {
        await new Promise((resolve) => { setTimeout(resolve, 100); });
        flush();
      }
      return [...events];
    },

    startMovement() {
      flush();
      longFrames.length = 0;
      Object.assign(movement, { isOn: true, last: 0, gaps: [], draws: 0 });
      requestAnimationFrame(nextFrame);
    },
    async endMovement() {
      movement.isOn = false;
      await new Promise((resolve) => { setTimeout(resolve, 100); });
      flush();
      return { gaps: movement.gaps, draws: movement.draws, longFrames: [...longFrames] };
    },
  };
}
