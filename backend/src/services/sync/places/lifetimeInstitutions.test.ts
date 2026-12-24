/**
 * #3105: a museum's item most often describes the institution, and its
 * inception is the day the collection was founded, wherever it stood then.
 * Such an item reports that day as a founding beside the standing it bounds;
 * an item that names a place of its own keeps its building's beginning only.
 * The items are read from the development subset (read on 2026-12-19), cut to
 * their classes (P31), inceptions (P571) and openings (P1619). The class roots are the subset's
 * answers for the classes these items carry.
 */

import { describe, expect, it, vi } from 'vitest';
import type { CompactStatement } from '../../dumps/wikidata/compactEntity.js';

vi.mock('../subset/entities.js', () => ({
  entitiesOf: vi.fn(async (ids: string[]) => new Map(ids.filter((id) => Object.hasOwn(STATEMENTS, id)).map((id) => [id, {
    sitelinks: 0, entity: { id, labels: {}, descriptions: {}, claims: STATEMENTS[id] as Record<string, CompactStatement[]> },
  }]))),
}));

/**
 * The roots each class lies under, itself among them, of museum (Q33506), museum building
 * (Q24699794), built structure (Q811979), garden (Q1107656) and park (Q22698): art museum, palace,
 * museum building, sculpture garden, park, museum and architectural landmark.
 */
const ROOTS_OF: Record<string, string[]> = vi.hoisted(() => ({
  Q207694: ['Q33506', 'Q24699794', 'Q811979'],
  Q16560: ['Q811979'],
  Q24699794: ['Q24699794', 'Q811979'],
  Q1759852: ['Q33506', 'Q811979', 'Q1107656', 'Q22698'],
  Q22698: ['Q22698'],
  Q33506: ['Q33506'],
  Q2319498: ['Q811979'],
}));

vi.mock('../subset/kit.js', async (actual) => ({
  ...(await actual<object>()),
  subsetClassTree: vi.fn(async (root: string) => new Set([root])),
}));
vi.mock('../subset/streetArt.js', async (actual) => ({
  ...(await actual<object>()),
  subsetRootsOfClasses: vi.fn(async (classes: string[], roots: readonly string[]) => new Map(classes.flatMap((cls) => {
    const found = (ROOTS_OF[cls] ?? []).filter((root) => roots.includes(root));
    return found.length > 0 ? [[cls, found] as const] : [];
  }))),
}));

import { subsetOnlyDoor } from '../subset/reader.js';
import { subsetStandingFacts } from '../subset/standing.js';
import { institutionsOf } from './institutions.js';
import { readLifetimes } from './lifetime.js';

const P31 = (qid: string, ...classes: string[]) => classes.map((cls, n) => ({ id: `${qid}$p31-${n}`, value: cls }));
const year = (id: string, y: number) => [{ id, value: { time: `+${y}-00-00T00:00:00Z`, precision: 9 } }];

const STATEMENTS: Record<string, Record<string, unknown>> = {
  // Gemäldegalerie, Berlin: an art museum, from 1830, when it opened in the Altes Museum.
  Q165631: { P31: P31('Q165631', 'Q207694'), P571: year('Q165631$CD08BFB9-D140-4CAD-8821-E26F7AC79AE4', 1830) },
  // Solomon R. Guggenheim Museum: an art museum and a museum building, from 1937, the foundation's year.
  Q201469: { P31: P31('Q201469', 'Q207694', 'Q24699794'), P571: year('Q201469$A5E510B6-1886-43FC-BDFB-96FB779701D9', 1937) },
  // Tretyakov Gallery: an art museum, a museum building, a museum and an architectural landmark, from 1856.
  Q183334: { P31: P31('Q183334', 'Q207694', 'Q24699794', 'Q33506', 'Q2319498'), P571: year('Q183334$4AA270A9-1E8E-4D0A-8C62-030E62D54D5A', 1856) },
  // Albertinum, Dresden: the arsenal of 1563 on its site stands as an opening, and the museum was founded in 1887 (#3355).
  Q699780: { P31: P31('Q699780', 'Q207694'), P571: year('Q699780$p571', 1887), P1619: year('Q699780$p1619', 1563) },
  // Galleria Borghese: an art museum and a museum, opened in 1902, with an inception of 1903.
  Q841506: { P31: P31('Q841506', 'Q207694', 'Q33506'), P571: year('Q841506$p571', 1903), P1619: year('Q841506$p1619', 1902) },
  // Not an item: the Albertinum's dates on a palace.
  Q100000023: { P31: P31('Q100000023', 'Q16560'), P571: year('Q100000023$p571', 1887), P1619: year('Q100000023$p1619', 1563) },
  // Uffizi: a palace, a museum building and an art museum, from 1560, when the palace was begun.
  Q51252: { P31: P31('Q51252', 'Q16560', 'Q24699794', 'Q207694'), P571: year('Q51252$8E384E27-2E06-4C3B-AF40-9BB7F13504B0', 1560) },
  // Park Güell: a sculpture garden and a park.
  Q212867: { P31: P31('Q212867', 'Q1759852', 'Q22698') },
  // Not an item: an art museum that states no date.
  Q100000021: { P31: P31('Q100000021', 'Q207694') },
  // Not an item: a museum, and no built structure, from 2000, listed the same year.
  Q100000022: {
    P31: P31('Q100000022', 'Q33506'), P571: year('Q100000022$p571', 2000),
    P1435: [{ id: 'Q100000022$p1435', value: 'Q9259', qualifiers: { P580: [{ time: '+2000-00-00T00:00:00Z', precision: 9 }] } }],
  },
};

