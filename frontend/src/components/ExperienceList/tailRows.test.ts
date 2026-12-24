/** A crowded city's tail in the region's list (ADR-0172, #2201): what its folded row says and holds. */

import { describe, expect, it } from 'vitest';
import type { Experience } from '../../api/experiences';
import { tailSections, type TailSection } from './tailRows';

const WORSHIP = 4;
const place = (id: number, name: string, type = 'church') =>
  ({ id, name, type, kind_id: WORSHIP, kind_name: 'Places of worship', kind_priority: 4 }) as Experience;

const SANTA_SABINA = place(3, 'Santa Sabina');
const SAN_CLEMENTE = place(4, 'San Clemente');
const TEMPLE = place(5, 'Temple of Hercules Victor', 'temple');

const counts = [{ kindId: WORSHIP, type: 'church', count: 2 }, { kindId: WORSHIP, type: 'temple', count: 1 }];
const kindIdOf = new Map([['Places of worship', WORSHIP]]);

function sectionFor(open: boolean, opts: { type?: string; keepId?: number | null } = {}): TailSection | undefined {
  return tailSections({
    groupNames: ['Places of worship'],
    kindIdOf,
    counts,
    kindNarrowings: opts.type ? new Map([['Places of worship', { type: opts.type }]]) : new Map(),
    open: open ? new Set([WORSHIP]) : new Set(),
    places: new Map([[WORSHIP, [SANTA_SABINA, SAN_CLEMENTE, TEMPLE]]]),
    keepId: opts.keepId ?? null,
  }).get('Places of worship');
}

describe('the tail in the region list', () => {
  it('counts and lists only the type the kind is narrowed to', () => {
    const section = sectionFor(true, { type: 'church' })!;
    expect(section.label).toBe('2 shadowed churches');
    expect(section.places).toEqual([SANTA_SABINA, SAN_CLEMENTE]);
  });

  it('keeps the open card in its tail whatever the type', () => {
    expect(sectionFor(true, { type: 'church', keepId: TEMPLE.id })!.places).toContain(TEMPLE);
  });

  it('says it is loading while an open tail has not arrived', () => {
    const section = tailSections({
      groupNames: ['Places of worship'], kindIdOf, counts, kindNarrowings: new Map(),
      open: new Set([WORSHIP]), places: new Map(), keepId: null,
    }).get('Places of worship');
    expect(section).toMatchObject({ open: true, places: undefined });
  });

  it('shows no regional number while the new view is being counted, or when that read failed', () => {
    const options = {
      groupNames: ['Places of worship'], kindIdOf, counts, kindNarrowings: new Map<string, { type: string | null }>(),
      open: new Set<number>(), places: new Map<number, Experience[]>(), keepId: null,
    };
    expect(tailSections({ ...options, countState: 'pending' }).get('Places of worship')?.label)
      .toBe('Counting shadowed places in this view…');
    expect(tailSections({ ...options, countState: 'failed' }).get('Places of worship')?.label)
      .toBe('Shadowed places could not be counted');
  });

  it('keeps an open card outside an otherwise empty view without claiming it is in the box', () => {
    const sections = tailSections({
      groupNames: ['Places of worship'], kindIdOf, counts: [], kindNarrowings: new Map(),
      open: new Set([WORSHIP]), places: new Map([[WORSHIP, [SANTA_SABINA]]]), keepId: SANTA_SABINA.id,
    });
    expect(sections.get('Places of worship')).toMatchObject({
      label: 'Shadowed place outside this view', places: [SANTA_SABINA],
    });
  });
});
