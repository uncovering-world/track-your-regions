/**
 * The countries a source names on its record, as rows of the registry of
 * countries (#2135). The places and their statements are real, read off the
 * development subset on 2026-12-09: Trajan's Bridge (Q849786) in Serbia
 * (Q403) and Romania (Q218); Seleucia Pieria (Q1605894), Turkey (Q43)
 * preferred over Syria (Q858); the Hurva Synagogue (Q1151525), whose Israel
 * (Q801) statement is marked disputed by Palestine (Q219060); and Stutthof
 * (Q152470) in Nazi Germany (Q7318), which the registry does not hold. The
 * registry's rows are the development database's (13-countries.sql): Zambia
 * `ZM` Q953, Zimbabwe `ZW` Q954, Romania `RO` Q218, Serbia `RS` Q403. The
 * other place is synthetic, `Q9000000…`, and stands for none.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./subset/entities.js', async (actual) => ({ ...(await actual<object>()), entitiesOf: vi.fn() }));
vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn() } }));

import { pool } from '../../db/index.js';
import type { CompactEntity, CompactStatement } from '../dumps/wikidata/compactEntity.js';
import { entitiesOf, type Kept } from './subset/entities.js';
import { subsetDoor } from './subset/reader.js';
import type { SparqlFn } from './wikidataQueries.js';
import { fetchItemCountries, resolveCountries } from './sourceCountries.js';

const TRAJANS_BRIDGE = 'Q849786';
const SELEUCIA_PIERIA = 'Q1605894';
const HURVA_SYNAGOGUE = 'Q1151525';
const SERBIA = 'Q403';
const ROMANIA = 'Q218';
const TURKEY = 'Q43';
const SYRIA = 'Q858';
const ISRAEL = 'Q801';
const PALESTINE = 'Q219060';
const NAZI_GERMANY = 'Q7318';
/** Synthetic ids, standing for no real item. */
const SYNTHETIC = { inNaziGermany: 'Q900000042', undisputed: 'Q900000044' };

/** The registry's rows the specs read, as the development database holds them. */
const REGISTRY = [
  { id: 251, key: 'ZM', item: 'Q953' },
  { id: 252, key: 'ZW', item: 'Q954' },
  { id: 190, key: 'RO', item: ROMANIA },
  { id: 192, key: 'RS', item: SERBIA },
];

describe('what a source names, resolved through the registry of countries', () => {
  beforeEach(() => {
    vi.mocked(pool.query).mockReset();
    vi.mocked(pool.query).mockImplementation((async (_sql: string, [keys, items]: [string[], string[]]) => ({
      rows: REGISTRY.filter((row) => keys.includes(row.key) || items.includes(row.item)),
    })) as never);
  });

  it("reads UNESCO's states parties by key and a Wikidata item's countries by item, each once and in order", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const resolved = await resolveCountries(new Map([
      // Victoria Falls, as the list names it; Trajan's Bridge, as its P17 does.
      ['1509', { keys: ['zw', 'ZM', 'ZM'] }],
      [TRAJANS_BRIDGE, { items: [SERBIA, ROMANIA] }],
    ]), '[test]');
    expect(Object.fromEntries(resolved)).toEqual({ 1509: [251, 252], [TRAJANS_BRIDGE]: [190, 192] });
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('keeps a country the registry lacks out, never invents one, and says so once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const resolved = await resolveCountries(new Map([
      [SYNTHETIC.inNaziGermany, { items: [NAZI_GERMANY] }],
      ['other', { items: [NAZI_GERMANY, SERBIA] }],
      ['none', { keys: null }],
    ]), '[test]');
    expect(Object.fromEntries(resolved)).toEqual({ [SYNTHETIC.inNaziGermany]: null, other: [192], none: null });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0].slice(1)).toEqual(['[test]', NAZI_GERMANY]);
    warn.mockRestore();
  });

  it('asks the registry nothing where nothing is named', async () => {
    expect(Object.fromEntries(await resolveCountries(new Map([['x', {}]]), '[test]'))).toEqual({ x: null });
    expect(pool.query).not.toHaveBeenCalled();
  });
});

const statement = (value: string, qualifiers?: CompactStatement['qualifiers'], rank?: CompactStatement['rank']): CompactStatement => ({
  id: `s-${value}`, value, ...(qualifiers ? { qualifiers } : {}), ...(rank ? { rank } : {}),
});
const kept = (id: string, claims: CompactEntity['claims']): Kept => ({
  sitelinks: 0, entity: { id, labels: {}, descriptions: {}, claims, sitelinks: {} },
});