const on = (y: number, rest: Record<string, unknown> = {}) =>
  expect.objectContaining({ year: y, month: null, day: null, span: null, circa: false, ...rest });
const open = (from: unknown) => ({ from, ended: false, until: null, ending: null, what: null });
const keyed = (qids: readonly string[]) => qids.map((qid) => ({ key: qid, qid }));

describe('a museum\'s item reports its founding, and a building keeps its own beginning (#3105)', () => {
  it('reads the institutions apart from the places of their own', async () => {
    const facts = await subsetStandingFacts(Object.keys(STATEMENTS));
    const institutions = await institutionsOf(subsetOnlyDoor(), facts);
    // Museum building and architectural landmark name no place of their own; a palace, a garden and a park do.
    expect([...institutions].sort()).toEqual(['Q100000021', 'Q100000022', 'Q165631', 'Q183334', 'Q201469', 'Q699780', 'Q841506']);
  });

  it('reads the Gemäldegalerie as founded in 1830, and keeps that year as the start of its standing', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q165631']));
    const founded = on(1830, { property: 'P571', statement: 'Q165631$CD08BFB9-D140-4CAD-8821-E26F7AC79AE4' });
    // A museum was nowhere before it was founded: not offered as of 1800.
    expect(read.get('Q165631')?.place).toEqual({ stood: [open(founded)], founded: [open(founded)] });
  });

  it('keeps a museum\'s founding as the start of its standing on the day it was listed too', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q100000022']));
    const founded = on(2000, { property: 'P571' });
    // A listing's day is no museum's beginning: not offered as of 1990.
    expect(read.get('Q100000022')?.place).toEqual({ stood: [open(founded)], founded: [open(founded)] });
  });

  it('leaves out an opening from before anything opened, and keeps one that comes shortly before the inception (#3355)', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q699780', 'Q841506', 'Q100000023']));
    const [founded, opened] = [on(1887, { property: 'P571' }), on(1902, { property: 'P1619' })];
    expect(read.get('Q699780')?.place).toEqual({ stood: [open(founded)], founded: [open(founded)] });
    expect(read.get('Q841506')?.place).toEqual({ stood: [open(opened)], founded: [open(opened)] });
    // A building keeps the earlier of the two.
    expect(read.get('Q100000023')?.place).toEqual({ stood: [open(on(1563, { property: 'P1619' }))] });
  });

  it('reads the Uffizi from its palace\'s 1560, with no founding', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q51252']));
    expect(read.get('Q51252')?.place).toEqual({ stood: [open(on(1560, { property: 'P571' }))] });
  });

  it('reads the Guggenheim as founded in 1937, and an institution that states no beginning with no founding', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q201469', 'Q100000021']));
    expect(read.get('Q201469')?.place.founded).toEqual([open(on(1937, { property: 'P571' }))]);
    expect(read.get('Q100000021')).toEqual({ place: {} });
  });
});
