import { describe, expect, it, vi } from 'vitest';
import { markersOfHouse, type House, type LifePlace } from './houses.js';

vi.mock('../../../db/index.js', () => ({ pool: {} }));

/** Freud's flat at Berggasse 19 in Vienna: about 75 m to a thousandth of a degree of longitude there. */
const FLAT: House = { externalId: 'Q990033492', lon: 16.363, lat: 48.2185, people: ['Q9215', 'Q990033493'] };
const marker = (id: number, over: Partial<LifePlace> = {}): LifePlace => ({
  placeId: id, externalId: `node/${id}`, lon: 16.363, lat: 48.2185, people: ['Q9215'], admitted: true, pinned: false, apartFrom: [], ...over,
});
const found = (...markers: LifePlace[]) => markersOfHouse(FLAT, markers).map(({ placeId }) => placeId);

describe('which markers are the house they stand at (ADR-0293 decision 6)', () => {
  it('are those within 150 m, the nearest first', () => {
    expect(found(marker(1, { lon: 16.3645 }), marker(2, { lon: 16.3632 }), marker(3, { lon: 16.366 }))).toEqual([2, 1]);
  });

  it('are of nobody the house does not name', () => {
    expect(found(marker(1, { people: ['Q9215', 'Q990033493'] }), marker(2, { people: ['Q9215', 'Q990033494'] }), marker(3, { people: [] }))).toEqual([1]);
  });

  it('put one readers see before one a curator refused, however near', () => {
    expect(found(marker(1, { admitted: false, pinned: true }), marker(2, { lon: 16.364 }))).toEqual([2, 1]);
  });
});
