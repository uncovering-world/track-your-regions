import { describe, it, expect } from 'vitest';
import { experienceIdsInView, pointCount, shapeMeetsView } from './inView';
import type { ViewBounds } from '../../utils/viewBounds';
import type { Experience, ExperienceLocation, GroundShape, HeldGround } from '../../api/experiences';

const exp = (id: number, longitude: number, latitude: number) =>
  ({ id, name: `E${id}`, longitude, latitude } as Experience);
const place = (id: number, longitude: number, latitude: number, in_region = true) =>
  ({ id, longitude, latitude, in_region } as ExperienceLocation);

/** Prague at street zoom, the view #553 was reported from. */
const PRAGUE: ViewBounds = { west: 14.35, south: 50.05, east: 14.50, north: 50.11 };

describe('pointCount', () => {
  // Three towers of a group of Prague and Brno, the first of them on the list by itself.
  const group = { ...exp(1, 0, 0), has_parts: true } as Experience;
  const pins = { 1: [place(2, 14.42, 50.08), place(3, 14.44, 50.09), place(4, 16.6, 49.2)], 2: [place(2, 14.42, 50.08)] };

  it('counts a place of parts at each of them, and a pin of two places once', () => {
    expect(pointCount([group, exp(2, 14.42, 50.08), exp(5, 14.4, 50.07)], pins, null)).toBe(4);
  });

  it('counts no point for a place with no coordinate, which the map does not draw', () => {
    expect(pointCount([group, { id: 9, name: 'Unlocated', longitude: null, latitude: null } as Experience], pins, null)).toBe(3);
  });

  it('counts only what the view shows, where the pin of an outline stands', () => {
    expect(pointCount([group], pins, PRAGUE)).toBe(2);
    expect(pointCount([group], pins, PRAGUE, { 3: { pin: [16, 49] } })).toBe(1);
  });
});

describe('experienceIdsInView', () => {
  it('holds an object when any one of its places is in view', () => {
    // A serial nomination is here as soon as one of its places is on screen — the
    // Rock Art of the Mediterranean Basin draws 734 of them in Europe, and a
    // planner looking at a city means the one in front of them.
    const ids = experienceIdsInView(
      [exp(1, 0, 0)],
      { 1: [place(10, 100, 40), place(11, 14.42, 50.087), place(12, -70, -30)] },
      PRAGUE,
    );
    expect(ids.has(1)).toBe(true);
  });

  it('drops an object whose every place is elsewhere', () => {
    const ids = experienceIdsInView(
      [exp(1, 14.42, 50.087)],
      { 1: [place(10, 100, 40)] },
      PRAGUE,
    );
    // Its own coordinate is in view, but it is not what the map draws for it:
    // the pins are at its places, and none of them is here.
    expect(ids.has(1)).toBe(false);
  });

  it('falls back to the object’s own point when the batch holds no place for it', () => {
    // That is the stand-in pin the marker builder draws, so the list must agree
    // with it — hiding a row whose pin the reader can see is the failure this
    // replaces, not a smaller version of it.
    const ids = experienceIdsInView([exp(1, 14.42, 50.087)], {}, PRAGUE);
    expect(ids.has(1)).toBe(true);
  });

  it('asks the same subset the map draws: in-region places when there are any', () => {
    // `representablePlaces` prefers the places inside this region; an out-of-region
    // place is not drawn here, so it cannot put the row in view either.
    const ids = experienceIdsInView(
      [exp(1, 0, 0)],
      { 1: [place(10, 100, 40, true), place(11, 14.42, 50.087, false)] },
      PRAGUE,
    );
    expect(ids.has(1)).toBe(false);
  });

  it('uses every place when none of them is in this region', () => {
    const ids = experienceIdsInView(
      [exp(1, 0, 0)],
      { 1: [place(10, 14.42, 50.087, false)] },
      PRAGUE,
    );
    expect(ids.has(1)).toBe(true);
  });

  it('answers with the ids in view and nothing else', () => {
    const ids = experienceIdsInView(
      [exp(1, 14.42, 50.087), exp(2, 2.35, 48.85), exp(3, 14.40, 50.09)],
      {},
      PRAGUE,
    );
    expect([...ids].sort()).toEqual([1, 3]);
  });

  it('keeps a whole whose parts the batch does not hold, which draws no pin to be out of view', () => {
    // A whole has no point of its own (#2122): with none of its parts at hand
    // the map draws nothing for it, and the list keeps the row rather than
    // hiding it for a pin that is nowhere.
    const whole = { ...exp(1175, 0, 0), has_parts: true, longitude: null, latitude: null } as Experience;
    expect(experienceIdsInView([whole], {}, PRAGUE).has(1175)).toBe(true);
    // Its parts at hand, it is in view where one of them is.
    expect(experienceIdsInView([whole], { 1175: [place(10, -5.99, 37.39)] }, PRAGUE).has(1175)).toBe(false);
  });

  it("keeps a serial site whose part's own outline meets the view, its pin elsewhere (ADR-0242)", () => {
    // Waldsiedlung Zehlendorf, one of the Berlin estates: zoomed to its eastern
    // edge, its pin is off screen while its outline crosses the view.
    const berlin = { ...exp(552, 0, 0), has_parts: true, longitude: null, latitude: null } as Experience;
    const zehlendorf: HeldGround = {
      shape: 'area', pin: [13.2420, 52.4440], extent: [13.2330, 52.4400, 13.2560, 52.4480], shape_min_zoom: 14,
      geometry: { type: 'MultiPolygon', coordinates: [[[[13.2330, 52.4400], [13.2560, 52.4400], [13.2560, 52.4480], [13.2330, 52.4480], [13.2330, 52.4400]]]] },
    };
    const view = { west: 13.2540, south: 52.4420, east: 13.2600, north: 52.4460, zoom: 16 };
    const locations = { 552: [place(38552, 13.2420, 52.4440)] };
    expect(experienceIdsInView([berlin], locations, view, { 38552: zehlendorf }).has(552)).toBe(true);
    // Below its zoom the estate is its pin, which is not in this view.
    expect(experienceIdsInView([berlin], locations, { ...view, zoom: 12 }, { 38552: zehlendorf }).has(552)).toBe(false);
  });
});

