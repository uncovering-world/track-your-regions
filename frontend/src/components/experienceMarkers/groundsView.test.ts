import { describe, it, expect } from 'vitest';
import { askAhead, askForOpening, askForView } from './groundsView';

/**
 * What a map asks of a region's outlines and lines (ADR-0241, ADR-0330), from
 * views a traveller has: Potsdam at zoom 12, Europe framed at zoom 3, and a view
 * of Fiji across the antimeridian.
 */

const POTSDAM = { west: 12.98, south: 52.37, east: 13.12, north: 52.43 };
/** At 11.7 the view is about 70 % as wide as at 11.2, centred on the same point. */
const CLOSER = { west: 13.0, south: 52.379, east: 13.1, north: 52.421 };

describe('the question a view asks of its grounds', () => {
  it('opens with what is drawn in the view, at the quarter of a zoom the map draws it at', () => {
    expect([3.6, 12.7, 12, -0.3].map(zoom => askForOpening(zoom, POTSDAM).question.zoom)).toEqual([3.5, 12.5, 12, 0]);
    expect(askForView(null, 3.6, POTSDAM)).toEqual(askForOpening(3.6, POTSDAM));
  });

  it('is the same one for a view that has not zoomed, whoever hears of it twice', () => {
    const opening = askForOpening(3.6, POTSDAM);
    expect(askForView(opening, 3.6, { ...POTSDAM })).toBe(opening);
  });

  it('then reaches one to two zooms past the view, for the box it is held for', () => {
    const opening = askForOpening(11.2, POTSDAM);
    const ahead = askAhead(opening);
    expect(ahead).toEqual({ question: { zoom: 13, box: opening.question.box }, isAhead: true });
    expect(askAhead(ahead)).toBe(ahead);
    expect(askForView(ahead, 12.9, { west: 4, south: 50, east: 5, north: 51 }).question.zoom).toBe(14);
    expect(askForView(ahead, 23.5, POTSDAM).question.zoom).toBe(24);
  });

  it('is one question for the map, which asked as the zoom started, and the list, which hears of its end', () => {
    const opening = askForOpening(11.2, POTSDAM);
    expect(askForView(opening, 11.7, CLOSER)).toEqual(askForView(askAhead(opening), 11.7, CLOSER));
    expect(askForView(opening, 13.4, CLOSER)).toEqual(askForView(askAhead(opening), 13.4, CLOSER));
  });

  it('asks for a box holding the view, snapped outward so a short pan asks nothing new', () => {
    const held = askAhead(askForOpening(12.4, POTSDAM));
    const { box } = held.question;
    expect(box.west).toBeLessThanOrEqual(POTSDAM.west);
    expect(box.south).toBeLessThanOrEqual(POTSDAM.south);
    expect(box.east).toBeGreaterThanOrEqual(POTSDAM.east);
    expect(box.north).toBeGreaterThanOrEqual(POTSDAM.north);
    const nudged = { ...POTSDAM, west: POTSDAM.west + 0.001, east: POTSDAM.east + 0.001 };
    expect(askForView(held, 12.6, nudged)).toBe(held);
  });

  it('asks nothing for a zoom-in within the whole zoom, though the snapped box moves', () => {
    const held = askAhead(askForOpening(11.2, POTSDAM));
    expect(askForOpening(11.7, CLOSER).question.box).not.toEqual(held.question.box);
    expect(askForView(held, 11.7, CLOSER)).toBe(held);
  });

  it('asks again at the next whole zoom, and for a view reaching past the box', () => {
    const held = askAhead(askForOpening(12.9, POTSDAM));
    const { box } = held.question;
    expect(askForView(held, 13.1, POTSDAM).question.zoom).toBe(15);
    for (const past of [{ west: box.west - 0.01 }, { east: box.east + 0.01 }, { north: box.north + 0.01 }, { south: box.south - 0.01 }]) {
      expect(askForView(held, 12.9, { ...POTSDAM, ...past })).not.toBe(held);
    }
  });

  it('covers a view across the antimeridian by a crossing box, and only the world covers a view of every longitude', () => {
    const fiji = { west: 177, south: -19, east: 183, north: -15 };
    const held = askAhead(askForOpening(7, fiji));
    expect(held.question.box.west).toBeGreaterThan(held.question.box.east);
    expect(askForView(held, 7, fiji)).toBe(held);
    expect(askForView(held, 7, { ...fiji, west: -182, east: -178 })).toBe(held);
    expect(askForView(held, 7, { ...fiji, west: 160, east: 166 })).not.toBe(held);
    expect(askForView(held, 7, { west: -200, south: -19, east: 200, north: -15 })).not.toBe(held);
    const world = askAhead(askForOpening(1, { west: -200, south: -80, east: 200, north: 80 }));
    expect(world.question.box).toEqual({ west: -180, south: -90, east: 180, north: 90 });
    expect(askForView(world, 1, { west: -250, south: -80, east: 150, north: 80 })).toBe(world);
  });
});
