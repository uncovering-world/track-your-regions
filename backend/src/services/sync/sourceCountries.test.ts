/**
 * The countries a source names on its record, as the base layer's codes
 * (#2135). The places and their statements are real, read off the
 * development subset on 2026-12-09: Trajan's Bridge (Q849786) in Serbia
 * (Q403) and Romania (Q218); Seleucia Pieria (Q1605894), Turkey (Q43)
 * preferred over Syria (Q858); the Hurva Synagogue (Q1151525), whose Israel
 * (Q801) statement is marked disputed by Palestine (Q219060); and Kosovo
 * (Q1246), whose `P298` reads `XKS`. The former state is synthetic,
 * `Q9000000…`, and stands for one whose `P298` no country holds today.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./subset/entities.js', async (actual) => ({ ...(await actual<object>()), entitiesOf: vi.fn() }));

import type { CompactEntity, CompactStatement } from '../dumps/wikidata/compactEntity.js';
import { entitiesOf, type Kept } from './subset/entities.js';
import { subsetDoor } from './subset/reader.js';
import type { SparqlFn } from './wikidataQueries.js';
import { alpha2OfGadmCountry, fetchItemCountries, gadmCountriesOfAlpha2, gadmCountriesOfAlpha3 } from './sourceCountries.js';

const TRAJANS_BRIDGE = 'Q849786';
const SELEUCIA_PIERIA = 'Q1605894';
const HURVA_SYNAGOGUE = 'Q1151525';
const SERBIA = 'Q403';
const ROMANIA = 'Q218';
const TURKEY = 'Q43';
const SYRIA = 'Q858';
const ISRAEL = 'Q801';
const PALESTINE = 'Q219060';
const KOSOVO = 'Q1246';
/** Synthetic ids, standing for no real item. */
const SYNTHETIC = { formerState: 'Q900000041', placeInIt: 'Q900000042', placeInKosovo: 'Q900000043', undisputed: 'Q900000044' };

describe("UNESCO's states parties", () => {
  it('are read from ISO alpha-2 into GADM codes, each once and sorted', () => {
    // Victoria Falls; Kluane / Wrangell-St. Elias / Glacier Bay / Tatshenshini-Alsek.
    expect(gadmCountriesOfAlpha2(['ZW', 'ZM'])).toEqual(['ZMB', 'ZWE']);
    expect(gadmCountriesOfAlpha2(['us', 'CA', 'US'])).toEqual(['CAN', 'USA']);
    // The Armenian Monastic Ensembles of Iran.
    expect(gadmCountriesOfAlpha2(['IR'])).toEqual(['IRN']);
  });

  it("read Kosovo as GADM's own code, which ISO does not list, and back as a coverage survey names a country", () => {
    expect(gadmCountriesOfAlpha2(['XK'])).toEqual(['XKO']);
    expect([alpha2OfGadmCountry('XKO'), alpha2OfGadmCountry('GBR'), alpha2OfGadmCountry('XCA')]).toEqual(['XK', 'GB', null]);
  });

  it('name none where there are none, or none ISO lists', () => {
    expect(gadmCountriesOfAlpha2(null)).toBeNull();
    expect(gadmCountriesOfAlpha2([])).toBeNull();
    expect(gadmCountriesOfAlpha2(['ZZ'])).toBeNull();
  });
});

describe("a Wikidata country's P298", () => {
  it('is kept where a country holds it today, and dropped where none does', () => {
    expect(gadmCountriesOfAlpha3(['SRB', 'ROU'])).toEqual(['ROU', 'SRB']);
    expect(gadmCountriesOfAlpha3(['XKS'])).toEqual(['XKO']);
    expect(gadmCountriesOfAlpha3(['SUN', 'YUG'])).toBeNull();
  });
});

const statement = (value: string, qualifiers?: CompactStatement['qualifiers'], rank?: CompactStatement['rank']): CompactStatement => ({
  id: `s-${value}`, value, ...(qualifiers ? { qualifiers } : {}), ...(rank ? { rank } : {}),
});
const kept = (id: string, claims: CompactEntity['claims']): Kept => ({
  sitelinks: 0, entity: { id, labels: {}, descriptions: {}, claims, sitelinks: {} },
});
const code = (alpha3: string) => ({ P298: [statement(alpha3)] });