describe('a place standing on its own outline (#2782)', () => {
  // The Okavango Delta, an area of 11 614 km² drawn as its outline from zoom 3,
  // its pin about 100 km north-west of Maun. The outline here is its south-
  // eastern edge as the dev catalogue holds it, simplified.
  const DELTA_GROUND: HeldGround = {
    shape: 'area',
    pin: [22.9801, -19.154],
    extent: [21.6645, -20.1975, 23.9072, -18.1105],
    shape_min_zoom: 3,
    geometry: {
      type: 'MultiPolygon',
      coordinates: [[[[21.6645, -18.111], [23.2671, -19.9859], [23.666, -19.7672], [23.9014, -19.1226], [21.6645, -18.111]]]],
    },
  };
  const delta = exp(36, 22.9801, -19.154);
  const grounds = { 36: DELTA_GROUND };
  /** Zoom 12 over Maun, where the Delta's edge crosses the Thamalakane. */
  const MAUN = { west: 23.25, south: -20.05, east: 23.6, north: -19.81, zoom: 12 };

  it('is in view where its outline crosses the view, its pin off screen: the Delta from Maun', () => {
    expect(experienceIdsInView([delta], {}, MAUN, grounds).has(36)).toBe(true);
  });

  it('is out of view where its outline does not reach: east of Maun', () => {
    const beside = { west: 23.8, south: -20.2, east: 24.15, north: -19.95, zoom: 12 };
    expect(experienceIdsInView([delta], {}, beside, grounds).has(36)).toBe(false);
  });

  it('is its pin below the zoom its outline is drawn from', () => {
    expect(experienceIdsInView([delta], {}, { ...MAUN, zoom: 2.9 }, grounds).has(36)).toBe(false);
    const overThePin = { west: 22.8, south: -19.3, east: 23.1, north: -19.0, zoom: 2.9 };
    expect(experienceIdsInView([delta], {}, overThePin, grounds).has(36)).toBe(true);
  });

  it('changes from its pin to its outline at the quarter of a zoom the map changes it at (ADR-0330)', () => {
    const from = { 36: { ...DELTA_GROUND, shape_min_zoom: 11.5 } };
    const at = (zoom: number) => experienceIdsInView([delta], {}, { ...MAUN, zoom }, from).has(36);
    expect([11.25, 11.49, 11.5, 11.9].map(at)).toEqual([false, false, true, true]);
  });

  it('is its pin until the view has read its outline', () => {
    const waiting: HeldGround = { ...DELTA_GROUND, geometry: undefined };
    expect(experienceIdsInView([delta], {}, MAUN, { 36: waiting }).has(36)).toBe(false);
  });

  it('is in view from inside one of its pieces, every edge off screen: Babelsberg Park in Potsdam', () => {
    // The Palaces and Parks of Potsdam and Berlin, six parks over 8 km, its pin
    // in Sanssouci; zoom 15 in the middle of Babelsberg Park.
    const potsdam = exp(559, 13.0299, 52.403);
    const parks: HeldGround = {
      shape: 'area',
      pin: [13.0299, 52.403],
      extent: [13.0141, 52.3937, 13.1355, 52.4408],
      shape_min_zoom: 9,
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [[[13.014, 52.398], [13.045, 52.398], [13.045, 52.408], [13.014, 52.408], [13.014, 52.398]]],
          [[[13.09, 52.393], [13.125, 52.393], [13.125, 52.41], [13.09, 52.41], [13.09, 52.393]]],
        ],
      },
    };
    const inBabelsberg = { west: 13.1, south: 52.398, east: 13.108, north: 52.402, zoom: 15 };
    expect(experienceIdsInView([potsdam], {}, inBabelsberg, { 559: parks }).has(559)).toBe(true);
    // Between the two parks, nothing of either is on screen.
    const between = { west: 13.055, south: 52.398, east: 13.063, north: 52.402, zoom: 15 };
    expect(experienceIdsInView([potsdam], {}, between, { 559: parks }).has(559)).toBe(false);
  });
});

