/**
 * Plays a traveller at one page of the map screen: clicks, hovers, scrolls and
 * drags with real input events, and notes how the page answered each
 * (`instrument.mjs`). What is played, in which order, is `useScenarios.mjs`.
 */
import { blame, inputFigures, middleAnswer, movementFigures } from './useFigures.mjs';

/** A 60 Hz mouse reports about as often as the screen draws. */
const STEP_MS = 16;
/** How long the pointer rests on a row or a dot once it has answered: longer than the wait before its picture is asked for. */
const REST_MS = 200;
/** How many times a hover is played, over the same few rows again where a list shows no more. */
const HOVERS = 12;
/** Where the pointer waits between two actions: over the header, which answers nothing. */
const ASIDE = [700, 4];

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * `named` turns a script of a long frame into words. What was measured is
 * collected in `samples`, one entry an action.
 */
export function createPlayer({ page, session, named }) {
  const samples = [];
  let shows = '';

  const inPage = (method, ...given) => page.evaluate(([name, args]) => window.__use[name](...args), [method, given]);
  const note = (action, figures, more = {}) => { samples.push({ shows, action, figures, ...more }); };

  /** The map has all it draws and stands still, and so has the panel. */
  async function settle() {
    await page.waitForFunction(() => window.__use.holdMap() && window.__use.isMapStill(), undefined, { timeout: 45_000 });
    await pause(700);
    await page.waitForFunction(() => window.__use.isMapStill(), undefined, { timeout: 45_000 });
  }

  /**
   * The middle of `target`, once it stands still: a menu grows as it opens, and
   * its rows with it. Asked over two frames, since between two late frames
   * everything seems to stand.
   */
  async function centreOf(target) {
    await target.waitFor({ state: 'visible', timeout: 20_000 });
    for (let look = 0; look < 40; look += 1) {
      const middle = await target.evaluate(async (element) => {
        const nextFrame = () => new Promise((resolve) => { requestAnimationFrame(resolve); });
        const middleNow = () => { const { x, y, width, height } = element.getBoundingClientRect(); return [x + width / 2, y + height / 2]; };
        const before = middleNow();
        await nextFrame();
        await nextFrame();
        const isMoving = document.getAnimations().some(({ effect }) => effect?.target?.contains(element));
        const now = middleNow();
        return isMoving || now.join() !== before.join() ? null : now;
      });
      if (middle !== null) return middle;
    }
    throw new Error(`nothing that stands still to point at: ${target}`);
  }

  async function press(target) {
    await page.mouse.click(...await centreOf(target));
  }

  /** Presses `target` and times the answer; every wait of `waits` is a thing the click has to bring. */
  async function click(action, target, waits) {
    const at = await centreOf(target);
    await page.mouse.move(...at);
    await pause(REST_MS);
    await inPage('arm', 'click', waits);
    await page.mouse.click(...at);
    const answers = await inPage('answers');
    const { paint, code } = inputFigures(await inPage('events'));
    note(action, { paint, code, ...answers }, { asked: Object.keys(waits) });
  }

  /** Rests the pointer on each target in turn: `waitsOf` says what has to light up for one. */
  async function hover(action, targets, waitsOf) {
    if (targets.length < 3) throw new Error(`${action}: only ${targets.length} to point at`);
    await page.mouse.move(...ASIDE);
    await pause(REST_MS);
    const all = [];
    for (let turn = 0; turn < HOVERS; turn += 1) {
      const target = targets[turn % targets.length];
      await inPage('arm', 'mousemove', waitsOf(target));
      await page.mouse.move(target.x, target.y);
      all.push(await inPage('answers'));
      await pause(REST_MS);
    }
    const names = Object.keys(waitsOf(targets[0]));
    note(action, Object.fromEntries(names.map((name) => [name, middleAnswer(all.map((answers) => answers[name]))])), { asked: names, all });
    await page.mouse.move(...ASIDE);
  }

  /** The rows of a list that are in sight, from the top. */
  const rows = (selector) => page.evaluate(([wanted, count]) => {
    const found = [];
    for (const row of document.querySelectorAll(wanted)) {
      const { left, top, width, height } = row.getBoundingClientRect();
      const [x, y] = [left + width / 2, top + height / 2];
      if (row.contains(document.elementFromPoint(x, y))) found.push({ id: row.dataset.place ?? row.closest('[data-region-index]').dataset.regionIndex, x, y });
    }
    return found.slice(0, count);
  }, [selector, HOVERS]);

  /** Plays `play` and notes the frames that came meanwhile. The camera stands where it stood once it is over. */
  async function move(action, play) {
    await settle();
    const camera = await inPage('camera');
    await inPage('startMovement');
    const before = await workDone(session);
    await play();
    await pause(300);
    const after = await workDone(session);
    const movement = await inPage('endMovement');
    note(action, movementFigures(movement, after - before), { draws: movement.draws, longFrames: await blameOf(movement.longFrames) });
    await page.mouse.move(...ASIDE);
    await inPage('moveCamera', camera);
    await settle();
  }

  async function blameOf(longFrames) {
    await named.read(longFrames);
    return { count: longFrames.length, longest: Math.max(0, ...longFrames.map(({ duration }) => duration)), scripts: blame(longFrames, named) };
  }

  /** Moves the pointer along a line, a step a frame. */
  async function glide([fromX, fromY], [toX, toY], steps) {
    for (let step = 0; step <= steps; step += 1) {
      const done = step / steps;
      const next = pause(STEP_MS);
      await page.mouse.move(fromX + (toX - fromX) * done, fromY + (toY - fromY) * done);
      await next;
    }
  }

  async function wheel(turns, by, apart) {
    for (let turn = 0; turn < turns; turn += 1) {
      const next = pause(apart);
      await page.mouse.wheel(0, by);
      await next;
    }
  }

  const mapBox = () => page.locator('canvas.maplibregl-canvas').first().boundingBox();
  async function onMap(acrossShare, downShare) {
    const { x, y, width, height } = await mapBox();
    return [x + width * acrossShare, y + height * downShare];
  }

  return {
    samples,
    page,
    settle,
    press,
    click,
    rows,
    setShows(words) { shows = words; },
    dots: () => inPage('dots', HOVERS),
    moveCamera: async (camera) => { await inPage('moveCamera', { ...await inPage('camera'), ...camera }); await settle(); },
    hover,
    drawn: (ids) => inPage('layersDrawn', ids),
    sweepList: (action, targets) => move(action, () => glide([targets[0].x, targets[0].y], [targets.at(-1).x, targets.at(-1).y], 60)),
    async scroll(action, target) {
      const at = await centreOf(target);
      await page.mouse.move(...at);
      await move(action, async () => { await page.mouse.move(...at); await wheel(40, 240, 32); });
      await target.evaluate((element) => { element.scrollTop = 0; });
      await settle();
    },
    sweepMap: async (action) => { const ends = [await onMap(0.2, 0.35), await onMap(0.8, 0.65)]; await move(action, () => glide(...ends, 90)); },
    async drag(action) {
      const [from, to] = [await onMap(0.65, 0.6), await onMap(0.35, 0.4)];
      await page.mouse.move(...from);
      await move(action, async () => {
        await page.mouse.move(...from);
        await page.mouse.down();
        await glide(from, to, 60);
        await page.mouse.up();
      });
    },
    async zoom(action) {
      const at = await onMap(0.5, 0.5);
      await page.mouse.move(...at);
      await move(action, async () => {
        await page.mouse.move(...at);
        await wheel(12, -100, 50);
        await wheel(12, 100, 50);
      });
    },
  };
}

/** The processor time the tab's main thread has given to script, style and layout so far, in milliseconds. */
async function workDone(session) {
  const { metrics } = await session.send('Performance.getMetrics');
  const of = (wanted) => metrics.find(({ name }) => name === wanted).value;
  return (of('ScriptDuration') + of('RecalcStyleDuration') + of('LayoutDuration')) * 1000;
}
