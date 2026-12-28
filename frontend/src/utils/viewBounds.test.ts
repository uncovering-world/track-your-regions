import { describe, it, expect } from 'vitest';
import { canonicalViewBounds, pointInView, viewWithFarIslands, type ViewBounds } from './viewBounds';

/** Prague at street zoom, the view #553 was reported from. */
const PRAGUE: ViewBounds = { west: 14.35, south: 50.05, east: 14.50, north: 50.11 };
/**
 * A view straddling the dateline, in the shape MapLibre actually answers with:
 * `west <= east`, values past 180. `LngLatBounds.extend` assigns `Math.min` and
 * `Math.max` on longitude, so the `west > east` form never comes out of
 * `getBounds()` — believing it did was the defect these cases pin.
 */
const DATELINE: ViewBounds = { west: 175, south: -20, east: 185, north: 20 };
/** Panned on past it: the transform's centre drifts, the numbers keep climbing. */
const PANNED_PAST: ViewBounds = { west: 170, south: -20, east: 210, north: 20 };
/** The same view in this repository's own convention, which also arrives here. */
const WRAPPED: ViewBounds = { west: 175, south: -20, east: -175, north: 20 };

describe('the exact view sent to a count read', () => {
  it('wraps world copies without widening a crossing view', () => {
    expect(canonicalViewBounds(DATELINE)).toEqual(WRAPPED);
    expect(canonicalViewBounds({ ...DATELINE, west: 535, east: 545 })).toEqual(WRAPPED);
  });
  it('keeps the whole world when the view is wider than one copy', () => {
    expect(canonicalViewBounds({ west: -200, east: 200, south: -80, north: 80 }))
      .toEqual({ west: -180, east: 180, south: -80, north: 80 });
  });
});

describe('pointInView', () => {
  it('holds a point inside the box', () => {
    expect(pointInView(14.42, 50.087, PRAGUE)).toBe(true);
  });

  it('drops a point outside it, in either axis', () => {
    expect(pointInView(16.6, 50.087, PRAGUE)).toBe(false);
    expect(pointInView(14.42, 49.0, PRAGUE)).toBe(false);
  });

  it('holds both sides of a dateline view MapLibre reports unwrapped', () => {
    // The API answers in [-180, 180] while the map reasons past it, so this is
    // the comparison that decides whether a row survives: at 179 and at -179 the
    // pins are both on screen — MapLibre draws world copies — and both rows must
    // stay. `lng >= 175 && lng <= 185` answers false for -179.
    expect(pointInView(179, 0, DATELINE)).toBe(true);
    expect(pointInView(-179, 0, DATELINE)).toBe(true);
  });

  it('holds a point in a view panned well past the dateline', () => {
    // Fly Japan → Alaska and the centre lands near 190; nothing here sets
    // `renderWorldCopies={false}` or `maxBounds`, so the numbers keep going.
    // `[170, 210]` matches no real longitude at all under a literal comparison.
    expect(pointInView(-150, 0, PANNED_PAST)).toBe(true);
    expect(pointInView(175, 0, PANNED_PAST)).toBe(true);
  });

  it('still answers the west > east form this repository publishes', () => {
    // `focus_bbox` and the `bbox` query parameter use it, so a caller passing one
    // straight in keeps working.
    expect(pointInView(179, 0, WRAPPED)).toBe(true);
    expect(pointInView(-179, 0, WRAPPED)).toBe(true);
    expect(pointInView(0, 0, WRAPPED)).toBe(false);
  });

  it('drops the strip the dateline view does not cover', () => {
    expect(pointInView(0, 0, DATELINE)).toBe(false);
    expect(pointInView(169, 0, DATELINE)).toBe(false);
  });

  it('holds every longitude once the whole world is on screen', () => {
    // Zoomed out, `getBounds()` reports a width of 360 or more; folding the far
    // edge away with a modulo would drop points at the seam.
    const WORLD: ViewBounds = { west: -180, south: -85, east: 180, north: 85 };
    const WIDER: ViewBounds = { west: -200, south: -85, east: 200, north: 85 };
    for (const lng of [-179, -90, 0, 90, 179]) {
      expect(pointInView(lng, 0, WORLD)).toBe(true);
      expect(pointInView(lng, 0, WIDER)).toBe(true);
    }
  });

  it('counts a point exactly on the edge as inside', () => {
    // A pin drawn on the border of the viewport is one the reader can see, so the
    // list has to hold its row.
    expect(pointInView(PRAGUE.west, PRAGUE.south, PRAGUE)).toBe(true);
    expect(pointInView(PRAGUE.east, PRAGUE.north, PRAGUE)).toBe(true);
  });
});

describe('the view a list answers for a region opened on its main land', () => {
  /** Portugal: its mainland, and the whole of it with Madeira and the Azores. */
  const PORTUGAL = { landBbox: [-9.55, 36.96, -6.19, 42.15] as const, focusBbox: [-31.27, 32.4, -6.19, 42.15] as const };
  const ANGRA = [-27.22, 38.66] as const;
  const opened = { west: -11.5, south: 36.5, east: -4.2, north: 42.6, zoom: 6 };

  it('holds the far islands while the map shows all of the main land', () => {
    expect(pointInView(...ANGRA, opened)).toBe(false);
    const listed = viewWithFarIslands(opened, PORTUGAL)!;
    expect(pointInView(...ANGRA, listed)).toBe(true);
    // What the map shows past the region's own box stays in it.
    expect(pointInView(-4.5, 42.5, listed)).toBe(true);
    expect(listed.zoom).toBe(6);
  });

  it('holds them on another copy of the world too', () => {
    const copy = { ...opened, west: opened.west - 360, east: opened.east - 360 };
    const listed = viewWithFarIslands(copy, PORTUGAL)!;
    expect(listed.west).toBeCloseTo(-31.27);
    expect(pointInView(...ANGRA, listed)).toBe(true);
  });

  it("is the map's own once the map shows a part of that land, or none", () => {
    const azores = { ...opened, west: -31.5, east: -24.5, south: 36.5, north: 40 };
    for (const view of [{ ...opened, west: -9 }, { ...opened, north: 40 }, azores]) {
      expect(viewWithFarIslands(view, PORTUGAL)).toBe(view);
    }
  });

  it("is the map's own while the map shows the far islands as well", () => {
    const all = { ...opened, west: -35, south: 30, east: 0, north: 45 };
    expect(viewWithFarIslands(all, PORTUGAL)).toBe(all);
  });

  it("is the map's own for a region that opens whole", () => {
    expect(viewWithFarIslands(opened, { focusBbox: PORTUGAL.focusBbox })).toBe(opened);
    expect(viewWithFarIslands(opened, null)).toBe(opened);
    expect(viewWithFarIslands(null, PORTUGAL)).toBeNull();
  });
});