describe('an outline or a line meeting the view', () => {
  const line: GroundShape = { type: 'MultiLineString', coordinates: [[[-179.5, 10], [-179, 10.5]]] };

  it('meets a view across the antimeridian, in the box\'s own frame', () => {
    expect(shapeMeetsView(line, { west: 175, south: 5, east: 185, north: 15 })).toBe(true);
    expect(shapeMeetsView(line, { west: 175, south: 5, east: -175, north: 15 })).toBe(true);
    expect(shapeMeetsView(line, { west: 170, south: 5, east: 175, north: 15 })).toBe(false);
  });

  it('meets a view MapLibre has unwrapped worlds away, after a long pan east', () => {
    const nearZero: GroundShape = { type: 'MultiLineString', coordinates: [[[0, 0], [1, 1]]] };
    expect(shapeMeetsView(nearZero, { west: -1, south: -1, east: 2, north: 2 })).toBe(true);
    expect(shapeMeetsView(nearZero, { west: 719, south: -1, east: 722, north: 2 })).toBe(true);
    expect(shapeMeetsView(nearZero, { west: -721, south: -1, east: -718, north: 2 })).toBe(true);
    expect(shapeMeetsView(nearZero, { west: 725, south: -1, east: 728, north: 2 })).toBe(false);
  });

  it('asks a view as wide as the world its latitudes', () => {
    const north: GroundShape = { type: 'MultiLineString', coordinates: [[[10, 60], [11, 60.5]]] };
    expect(shapeMeetsView(north, { west: -180, south: -10, east: 180, north: 10 })).toBe(false);
    expect(shapeMeetsView(north, { west: -180, south: 50, east: 180, north: 70 })).toBe(true);
  });

  it('meets a view a line crosses with no vertex in it: the Forth Bridge', () => {
    const bridge: GroundShape = { type: 'MultiLineString', coordinates: [[[-3.3887, 56.0066], [-3.3833, 55.9918]]] };
    expect(shapeMeetsView(bridge, { west: -3.39, south: 55.998, east: -3.38, north: 56.0, zoom: 16 } as ViewBounds)).toBe(true);
  });
});
