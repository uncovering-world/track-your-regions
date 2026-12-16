/**
 * The observation decks Wikidata states of each skyscraper (#3075), read off
 * the local subset as `fetchDeckParts` (`skyscrapers/decks.ts`) asks the live
 * service: an item of the deck classes the building has as a part (`P527`),
 * or one that names the building as what it is part of (`P361`). Every
 * statement is read at its best rank, as `wdt:` reads it.
 */

import { pool } from '../../../db/index.js';
import { BEST } from './entities.js';

/** Each building of `buildings` with the decks it has, each an item whose class is one of `deckClasses`; a building with none has no entry. */
export async function subsetDeckParts(buildings: readonly string[], deckClasses: ReadonlySet<string>): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!buildings.length || !deckClasses.size) return out;
  const result = await pool.query<{ building: string; deck: string }>(
    `SELECT DISTINCT parts.building, parts.deck FROM (
       SELECT c.subject AS building, c.value_item AS deck FROM wikidata_claims c
        WHERE c.property = 'P527' AND c.subject = ANY($1::text[]) AND c.value_item IS NOT NULL AND c.rank >= 0 AND ${BEST('c')}
       UNION ALL
       SELECT c.value_item, c.subject FROM wikidata_claims c
        WHERE c.property = 'P361' AND c.value_item = ANY($1::text[]) AND c.rank >= 0 AND ${BEST('c')}
     ) parts
     WHERE EXISTS (SELECT 1 FROM wikidata_claims t
                    WHERE t.subject = parts.deck AND t.property = 'P31' AND t.value_item = ANY($2::text[]) AND t.rank >= 0 AND ${BEST('t')})
     ORDER BY parts.building, parts.deck`,
    [[...buildings], [...deckClasses]],
  );
  for (const row of result.rows) out.set(row.building, [...(out.get(row.building) ?? []), row.deck]);
  return out;
}
