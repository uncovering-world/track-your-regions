/**
 * The items the subset keeps because a run asks about them, though no rule of
 * its scope reaches them (ADR-0300 decision 5): everybody on the lists of famous
 * people, the works a curator placed by hand, and what the articles about houses link and name, which says whether a
 * house was somebody's home. Greta Holm has no coordinate, and no building names
 * her as its architect; the article about her house links her. The statues of
 * Rahotep and Nofret were added to their museum by hand because Wikidata says
 * nowhere that they stand there, so no kept place reaches them (#3741).
 *
 * They are added to what the first pass kept, never written into it: they change
 * with the lists and with each build of the articles, and the first pass is four
 * hours of scanning. The disk check does not weigh them: some tens of thousands of
 * items beside tens of millions are well inside its margin.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { createHash } from 'node:crypto';
import { pool } from '../../../db/index.js';
import type { HouseArticleLinksRow } from '../../../db/schema.generated.js';
import { readFamousPeople } from '../../famousPeople/people.js';
import type { IdSet } from './idSets.js';

const numberOf = (item: string): number => Number(item.slice(1));

/**
 * The items asked about, by number. Without the articles about houses, which a
 * crash of the database empties, the people they link are in no list here, and
 * the build says so.
 */
export async function itemsAsked(onNote?: (note: string) => void): Promise<number[]> {
  const { rows } = await pool.query<Pick<HouseArticleLinksRow, 'item'>>('SELECT DISTINCT item FROM house_article_links');
  if (rows.length === 0) onNote?.('no articles about houses are kept, so the people they link are not looked for: build this copy again after theirs');
  const { rows: placed } = await pool.query<{ item: string }>(
    `SELECT DISTINCT t.external_id AS item FROM treasures t
       JOIN experience_treasures et ON et.treasure_id = t.id JOIN experience_treasure_placements p ON p.link_id = et.id
      WHERE p.evidence = 'curator' AND t.external_id ~ '^Q[1-9][0-9]*$'`);
  return [...new Set([...readFamousPeople().keys(), ...rows.map(({ item }) => item), ...placed.map(({ item }) => item)])].map(numberOf);
}

/** What was added to the scope: how many items no rule had kept, some of which the dump may not hold, and which, as one value. */
export interface AskedItems { count: number; key: string }

/** Add them to what is kept. */
export function keepAsked(kept: IdSet, asked: readonly number[]): AskedItems {
  const added = asked.filter(id => kept.add(id)).sort((a, b) => a - b);
  return { count: added.length, key: createHash('sha256').update(added.join()).digest('hex') };
}