const ENTITIES = new Map<string, Kept>([
  [TRAJANS_BRIDGE, kept(TRAJANS_BRIDGE, { P17: [statement(SERBIA), statement(ROMANIA)] })],
  [SELEUCIA_PIERIA, kept(SELEUCIA_PIERIA, { P17: [statement(TURKEY, undefined, 'preferred'), statement(SYRIA)] })],
  [HURVA_SYNAGOGUE, kept(HURVA_SYNAGOGUE, { P17: [statement(ISRAEL, { P1310: [PALESTINE] }), statement(PALESTINE)] })],
  [SYNTHETIC.inNaziGermany, kept(SYNTHETIC.inNaziGermany, { P17: [statement(NAZI_GERMANY)] })],
  [SYNTHETIC.undisputed, kept(SYNTHETIC.undisputed, { P17: [statement(SERBIA, { P1310: [{ novalue: true }] })] })],
]);

describe("an item's countries, read off the subset", () => {
  beforeEach(() => {
    vi.mocked(entitiesOf).mockReset();
    vi.mocked(entitiesOf).mockImplementation(async (ids: string[] = []) => new Map(ids.flatMap((id) => {
      const entity = ENTITIES.get(id);
      return entity ? [[id, entity] as const] : [];
    })));
  });

  it('are the items of its best-ranked statements', async () => {
    const countries = await fetchItemCountries(subsetDoor(vi.fn()), [TRAJANS_BRIDGE, SELEUCIA_PIERIA, SYNTHETIC.inNaziGermany]);
    expect(countries.get(TRAJANS_BRIDGE)).toEqual([ROMANIA, SERBIA]);
    expect(countries.get(SELEUCIA_PIERIA)).toEqual([TURKEY]);
    // Read as the item names it; the registry, which holds no Nazi Germany, keeps it out.
    expect(countries.get(SYNTHETIC.inNaziGermany)).toEqual([NAZI_GERMANY]);
  });

  it('leave out a statement marked disputed, and keep one whose disputer is of no value', async () => {
    const countries = await fetchItemCountries(subsetDoor(vi.fn()), [HURVA_SYNAGOGUE, SYNTHETIC.undisputed]);
    expect(countries.get(HURVA_SYNAGOGUE)).toEqual([PALESTINE]);
    expect(countries.get(SYNTHETIC.undisputed)).toEqual([SERBIA]);
  });

  it('leave out an item the subset does not keep', async () => {
    const countries = await fetchItemCountries(subsetDoor(vi.fn()), ['Q900000049']);
    expect(countries.has('Q900000049')).toBe(false);
  });
});

describe("an item's countries, asked live", () => {
  const uri = (id: string) => ({ value: `http://www.wikidata.org/entity/${id}` });

  it('ask for the best-ranked, current and undisputed statements, and answer every item asked', async () => {
    const sparql = vi.fn(async () => [
      { e: uri(TRAJANS_BRIDGE), country: uri(SERBIA) },
      { e: uri(TRAJANS_BRIDGE), country: uri(ROMANIA) },
      { e: uri(HURVA_SYNAGOGUE), country: uri(PALESTINE) },
    ]) as unknown as SparqlFn & ReturnType<typeof vi.fn>;
    const countries = await fetchItemCountries(sparql, [TRAJANS_BRIDGE, HURVA_SYNAGOGUE, SYNTHETIC.undisputed, TRAJANS_BRIDGE]);
    expect(Object.fromEntries(countries)).toEqual({
      [TRAJANS_BRIDGE]: [ROMANIA, SERBIA], [HURVA_SYNAGOGUE]: [PALESTINE], [SYNTHETIC.undisputed]: null,
    });
    const [query] = sparql.mock.calls[0] as unknown as [string];
    expect(query).toContain('wikibase:BestRank ; ps:P17 ?country');
    expect(query).toContain('FILTER NOT EXISTS { ?st17 pq:P582 ?ended }');
    expect(query).toContain('FILTER NOT EXISTS { ?st17 pq:P1310 ?disputedBy }');
    expect(query).not.toContain('P298');
  });

  it('ask nothing for no items, nor for an id that is no item', async () => {
    const sparql = vi.fn() as unknown as SparqlFn;
    expect((await fetchItemCountries(sparql, [])).size).toBe(0);
    expect((await fetchItemCountries(sparql, ['Q1 } ?x ?y ?z . {'])).size).toBe(0);
    expect(sparql).not.toHaveBeenCalled();
  });
});
