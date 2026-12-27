/**
 * Whose articles are looked for in the Wikipedias' files (ADR-0336 decision 1):
 * the people of the world list, by the title Wikidata gives each one's article
 * in an edition.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import type { WikidataSitelinksRow } from '../../../db/schema.generated.js';
import { readFamousPeople } from '../../famousPeople/people.js';
import { PERSON_EDITIONS, type PersonEdition } from './editions.js';

/** The item of each person who has an article in an edition, by its title. */
export type PeopleByTitle = ReadonlyMap<string, string>;

/** Whose articles are looked for: how many people there are, and the titles in each edition. */
export interface LookedFor {
  people: number;
  titles: ReadonlyMap<PersonEdition, PeopleByTitle>;
}

/**
 * The people of the world list and their articles, from the local Wikidata
 * copy. An edition with none stops the build before it reads anything: a copy of
 * Wikidata that is missing or emptied would otherwise read as people nobody
 * has written about.
 */
export async function articlesLookedFor(): Promise<LookedFor> {
  const people = [...readFamousPeople().values()].filter(({ list }) => list === 'world').map(({ wikidata }) => wikidata);
  const { rows } = await pool.query<WikidataSitelinksRow>(
    'SELECT id, site, title FROM wikidata_sitelinks WHERE site = ANY($1::text[]) AND id = ANY($2::text[]) ORDER BY id', [PERSON_EDITIONS, people],
  );
  const titles = new Map(PERSON_EDITIONS.map(wiki => [wiki, new Map(rows.filter(({ site }) => site === wiki).map(({ title, id }) => [title, id]))]));
  const without = PERSON_EDITIONS.filter(wiki => titles.get(wiki)!.size === 0);
  if (without.length > 0) {
    throw new Error(`The Wikidata copy names no article of a famous person in ${without.join(', ')}: build it first, then this copy`);
  }
  return { people: people.length, titles };
}
