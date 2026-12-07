/**
 * #2850: an item that is a designation of ground, a park, a sanctuary, a
 * landscape, reports no beginning, since its inception is the day the ground
 * was declared; a building keeps its own. The items are read from the
 * development subset (dump of 2026-11-23, read on 2026-12-07), cut to their
 * classes (P31), their dated statements (P571, P580) and their World Heritage
 * designation (P1435) with its start. The class trees are the subset's
 * answers for the classes these items carry.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompactStatement } from '../../dumps/wikidata/compactEntity.js';

vi.mock('../subset/entities.js', () => ({
  entitiesOf: vi.fn(async (ids: string[]) => new Map(ids.filter((id) => Object.hasOwn(STATEMENTS, id)).map((id) => [id, {
    sitelinks: 0, entity: { id, labels: {}, descriptions: {}, claims: STATEMENTS[id] as Record<string, CompactStatement[]> },
  }]))),
}));

/** The tree under each designation root, cut to the classes the items carry. */
const TREES: Record<string, string[]> = vi.hoisted(() => ({
  // protected area: national park, National Park of the United States, national park of Canada,
  // National Memorial of the United States.
  Q473972: ['Q473972', 'Q46169', 'Q34918903', 'Q1896949', 'Q1967454'],
  // natural heritage: the national parks, and World Heritage Site.
  Q386426: ['Q386426', 'Q46169', 'Q34918903', 'Q1896949', 'Q9259'],
  Q9259: ['Q9259'],
  Q1129474: ['Q1129474'],
  Q28777651: ['Q28777651'],
}));

/**
 * The classes the items carry that are under built structure (Q811979): opera house, architectural
 * landmark, multi-purpose hall, architectural heritage monument, memorial, Eastern Orthodox church
 * building, and National Memorial of the United States, a designation's class too. Hall (Q240854),
 * historical cultural heritage site (Q38048707) and natural region (Q1970725) are not.
 */
const BUILT = vi.hoisted(() => new Set(['Q153562', 'Q2319498', 'Q1763828', 'Q811165', 'Q5003624', 'Q2031836', 'Q1967454']));

vi.mock('../subset/kit.js', async (actual) => ({
  ...(await actual<object>()),
  subsetClassTree: vi.fn(async (root: string) => new Set(TREES[root] ?? [root])),
}));
vi.mock('../subset/streetArt.js', async (actual) => ({
  ...(await actual<object>()),
  subsetRootsOfClasses: vi.fn(async (classes: string[], roots: readonly string[]) =>
    new Map(roots.includes('Q811979') ? classes.filter((cls) => BUILT.has(cls)).map((cls) => [cls, ['Q811979']]) : [])),
}));

import { subsetRootsOfClasses } from '../subset/streetArt.js';
import { SHAPES } from '../subset/parity.js';
import { subsetOnlyDoor } from '../subset/reader.js';
import { subsetStandingFacts } from '../subset/standing.js';
import { structureEnd } from './gone.js';
import { lifetimeOf, readLifetimes } from './lifetime.js';

const P31 = (qid: string, ...classes: string[]) => classes.map((cls, n) => ({ id: `${qid}$p31-${n}`, value: cls }));
const time = (at: string, precision: number) => ({ time: at, precision });
const listed = (qid: string, year: number) =>
  [{ id: `${qid}$p1435`, value: 'Q9259', qualifiers: { P580: [time(`+${year}-00-00T00:00:00Z`, 9)] } }];

