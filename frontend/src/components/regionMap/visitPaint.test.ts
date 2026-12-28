import { describe, expect, it } from 'vitest';
import type { RegionVisitHow } from '@tyr/shared/visits';
import { countedElsewhere, visitPaints } from './visitPaint';

const EUROPE = 1;
const RUSSIA = 2;
const MOSCOW = 3;
const FRANCE = 4;
const MALTA = 5;
const rows = [
  { region_id: EUROPE, parent_region_id: null, parts: 48 },
  { region_id: RUSSIA, parent_region_id: EUROPE, parts: 57 },
  { region_id: MOSCOW, parent_region_id: RUSSIA, parts: 0 },
  { region_id: FRANCE, parent_region_id: EUROPE, parts: 13 },
  { region_id: MALTA, parent_region_id: EUROPE, parts: 0 },
];
const states = new Map<number, RegionVisitHow>([[EUROPE, 'counted'], [RUSSIA, 'counted'], [MOSCOW, 'counted'], [FRANCE, 'somewhere'], [MALTA, 'counted']]);

describe('how the visited regions are painted (ADR-0350)', () => {
  const paints = visitPaints(rows, states);

  it('fills the region that was visited and never the country round it', () => {
    expect(paints.get(MOSCOW)).toBe('counted');
    expect(paints.get(RUSSIA)).toBe('holds');
    expect(paints.get(EUROPE)).toBe('holds');
  });

  it('fills a country that has no regions of its own, and keeps the lighter tick', () => {
    expect(paints.get(MALTA)).toBe('counted');
    expect(paints.get(FRANCE)).toBe('somewhere');
  });

  it('names the visited regions the open level draws no shape for', () => {
    expect(countedElsewhere(rows, paints, EUROPE)).toEqual([MOSCOW]);
    expect(countedElsewhere(rows, paints, RUSSIA)).toEqual([MALTA]);
    expect(countedElsewhere(rows, paints, 'all-leaf')).toEqual([]);
  });
});
