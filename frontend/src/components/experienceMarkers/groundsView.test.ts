import { describe, it, expect } from 'vitest';
import { groundsQueryForView, heldQuestionCovers } from './groundsView';

/**
 * What a map asks of a region's outlines and lines (ADR-0241), from views a
 * traveller has: Potsdam at zoom 12, Europe framed at zoom 3, and a view of
 * Fiji across the antimeridian.
 */

const POTSDAM = { west: 12.98, south: 52.37, east: 13.12, north: 52.43 };

describe('the question a view asks of its grounds', () => {
  it('asks at the whole zoom the map draws at, which is where a pin gives way to its ground', () => {
    expect(groundsQueryForView(12.7, POTSDAM).zoom).toBe(12);
    expect(groundsQueryForView(12, POTSDAM).zoom).toBe(12);
    expect(groundsQueryForView(-0.3, POTSDAM).zoom).toBe(0);
  });

  it('asks for a box holding the view, snapped outward so a short pan asks nothing new', () => {
    const held = groundsQueryForView(12.4, POTSDAM);
    const { box } = held;
    expect(box.west).toBeLessThanOrEqual(POTSDAM.west);
    expect(box.south).toBeLessThanOrEqual(POTSDAM.south);
    expect(box.east).toBeGreaterThanOrEqual(POTSDAM.east);
    expect(box.north).toBeGreaterThanOrEqual(POTSDAM.north);
    expect(heldQuestionCovers(held, 12.4, POTSDAM)).toBe(true);
    const nudged = { ...POTSDAM, west: POTSDAM.west + 0.001, east: POTSDAM.east + 0.001 };
    expect(heldQuestionCovers(held, 12.6, nudged)).toBe(true);
  });

  it('asks nothing for a zoom-in within the whole zoom, though the snapped box moves', () => {
    const held = groundsQueryForView(11.2, POTSDAM);
    // At 11.7 the view is about 70 % as wide, centred on the same point.
    const closer = { west: 13.0, south: 52.379, east: 13.1, north: 52.421 };
    expect(groundsQueryForView(11.7, closer).box).not.toEqual(held.box);
    expect(heldQuestionCovers(held, 11.7, closer)).toBe(true);
  });

  it('asks again at the next zoom, whose grounds and cut differ, and for a view reaching past the box', () => {
    const held = groundsQueryForView(12.9, POTSDAM);
    expect(heldQuestionCovers(held, 13.1, POTSDAM)).toBe(false);
    expect(heldQuestionCovers(held, 12.9, { ...POTSDAM, west: held.box.west - 0.01 })).toBe(false);
    expect(heldQuestionCovers(held, 12.9, { ...POTSDAM, east: held.box.east + 0.01 })).toBe(false);
    expect(heldQuestionCovers(held, 12.9, { ...POTSDAM, north: held.box.north + 0.01 })).toBe(false);
    expect(heldQuestionCovers(held, 12.9, { ...POTSDAM, south: held.box.south - 0.01 })).toBe(false);
  });

  it('covers a view across the antimeridian by a crossing box, and only the world covers a view of every longitude', () => {
    const fiji = { west: 177, south: -19, east: 183, north: -15 };
    const held = groundsQueryForView(7, fiji);
    expect(heldQuestionCovers(held, 7, fiji)).toBe(true);
    expect(heldQuestionCovers(held, 7, { ...fiji, west: -182, east: -178 })).toBe(true);
    expect(heldQuestionCovers(held, 7, { ...fiji, west: 160, east: 166 })).toBe(false);
    const world = groundsQueryForView(1, { west: -200, south: -80, east: 200, north: 80 });
    expect(heldQuestionCovers(world, 1, { west: -250, south: -80, east: 150, north: 80 })).toBe(true);
    expect(heldQuestionCovers(held, 7, { west: -200, south: -19, east: 200, north: -15 })).toBe(false);
  });

  it('keeps a view across the antimeridian a crossing box, and asks a view of every longitude for the world', () => {
    const fiji = groundsQueryForView(7, { west: 177, south: -19, east: 183, north: -15 }).box;
    expect(fiji.west).toBeGreaterThan(fiji.east);
    expect(groundsQueryForView(1, { west: -200, south: -80, east: 200, north: 80 }).box)
      .toEqual({ west: -180, south: -90, east: 180, north: 90 });
  });
});
