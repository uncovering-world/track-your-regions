import { describe, it, expect } from 'vitest';
import type { MarkerData } from './buildMarkers';
import { leadingPins } from './leadingPins';

const pin = (id: number, longitude: number, latitude: number, experienceIds = [id]) =>
  ({ id: `${id}-null`, experienceId: id, experienceIds, locationId: null, longitude, latitude }) as unknown as MarkerData;

const COLOSSEUM = pin(1, 12.4922, 41.8902);
const PANTHEON = pin(2, 12.4769, 41.8986);
const NURAGHE = pin(3, 8.9912, 39.7058);
/** A crowd round Milan, which makes the country's list long enough for some to give way. */
const MILAN = Array.from({ length: 120 }, (_, i) => pin(100 + i, 9.19 + i * 0.001, 45.46));
const ITALY = [PANTHEON, COLOSSEUM, NURAGHE, ...MILAN];
const inOrder = (...pins: MarkerData[]) => pins.map(p => ({ id: p.experienceId }));

describe('leadingPins', () => {
  it('gives each neighbourhood its best known, and a far corner its own however low it ranks', () => {
    const leading = leadingPins(ITALY, inOrder(COLOSSEUM, PANTHEON, ...MILAN, NURAGHE));
    expect([...leading!].sort()).toEqual([COLOSSEUM.id, MILAN[0].id, NURAGHE.id].sort());
  });

  it('ranks a point several objects list by the best known of them', () => {
    const shared = pin(4, 12.4923, 41.8903, [4, 1]);
    const leading = leadingPins([...ITALY.filter(p => p !== COLOSSEUM), shared], inOrder(COLOSSEUM, PANTHEON, ...MILAN));
    expect(leading!.has(shared.id)).toBe(true);
    expect(leading!.has(PANTHEON.id)).toBe(false);
  });

  it('leaves a place outside the ranked list to the specks', () => {
    expect(leadingPins(ITALY, inOrder(COLOSSEUM, ...MILAN))!.has(NURAGHE.id)).toBe(false);
  });

  it('measures across the antimeridian as across any other line', () => {
    const suva = Array.from({ length: 120 }, (_, i) => pin(100 + i, 178.44 + i * 0.001, -18.14));
    const levuka = pin(1, 178.84, -17.68);
    const taveuni = pin(2, -179.98, -16.8);
    const leading = leadingPins([...suva, levuka, taveuni], inOrder(suva[0], levuka, taveuni));
    expect([...leading!].sort()).toEqual([suva[0].id, levuka.id, taveuni.id].sort());
  });

  it('keeps two places either side of the antimeridian one neighbourhood in a list that starts at Greenwich', () => {
    const greenwich = Array.from({ length: 120 }, (_, i) => pin(100 + i, i * 0.001, 51.48));
    const [west, east] = [pin(1, 179.99, -13.3), pin(2, -179.99, -13.3)];
    const leading = leadingPins([...greenwich, west, east], inOrder(...greenwich, west, east))!;
    expect(leading.has(west.id)).toBe(true);
    expect(leading.has(east.id)).toBe(false);
  });

  it('lets pins along one line, or on one spot, give way as any others do', () => {
    const leading = leadingPins(MILAN, inOrder(...MILAN))!;
    expect(leading.has(MILAN[0].id)).toBe(true);
    expect(leading.has(MILAN[1].id)).toBe(false);
    expect(leading.size).toBeLessThan(MILAN.length / 2);

    const oneSpot = Array.from({ length: 120 }, (_, i) => pin(1 + i, 9.19, 45.46));
    expect([...leadingPins(oneSpot, inOrder(...oneSpot))!]).toEqual([oneSpot[0].id]);
  });

  it('makes nobody give way on a short list', () => {
    expect(leadingPins([COLOSSEUM, PANTHEON], inOrder(COLOSSEUM, PANTHEON))).toBeUndefined();
  });
});
