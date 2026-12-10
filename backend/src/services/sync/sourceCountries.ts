/**
 * The countries a source names on its record of a place, as rows of the
 * registry of countries (#2135, `countries` in `db/init/13-countries.sql`): a
 * country is an entity, read by its key (the ISO 3166-1 alpha-2 code, or an
 * `x-` key for one ISO does not list) or by its Wikidata item, and the
 * record's view keeps the registry's ids (`source_records.reported_countries`).
 * A source's list is its view, never the place's country, which is read per
 * point of view from the regions it is placed in (`place_countries()`,
 * ADR-0232 decision 5).
 *
 * - **UNESCO** names its states parties in ISO alpha-2, read as the registry's
 *   keys: Victoria Falls `ZM, ZW` is Zambia and Zimbabwe.
 * - **A Wikidata item** names the countries of its `P17` statements at their
 *   best rank, with no end time and not disputed (`P1310`), read as the
 *   registry's items (`fetchItemCountries`): Trajan's Bridge Romania and
 *   Serbia; Seleucia Pieria Turkey alone, whose statement is preferred over
 *   Syria's; the Hurva Synagogue Palestine alone, since its Israel statement is
 *   marked disputed by Palestine; the Western Wall none, since its one best
 *   statement is marked disputed.
 * - **A country the registry does not hold names nothing, and the run says
 *   so** (`resolveCountries`): Stutthof's Nazi Germany, the Soviet Union and
 *   Yugoslavia are no entry of it, so a record naming only them names none,
 *   and none is invented.
 */

import { pool } from '../../db/index.js';
import type { CountriesRow } from '../../db/schema.generated.js';
import { readsSubset } from './subset/reader.js';
import { entitiesOf } from './subset/entities.js';
import { isNoValue, itemsOf, standingStatements } from './subset/values.js';
import type { CompactStatement } from '../dumps/wikidata/compactEntity.js';
import { chunk, standing, values, type SparqlFn } from './wikidataQueries.js';
import { extractQid, isQid } from './wikidataUtils.js';

const BATCH = 100;

/**
 * A `P17` statement the item's editors mark as disputed by someone (`P1310`), which names no
 * country. A disputer of no value is none, since WDQS writes it as `wdno:P1310` rather than a
 * `pq:` triple, as `hasEnded` reads an end time.
 */
const disputed = (statement: CompactStatement) => (statement.qualifiers?.P1310 ?? []).some((value) => !isNoValue(value));

/** A list of items as a record's view is read: each once and sorted, or null where it names none. */
function heldItems(items: Iterable<string>): string[] | null {
  const held = [...new Set(items)].sort();
  return held.length ? held : null;
}

/** Each kept item's countries, read off the local subset: an item it does not keep has no entry. */
async function subsetItemCountries(qids: string[]): Promise<Map<string, string[] | null>> {
  const places = await entitiesOf(qids);
  return new Map([...places].map(([qid, { entity }]) => [
    qid, heldItems(itemsOf(standingStatements(entity.claims.P17).filter((statement) => !disputed(statement)))),
  ] as const));
}

/** Each asked item's countries, from the live query service: an item it answers nothing for names none. */
async function liveItemCountries(sparql: SparqlFn, qids: string[]): Promise<Map<string, string[] | null>> {
  const found = new Map<string, string[]>(qids.map((qid) => [qid, []]));
  for (const batch of chunk(qids, BATCH)) {
    const answer = await sparql(`
      SELECT ?e ?country WHERE {
        VALUES ?e { ${values(batch)} }
        ${standing('?e', 'P17', '?country')}
        FILTER NOT EXISTS { ?st17 pq:P1310 ?disputedBy }
      }`, { kind: 'edges', label: `the countries of ${batch.length} places` });
    for (const row of answer) {
      const qid = extractQid(row.e?.value ?? '');
      const country = extractQid(row.country?.value ?? '');
      if (isQid(qid) && isQid(country)) found.get(qid)?.push(country);
    }
  }
  return new Map([...found].map(([qid, countries]) => [qid, heldItems(countries)] as const));
}

/**
 * The countries each item names, as their Wikidata items, read through the run's door:
 * the local subset where the run reads it, the live query service otherwise.
 * An item with no entry is one the door could read nothing of; null is one
 * that names no country.
 */
export async function fetchItemCountries(sparql: SparqlFn, qids: readonly string[]): Promise<Map<string, string[] | null>> {
  const asked = [...new Set(qids)].filter(isQid);
  if (!asked.length) return new Map();
  return readsSubset(sparql) ? subsetItemCountries(asked) : liveItemCountries(sparql, asked);
}

/** What a source names of one record's countries: registry keys (UNESCO's alpha-2), or Wikidata items. */
export interface NamedCountries {
  keys?: readonly string[] | null;
  items?: readonly string[] | null;
}

/**
 * The registry ids of the countries each record names (#2135): each key read
 * case-blind as an entry's key, each item as an entry's item, each id once and
 * in order, or null where the record names none the registry holds. A key or
 * item the registry lacks is left out and logged once per run, never invented.
 */
export async function resolveCountries(
  named: ReadonlyMap<string, NamedCountries>,
  logPrefix: string,
): Promise<Map<string, number[] | null>> {
  const keys = [...new Set([...named.values()].flatMap(({ keys: k }) => (k ?? []).map((key) => key.toUpperCase())))];
  const items = [...new Set([...named.values()].flatMap(({ items: i }) => i ?? []))];
  const { rows } = keys.length || items.length
    ? await pool.query<Pick<CountriesRow, 'id' | 'key' | 'item'>>(
      'SELECT id, key, item FROM countries WHERE upper(key) = ANY($1::text[]) OR item = ANY($2::text[])', [keys, items],
    )
    : { rows: [] };
  const byKey = new Map(rows.map((row) => [row.key.toUpperCase(), row.id] as const));
  const byItem = new Map(rows.flatMap((row) => (row.item ? [[row.item, row.id] as const] : [])));
  const lacked = [...keys.filter((key) => !byKey.has(key)), ...items.filter((item) => !byItem.has(item))];
  if (lacked.length) {
    console.warn('%s The registry of countries holds no %s; a record naming only these names none', logPrefix, lacked.sort().join(', '));
  }
  return new Map([...named].map(([record, { keys: k, items: i }]) => {
    const ids = [...new Set([
      ...(k ?? []).flatMap((key) => byKey.get(key.toUpperCase()) ?? []),
      ...(i ?? []).flatMap((item) => byItem.get(item) ?? []),
    ])].sort((x, y) => x - y);
    return [record, ids.length ? ids : null] as const;
  }));
}
