/**
 * The places a run of Famous people's houses reads, as the local Wikidata
 * subset holds them: those of the pool, those the listed people's statements
 * name and those the source holds already, which are read again whether or not
 * anything still leads to them.
 */

import { pool } from '../../../db/index.js';
import { subsetWikipediaArticles } from '../subset/kit.js';
import { chunk } from '../wikidataQueries.js';
import type { HomePlace } from './choice.js';
import type { LifeStatement } from './statements.js';

const PLACES_AN_ASK = 2000;

/** Tomb and mausoleum, whose person never lived there. */
const TOMBS = ['Q381885', 'Q162875'];
/** Museum, house and historic house museum: a place of one of these is more than a tomb. */
const LIVED_IN = ['Q33506', 'Q3947', 'Q2087181'];

/** Which of the items are tombs and nothing a person could have lived in. */
async function tombsAmong(items: readonly string[]): Promise<Set<string>> {
  const { rows } = await pool.query<{ item: string }>(
    `SELECT c.subject AS item
       FROM wikidata_claims c JOIN wikidata_class_closure k ON k.class = c.value_item
      WHERE c.subject = ANY($1::text[]) AND c.property = 'P31' AND c.rank >= 0
        AND k.ancestor = ANY($2::text[] || $3::text[])
      GROUP BY c.subject
     HAVING bool_or(k.ancestor = ANY($2::text[])) AND NOT bool_or(k.ancestor = ANY($3::text[]))`,
    [items, TOMBS, LIVED_IN],
  );
  return new Set(rows.map(({ item }) => item));
}

/** Each of the items as a place that may be a home. */
export async function homePlaces(
  items: Iterable<string>, statements: ReadonlyMap<string, readonly LifeStatement[]>,
): Promise<HomePlace[]> {
  const places: HomePlace[] = [];
  for (const batch of chunk([...new Set(items)].sort(), PLACES_AN_ASK)) {
    const [titles, tombs] = [await subsetWikipediaArticles(batch), await tombsAmong(batch)];
    places.push(...batch.map(item => ({
      item, titles: titles.get(item) ?? {}, tomb: tombs.has(item), statements: statements.get(item) ?? [],
    })));
  }
  return places;
}
