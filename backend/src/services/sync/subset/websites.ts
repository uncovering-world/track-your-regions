/**
 * The official websites each item states, read off the local Wikidata subset
 * for a run that reads the rest of an item live: the World Heritage run's
 * components (#3650). The query service states no order among an item's
 * addresses, and Casa Batlló's item states nine, one a language: read here, by
 * the rule every kind reads them by, the one a part shows is the one a kind reading the
 * same item gives (`websitesOf`).
 */

import { pool } from '../../../db/index.js';
import { heldSubset } from '../../dumps/wikidata/subsetTables.js';
import type { CompactStatement } from '../../dumps/wikidata/compactEntity.js';
import { websitesOf } from './values.js';

/**
 * The websites of each of `items` the subset keeps, the one a reader takes
 * first, and none where it states none. An item the subset does not keep, and every item where none is held, has no
 * entry: nothing was read of it, which is not to say it has no website.
 */
export async function subsetWebsites(items: readonly string[]): Promise<Map<string, string[]>> {
  if (items.length === 0 || !await heldSubset()) return new Map();
  const { rows } = await pool.query<{ id: string; stated: CompactStatement[] | null }>(
    `SELECT id, entity -> 'claims' -> 'P856' AS stated FROM wikidata_entities WHERE id = ANY($1::text[])`, [[...items]],
  );
  return new Map(rows.map(row => [row.id, websitesOf(row.stated ?? undefined)]));
}
