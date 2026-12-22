import { afterEach, describe, expect, it, vi } from 'vitest';

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('../../db/index.js', () => ({ pool: { query }, rollbackQuietly: vi.fn() }));

import type { CompactStatement } from '../dumps/wikidata/compactEntity.js';
import { BUFFER_ZONE_ITEM, agreedArea, readComponentAreas, statedAreas } from './componentAreas.js';
import { WORLD_HERITAGE_SITE_ITEM } from './heritageStatements.js';

/** An area as the subset keeps it: `amount` in the unit `unit`, applying to `part`. */
const area = (amount: number, part: string | null, unit = 'Q35852', rank?: 'preferred' | 'deprecated'): CompactStatement => ({
  id: `Q1$${amount}`, ...(rank ? { rank } : {}), value: { amount: `+${amount}`, unit: `http://www.wikidata.org/entity/${unit}` },
  ...(part ? { qualifiers: { P518: [part] } } : {}),
});
const inscribed = (statements: CompactStatement[]) => statedAreas(statements, WORLD_HERITAGE_SITE_ITEM);

afterEach(() => { vi.restoreAllMocks(); query.mockReset(); });

describe('the areas an item states of an inscribed place', () => {
  it('keeps the core zone and the buffer zone apart: the Roman Theatre of Orange (Q958961)', () => {
    const theatre = [area(9.41, WORLD_HERITAGE_SITE_ITEM), area(116, BUFFER_ZONE_ITEM)];
    expect(inscribed(theatre)).toEqual([9.41]);
    expect(statedAreas(theatre, BUFFER_ZONE_ITEM)).toEqual([116]);
  });

  it('reads square kilometres and square metres as hectares, and no other unit', () => {
    // The Arabian Oryx Sanctuary, 27,500 km².
    expect(inscribed([area(27_500, WORLD_HERITAGE_SITE_ITEM, 'Q712226')])).toEqual([2_750_000]);
    expect(inscribed([area(6728, WORLD_HERITAGE_SITE_ITEM, 'Q25343')])).toEqual([0.6728]);
    // The Guggenheim's buffer zone is given as 2 metres.
    expect(inscribed([area(2, WORLD_HERITAGE_SITE_ITEM, 'Q11573')])).toEqual([]);
  });

  it('answers none for an area that names no part, and for one of 0', () => {
    expect(inscribed([area(136, null)])).toEqual([]);
    // The Mausoleum of Centcelles (Q1053521) is given 0 ha.
    expect(inscribed([area(0, WORLD_HERITAGE_SITE_ITEM)])).toEqual([]);
  });

  it('ranks the inscribed areas among themselves, never under a preferred area of the whole island: Cockatoo Island (Q1105244)', () => {
    expect(inscribed([area(17.9, null, 'Q35852', 'preferred'), area(20, WORLD_HERITAGE_SITE_ITEM)])).toEqual([20]);
    expect(inscribed([area(20, WORLD_HERITAGE_SITE_ITEM, 'Q35852', 'preferred'), area(21, WORLD_HERITAGE_SITE_ITEM)])).toEqual([20]);
    expect(inscribed([area(20, WORLD_HERITAGE_SITE_ITEM, 'Q35852', 'deprecated')])).toEqual([]);
  });

  it('agrees on one figure stated twice, and on none of two', () => {
    expect(agreedArea([3.5, 3.5])).toBe(3.5);
    expect(agreedArea([3.5, 5.9])).toBeNull();
    expect(agreedArea([])).toBeNull();
  });
});

describe("the components' areas, by reference", () => {
  const says = (ref: string, item: string, p2046: CompactStatement[] | null) => ({ ref, item, p2046 });

  it('names the item each area was read from, and leaves out a component given none', async () => {
    query.mockResolvedValueOnce({ rows: [
      says('163-001', 'Q958961', [area(9.41, WORLD_HERITAGE_SITE_ITEM), area(116, BUFFER_ZONE_ITEM)]),
      says('540-001', 'Q64758537', [area(3934, null)]), says('540-002', 'Q64758789', null),
    ] });
    expect(await readComponentAreas()).toEqual(new Map([['163-001', { areaHa: 9.41, bufferHa: 116, item: 'Q958961' }]]));
  });

  it('writes no figure two items of one reference, or one item, contradict, keeps the other one, and logs the reference', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    query.mockResolvedValueOnce({ rows: [
      // Two items carry 1278rev-003, at 3.5 and 0.5 ha; Lorsch Abbey states two buffer zones.
      says('1278rev-003', 'Q12583236', [area(3.5, WORLD_HERITAGE_SITE_ITEM)]),
      says('515-001', 'Q157550', [area(3.35, WORLD_HERITAGE_SITE_ITEM), area(14.825, BUFFER_ZONE_ITEM), area(29.65, BUFFER_ZONE_ITEM)]),
      says('1278rev-003', 'Q6961477', [area(0.5, WORLD_HERITAGE_SITE_ITEM)]),
    ] });
    expect(await readComponentAreas()).toEqual(new Map([['515-001', { areaHa: 3.35, bufferHa: null, item: 'Q157550' }]]));
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/2 components .*: 1278rev-003, 515-001$/));
  });

  it('reads both figures from one item, the one the record names', async () => {
    // Real references two items carry, with figures made up: no reference was split like this on 2026-12-22.
    query.mockResolvedValueOnce({ rows: [
      // Two items at one area, and the second alone states the buffer zone: it is the one named.
      says('1561rev-003', 'Q108028118', [area(9, WORLD_HERITAGE_SITE_ITEM)]),
      says('1561rev-003', 'Q11143662', [area(9, WORLD_HERITAGE_SITE_ITEM), area(40, BUFFER_ZONE_ITEM)]),
      // One item states the area, the other the buffer zone: no one item holds both.
      says('1318-003', 'Q3895463', [area(12, WORLD_HERITAGE_SITE_ITEM)]),
      says('1318-003', 'Q3860567', [area(30, BUFFER_ZONE_ITEM)]),
    ] });
    expect(await readComponentAreas()).toEqual(new Map([
      ['1561rev-003', { areaHa: 9, bufferHa: 40, item: 'Q11143662' }],
      ['1318-003', { areaHa: 12, bufferHa: null, item: 'Q3895463' }],
    ]));
  });

  it('answers null where the subset names no component: it is not built, and says nothing', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    expect(await readComponentAreas()).toBeNull();
  });
});
