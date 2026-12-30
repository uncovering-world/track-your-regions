import { describe, it, expect } from 'vitest';
import type { MarkerData } from './buildMarkers';
import { isCrowd, leadingPins, NEVER_LEADS } from './leadingPins';

const pin = (id: number, longitude: number, latitude: number, experienceIds = [id]) =>
  ({ id: `${id}-null`, experienceId: id, experienceIds, locationId: null, longitude, latitude }) as unknown as MarkerData;

const COLOSSEUM = pin(1, 12.4922, 41.8902);
const PANTHEON = pin(2, 12.4769, 41.8986);
const NURAGHE = pin(3, 8.9912, 39.7058);
/** A crowd round Milan, which makes the country's list a long one. */
const MILAN = Array.from({ length: 120 }, (_, i) => pin(100 + i, 9.19 + i * 0.001, 45.46));
const ITALY = [PANTHEON, COLOSSEUM, NURAGHE, ...MILAN];
const inOrder = (...pins: MarkerData[]) => pins.map(p => ({ id: p.experienceId }));
/** The pins drawn full at a zoom. */
const fullAt = (zoom: number, leads: ReadonlyMap<string, number>) => [...leads].filter(([, from]) => from <= zoom).map(([id]) => id).sort();

describe('leadingPins', () => {
  it('gives each neighbourhood of a country its best known, and a far corner its own however low it ranks', () => {
    const leads = leadingPins(ITALY, inOrder(COLOSSEUM, PANTHEON, ...MILAN, NURAGHE));
    expect(fullAt(6, leads)).toEqual([COLOSSEUM.id, MILAN[0].id, NURAGHE.id].sort());
  });

  it('keeps no two full dots over each other in a town, and a full one full closer by', () => {
    const leads = leadingPins(ITALY, inOrder(...MILAN, COLOSSEUM, PANTHEON, NURAGHE));
    // At zoom 12 a thousandth of a degree is 5.8 pixels, so two full dots stand three places of the row apart.
    const row = fullAt(12, leads).map(id => MILAN.findIndex(held => held.id === id)).filter(at => at >= 0).sort((a, b) => a - b);
    expect(row.length).toBeGreaterThan(MILAN.length / 5);
    expect(Math.min(...row.slice(1).map((at, i) => at - row[i]))).toBe(3);
    expect(fullAt(14, leads)).toEqual(expect.arrayContaining(fullAt(12, leads)));
    expect(fullAt(14, leads)).toHaveLength(ITALY.length);
  });

  it('keeps the order of a list longer than the pins, whose sites without a place on the map hold their rows', () => {
    const [better, lesser] = [pin(7, 12.5, 41.9), pin(8, 12.5, 41.9)];
    const leads = leadingPins([lesser, better], [{ id: 91 }, { id: 92 }, { id: 93 }, ...inOrder(better, lesser)]);
    expect([leads.get(better.id), leads.get(lesser.id)]).toEqual([2, NEVER_LEADS]);
  });

  it('leaves the lesser of two places on one spot small at every zoom', () => {
    const second = pin(5, COLOSSEUM.longitude, COLOSSEUM.latitude);
    const leads = leadingPins([second, COLOSSEUM], inOrder(COLOSSEUM, second));
    expect([leads.get(COLOSSEUM.id), leads.get(second.id)]).toEqual([2, NEVER_LEADS]);
  });

  it('ranks a point several objects list by the best known of them', () => {
    const shared = pin(4, 12.4923, 41.8903, [4, 1]);
    const leads = leadingPins([PANTHEON, shared], inOrder(COLOSSEUM, PANTHEON));
    expect(leads.get(shared.id)!).toBeLessThan(leads.get(PANTHEON.id)!);
  });

  it('gives a place outside a circle the room of a better known one inside it, unless the two meet once it is let out', () => {
    const [inside, outside, beside] = [pin(1, 0.65, 0), pin(2, 0.8, 0), pin(3, 0.652, 0)];
    const leads = leadingPins([inside, outside, beside, ...MILAN], inOrder(inside, beside, outside, ...MILAN), new Map([[inside.id, [4, 5, 6, 7, 8]]]));
    // The three share a dot's room at zoom 3; from 4 the first is in its town's circle, and leaves it at 9.
    expect(leads.get(inside.id)).toBe(2);
    expect(leads.get(outside.id)).toBe(4);
    expect(leads.get(beside.id)).toBeGreaterThan(9);
  });

  it('ranks a place outside the list after those on it', () => {
    const leads = leadingPins([PANTHEON, COLOSSEUM], inOrder(COLOSSEUM));
    expect(leads.get(COLOSSEUM.id)!).toBeLessThan(leads.get(PANTHEON.id)!);
  });

  it('measures across the antimeridian as across any other line', () => {
    const [west, east, far] = [pin(1, 179.99, -13.3), pin(2, -179.99, -13.3), pin(3, 170, -13.3)];
    const leads = leadingPins([west, east, far], inOrder(west, east, far));
    // 0.02 degrees are 17 pixels from between zooms 9 and 10 on, whichever side of the line they lie.
    expect([leads.get(west.id), leads.get(east.id)]).toEqual([2, 10]);
    expect(leads.get(far.id)!).toBeLessThan(5);
  });

  it('calls a list of more than a hundred a crowd', () => {
    expect([isCrowd(ITALY), isCrowd([COLOSSEUM, PANTHEON])]).toEqual([true, false]);
  });
});
