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
/** Museum and historic house museum. */
const MUSEUMS = ['Q33506', 'Q2087181'];
/** Prison, concentration camp, internment camp, prisoner-of-war camp, labour camp, penal colony, detention centre, ghetto, castle, fortification, fortress and citadel. */
const CONFINING = [
  'Q40357', 'Q152081', 'Q5996900', 'Q1070290', 'Q628505', 'Q1140316', 'Q2945301', 'Q152018', 'Q23413', 'Q57821', 'Q57831', 'Q88291',
];
/** What makes a place more than a tomb: a museum or a house. */
const LIVED_IN = [...MUSEUMS, 'Q3947'];

/** Which of the items are museums, which are tombs and nothing a person could have lived in, and at which people were held. */
async function classesOf(items: readonly string[]): Promise<Map<string, Pick<HomePlace, 'tomb' | 'museum' | 'confines'>>> {
  const { rows } = await pool.query<{ item: string; tomb: boolean; museum: boolean; confines: boolean }>(
    `SELECT c.subject AS item,
            bool_or(k.ancestor = ANY($2::text[])) AND NOT bool_or(k.ancestor = ANY($3::text[])) AS tomb,
            bool_or(k.ancestor = ANY($4::text[])) AS museum,
            bool_or(k.ancestor = ANY($5::text[])) AS confines
       FROM wikidata_claims c JOIN wikidata_class_closure k ON k.class = c.value_item
      WHERE c.subject = ANY($1::text[]) AND c.property = 'P31' AND c.rank >= 0
        AND k.ancestor = ANY($2::text[] || $3::text[] || $5::text[])
      GROUP BY c.subject`,
    [items, TOMBS, LIVED_IN, MUSEUMS, CONFINING],
  );
  return new Map(rows.map(({ item, ...classes }) => [item, classes]));
}

/** Each of the items as a place that may be a home. */
export async function homePlaces(
  items: Iterable<string>, statements: ReadonlyMap<string, readonly LifeStatement[]>,
): Promise<HomePlace[]> {
  const places: HomePlace[] = [];
  for (const batch of chunk([...new Set(items)].sort(), PLACES_AN_ASK)) {
    const [titles, classes] = [await subsetWikipediaArticles(batch), await classesOf(batch)];
    places.push(...batch.map(item => ({
      item, titles: titles.get(item) ?? {}, ...(classes.get(item) ?? { tomb: false, museum: false, confines: false }), statements: statements.get(item) ?? [],
    })));
  }
  return places;
}