const STATEMENTS: Record<string, Record<string, unknown>> = {
  // Historic Sanctuary of Machu Picchu: a protected area from 8 January 1981, listed in 1983.
  Q3331815: { P31: P31('Q3331815', 'Q473972'), P571: [{ id: 'Q3331815$6efbcc28-4bad-e6cb-9b50-95961902812f', value: time('+1981-01-08T00:00:00Z', 11) }], P1435: listed('Q3331815', 1983) },
  // Grand Canyon National Park: a National Park of the United States and a national park from 1919, listed in 1979.
  Q220289: { P31: P31('Q220289', 'Q34918903', 'Q46169'), P571: [{ id: 'Q220289$7DE8BFC8-B9A9-4A8E-832E-5D305B1DB742', value: time('+1919-01-01T00:00:00Z', 9) }], P1435: listed('Q220289', 1979) },
  // Gros Morne National Park: a national park of Canada from 1 October 2005, listed in 1987.
  Q257598: { P31: P31('Q257598', 'Q1896949', 'Q46169'), P571: [{ id: 'Q257598$8091251b-4146-b40d-e639-31bcc09779fc', value: time('+2005-10-01T00:00:00Z', 11) }], P1435: listed('Q257598', 1987) },
  // Upper Middle Rhine Valley: a natural region and a World Heritage Site, with a start time of 2002 and nothing else.
  Q6668852: { P31: P31('Q6668852', 'Q1970725', 'Q9259'), P580: [{ id: 'Q6668852$8b3c95bf-4461-f419-6df4-623810d0a47c', value: time('+2002-00-00T00:00:00Z', 9) }] },
  // Sydney Opera House: an opera house, an architectural landmark and a historical cultural heritage site from 1973, listed in 2007.
  Q45178: { P31: P31('Q45178', 'Q153562', 'Q2319498', 'Q38048707'), P571: [{ id: 'Q45178$b3434d18-4919-a7e1-d07e-6c6f2442d392', value: time('+1973-00-00T00:00:00Z', 9) }], P1435: listed('Q45178', 2007) },
  // Centennial Hall in Wrocław: a multi-purpose hall, a hall and an architectural heritage monument from 1911, listed in 2006.
  Q155743: { P31: P31('Q155743', 'Q1763828', 'Q240854', 'Q811165'), P571: [{ id: 'Q155743$c3718c22-4487-45ae-a9f0-9cfbb4dfb6bb', value: time('+1911-00-00T00:00:00Z', 9) }], P1435: listed('Q155743', 2006) },
  // Church of the Ascension, Kolomenskoye: an Eastern Orthodox church building, an architectural landmark and,
  // as a class, a World Heritage Site, from 1528.
  Q220951: { P31: P31('Q220951', 'Q2031836', 'Q2319498', 'Q9259'), P571: [{ id: 'Q220951$08DC6BE6-F230-44F1-8DC1-D848A32256FC', value: time('+1528-00-00T00:00:00Z', 9) }], P1435: listed('Q220951', 1994) },
  // Lincoln Memorial: a National Memorial of the United States and a memorial, from 30 May 1922.
  Q213559: { P31: P31('Q213559', 'Q1967454', 'Q5003624'), P571: [{ id: 'Q213559$250de88f-4b14-f608-5500-2a662f583394', value: time('+1922-05-30T00:00:00Z', 11) }] },
  // Constructed items: a protected area declared in 1950 and dissolved in 1990; one declared in 1900, ended in 1950
  // and opened again in 1960; one whose only date is an opening on 1 June 2027, after the day the tests read on.
  Q100000011: { P31: P31('Q100000011', 'Q473972'), P571: [{ id: 'Q100000011$aa01', value: time('+1950-00-00T00:00:00Z', 9) }], P576: [{ id: 'Q100000011$aa02', value: time('+1990-00-00T00:00:00Z', 9) }] },
  Q100000012: { P31: P31('Q100000012', 'Q473972'), P571: [{ id: 'Q100000012$aa03', value: time('+1900-00-00T00:00:00Z', 9) }], P576: [{ id: 'Q100000012$aa04', value: time('+1950-00-00T00:00:00Z', 9) }], P1619: [{ id: 'Q100000012$aa05', value: time('+1960-00-00T00:00:00Z', 9) }] },
  Q100000013: { P31: P31('Q100000013', 'Q473972'), P1619: [{ id: 'Q100000013$aa06', value: time('+2027-06-01T00:00:00Z', 11) }] },
};

const TODAY = { year: 2026, month: 12, day: 7 };

const on = (y: number, rest: Record<string, unknown> = {}) =>
  expect.objectContaining({ year: y, month: null, day: null, span: null, circa: false, ...rest });
const open = (from: unknown) => ({ from, ended: false, until: null, ending: null, what: null });
const until = (from: unknown, end: unknown, ending: string | null = null) => ({ from, ended: true, until: end, ending, what: null });

const NAMED = ['Q3331815', 'Q220289', 'Q257598', 'Q6668852', 'Q45178', 'Q155743', 'Q220951', 'Q213559'];
const keyed = (qids: readonly string[]) => qids.map((qid) => ({ key: qid, qid }));

beforeEach(() => {
  vi.mocked(subsetRootsOfClasses).mockClear();
});