const ENTITIES = new Map<string, Kept>([
  [TRAJANS_BRIDGE, kept(TRAJANS_BRIDGE, { P17: [statement(SERBIA), statement(ROMANIA)] })],
  [SELEUCIA_PIERIA, kept(SELEUCIA_PIERIA, { P17: [statement(TURKEY, undefined, 'preferred'), statement(SYRIA)] })],
  [HURVA_SYNAGOGUE, kept(HURVA_SYNAGOGUE, { P17: [statement(ISRAEL, { P1310: [PALESTINE] }), statement(PALESTINE)] })],
  [SYNTHETIC.placeInIt, kept(SYNTHETIC.placeInIt, { P17: [statement(SYNTHETIC.formerState)] })],
  [SYNTHETIC.placeInKosovo, kept(SYNTHETIC.placeInKosovo, { P17: [statement(KOSOVO)] })],
  [SYNTHETIC.undisputed, kept(SYNTHETIC.undisputed, { P17: [statement(SERBIA, { P1310: [{ novalue: true }] })] })],
  [SERBIA, kept(SERBIA, code('SRB'))],
  [ROMANIA, kept(ROMANIA, code('ROU'))],
  [TURKEY, kept(TURKEY, code('TUR'))],
  [SYRIA, kept(SYRIA, code('SYR'))],
  [ISRAEL, kept(ISRAEL, code('ISR'))],
  [PALESTINE, kept(PALESTINE, code('PSE'))],
  [SYNTHETIC.formerState, kept(SYNTHETIC.formerState, { P298: [statement('YUG')] })],
  [KOSOVO, kept(KOSOVO, { P298: [statement('XKX', undefined, 'deprecated'), statement('XKS')] })],
]);

describe("an item's countries, read off the subset", () => {
  beforeEach(() => {
    vi.mocked(entitiesOf).mockReset();
    vi.mocked(entitiesOf).mockImplementation(async (ids: string[] = []) => new Map(ids.flatMap((id) => {
      const entity = ENTITIES.get(id);
      return entity ? [[id, entity] as const] : [];
    })));
  });

  it('are the countries of its best-ranked statements, by their P298', async () => {
    const countries = await fetchItemCountries(subsetDoor(vi.fn()), [TRAJANS_BRIDGE, SELEUCIA_PIERIA, SYNTHETIC.placeInKosovo]);
    expect(countries.get(TRAJANS_BRIDGE)).toEqual(['ROU', 'SRB']);
    expect(countries.get(SELEUCIA_PIERIA)).toEqual(['TUR']);
    expect(countries.get(SYNTHETIC.placeInKosovo)).toEqual(['XKO']);
  });

  it('leave out a statement marked disputed, and keep one whose disputer is of no value', async () => {
    const countries = await fetchItemCountries(subsetDoor(vi.fn()), [HURVA_SYNAGOGUE, SYNTHETIC.undisputed]);
    expect(countries.get(HURVA_SYNAGOGUE)).toEqual(['PSE']);
    expect(countries.get(SYNTHETIC.undisputed)).toEqual(['SRB']);
  });

  it('name none for a state no country stands for today, and leave out an item the subset does not keep', async () => {
    const countries = await fetchItemCountries(subsetDoor(vi.fn()), [SYNTHETIC.placeInIt, 'Q900000049']);
    expect(countries.get(SYNTHETIC.placeInIt)).toBeNull();
    expect(countries.has('Q900000049')).toBe(false);
  });
});

describe("an item's countries, asked live", () => {
  const uri = (id: string) => ({ value: `http://www.wikidata.org/entity/${id}` });

  it('ask for the best-ranked, current and undisputed statements, and answer every item asked', async () => {
    const sparql = vi.fn(async () => [
      { e: uri(TRAJANS_BRIDGE), code: { value: 'SRB' } },
      { e: uri(TRAJANS_BRIDGE), code: { value: 'ROU' } },
      { e: uri(HURVA_SYNAGOGUE), code: { value: 'PSE' } },
    ]) as unknown as SparqlFn & ReturnType<typeof vi.fn>;
    const countries = await fetchItemCountries(sparql, [TRAJANS_BRIDGE, HURVA_SYNAGOGUE, SYNTHETIC.placeInIt, TRAJANS_BRIDGE]);
    expect(Object.fromEntries(countries)).toEqual({
      [TRAJANS_BRIDGE]: ['ROU', 'SRB'], [HURVA_SYNAGOGUE]: ['PSE'], [SYNTHETIC.placeInIt]: null,
    });
    const [query] = sparql.mock.calls[0] as unknown as [string];
    expect(query).toContain('wikibase:BestRank ; ps:P17 ?country');
    expect(query).toContain('FILTER NOT EXISTS { ?st17 pq:P582 ?ended }');
    expect(query).toContain('FILTER NOT EXISTS { ?st17 pq:P1310 ?disputedBy }');
    expect(query).toContain('ps:P298 ?code');
  });

  it('ask nothing for no items, nor for an id that is no item', async () => {
    const sparql = vi.fn() as unknown as SparqlFn;
    expect((await fetchItemCountries(sparql, [])).size).toBe(0);
    expect((await fetchItemCountries(sparql, ['Q1 } ?x ?y ?z . {'])).size).toBe(0);
    expect(sparql).not.toHaveBeenCalled();
  });
});