describe('a designation\'s item reports no beginning, and a building keeps its own (#2850)', () => {
  it('reads the parks, the sanctuary and the landscape as standing with no period, and each building from its year', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(NAMED));
    // Machu Picchu was there in 1980, the canyon in 1910 and the Rhine valley before 2002.
    for (const qid of ['Q3331815', 'Q220289', 'Q257598', 'Q6668852']) expect([qid, read.get(qid)]).toEqual([qid, { place: {} }]);
    expect(read.get('Q45178')?.place).toEqual({ stood: [open(on(1973, { property: 'P571' }))] });
    expect(read.get('Q155743')?.place).toEqual({ stood: [open(on(1911, { property: 'P571' }))] });
    // A building listed as a site of its own, whose item names the listing as a class.
    expect(read.get('Q220951')?.place).toEqual({ stood: [open(on(1528, { property: 'P571' }))] });
    // A designation's class beside a class of what was built: the memorial stands from 1922.
    expect(read.get('Q213559')?.place).toEqual({ stood: [open(on(1922, { month: 5, day: 30, property: 'P571' }))] });
  });

  it('asks whether a class is a built structure only of the classes the designations carry besides their own', async () => {
    await readLifetimes(subsetOnlyDoor(), keyed(NAMED));
    expect(subsetRootsOfClasses).toHaveBeenCalledTimes(1);
    const [classes, roots] = vi.mocked(subsetRootsOfClasses).mock.calls[0];
    expect(roots).toEqual(['Q811979']);
    expect(classes).toEqual(['Q1970725', 'Q2031836', 'Q2319498', 'Q5003624']);
  });

  it('reads the ends and gaps of a designation\'s item as on any place, with no beginning', async () => {
    const facts = await subsetStandingFacts(['Q100000011', 'Q100000012', 'Q100000013']);
    const read = (qid: string, end: Parameters<typeof lifetimeOf>[1], designation: boolean) =>
      lifetimeOf(facts.get(qid) as NonNullable<ReturnType<typeof facts.get>>, end, TODAY, null, designation).place;
    const dissolved = on(1990, { property: 'P576', statement: 'Q100000011$aa02' });
    // Read as ended by a rule, the place stood until its end; read as standing, the end is a use's.
    expect(read('Q100000011', { ending: null, asked: false }, true)).toEqual({ stood: [until(null, dissolved)] });
    expect(read('Q100000011', null, true)).toEqual({ used: [until(null, dissolved)] });
    expect(read('Q100000011', null, false)).toEqual({ stood: [open(on(1950, { property: 'P571' }))], used: [until(null, dissolved)] });
    // A gap stays a gap: it stood until 1950 from a date not known, and stands from 1960.
    expect(read('Q100000012', null, true)).toEqual({
      stood: [until(null, on(1950, { property: 'P576' })), open(on(1960, { property: 'P1619' }))],
    });
    // An opening still ahead is a designation's too, and begins nothing.
    expect(read('Q100000013', null, true)).toEqual({});
    expect(read('Q100000013', null, false)).toEqual({ stood: [open(on(2027, { month: 6, day: 1, property: 'P1619' }))] });
  });

  it('keeps the end a kind\'s rule reads on a designation\'s item', async () => {
    const read = await readLifetimes(subsetOnlyDoor(), keyed(['Q100000011']), { end: structureEnd });
    expect(read.get('Q100000011')?.place).toEqual({ stood: [until(null, on(1990, { property: 'P576' }), null)] });
  });
});

describe('the live service reads a designation as the subset does (#2850)', () => {
  const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });
  const lit = (value: string) => ({ type: 'literal', value });
  const node = (id: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/statement/${id.replace(/^(Q\d+)\$/, '$1-')}` });

  /** The rows the live query answers for one item: it exists, its classes, and its dated statements. */
  function rowsOf(qid: string) {
    const claims = STATEMENTS[qid] as Record<string, Array<{ id: string; value: unknown }>>;
    const classes = (claims.P31 ?? []).map(({ value }) => ({ e: e(qid), class: e(value as string) }));
    const dated = ['P571', 'P1619', 'P580', 'P576'].flatMap((property) => (claims[property] ?? []).map(({ id, value }) => {
      const stated = value as { time: string; precision: number };
      return { e: e(qid), datedProperty: lit(property), datedStatement: node(id), dated: lit(stated.time.replace(/^\+/, '').replace('-00-00', '-01-01')), datedPrecision: lit(String(stated.precision)) };
    }));
    return [{ e: e(qid), known: lit('10') }, ...classes, ...dated];
  }

  it('answers every named place as the subset does, asking the built structures of the designations\' classes alone', async () => {
    const sparql = vi.fn(async (query: string, options?: { kind?: string }) => {
      if (options?.kind !== 'classes') return NAMED.flatMap(rowsOf);
      const under = /VALUES \?c \{([^}]*)\}/.exec(query);
      if (under) {
        return [...under[1].matchAll(/wd:(Q\d+)/g)].map(([, cls]) => cls).filter((cls) => BUILT.has(cls))
          .map((cls) => ({ c: e(cls), root: e('Q811979') }));
      }
      return (TREES[/wd:(Q\d+)/.exec(query)?.[1] as string] ?? []).map((cls) => ({ c: e(cls) }));
    });
    const live = await readLifetimes(sparql, keyed(NAMED));
    const subset = await readLifetimes(subsetOnlyDoor(), keyed(NAMED));
    expect(live).toEqual(subset);
    // The question is one the parity harness reads back against the subset.
    const asked = sparql.mock.calls.map(([query]) => query).filter((query) => query.includes('VALUES ?c'));
    expect(asked).toHaveLength(1);
    const shape = SHAPES.find((candidate) => candidate.asked(asked[0]) !== null);
    expect([shape?.name, shape?.asked(asked[0])]).toEqual(['roots of classes', ['Q811979', '|', 'Q1970725', 'Q2031836', 'Q2319498', 'Q5003624']]);
  });
});
