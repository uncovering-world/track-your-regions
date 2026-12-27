/**
 * The places whose Wikipedia article may say whose home they were (ADR-0293
 * decision 4), read from the local Wikidata subset and English Wikipedia's
 * categories (ADR-0119, ADR-0101). Four ways in, and any of them is enough:
 *
 * - English Wikipedia files the article under biographical, literary or
 *   historic house museums, or under somebody's birthplaces or homes;
 * - the item is of a house museum's class, or is a museum described in words for
 *   a home, and three or more Wikipedias write about it;
 * - the item is a museum, or a building with a word for a home in its names, and
 *   its names or titles hold a listed person's surname;
 * - a listed person's own statement names the building (`statements.ts`).
 *
 * A surname `COMMON_SURNAME` items or more hold tells nothing and is left out:
 * "George" is on every other parish house.
 */

import type { PoolClient } from 'pg';
import { pool } from '../../../db/index.js';
import type { ListedPerson } from '../../famousPeople/people.js';
import { NOT_WIKIPEDIA, onEarthSql } from '../subset/kit.js';
import { plain, wordsOf } from './words.js';

/** As many Wikipedias as a house needs of its own where nobody listed lived in it. */
export const KNOWN_HOUSE_WIKIS = 3;

/** A surname on this many of the buildings read says nothing of any one of them. */
const COMMON_SURNAME = 120;

const MUSEUM = 'Q33506';
/** House museum, biographical museum, memorial museum, writer's home, birth house. */
const HOME_CLASSES = ['Q2087181', 'Q10624527', 'Q105725005', 'Q24906026', 'Q19979289'];
/** Museum, house, estate, villa, palace, manor house, hotel, apartment, house museum, biographical museum. */
const LIVED_IN_CLASSES = [
  MUSEUM, 'Q3947', 'Q12292478', 'Q3950', 'Q16560', 'Q879050', 'Q27686', 'Q188507', 'Q2087181', 'Q10624527',
];

/** English Wikipedia's categories of homes, by their titles as the dump writes them. */
const HOME_CATEGORIES = 'biographical.museums|museums.(devoted|dedicated).to.one|literary.museums|historic.house.museums|birthplaces.of|(homes|houses|residences).of.*(people|writers|composers|artists|presidents|individual)|presidential.homes';

/** Words that say a museum is somebody's home, in its labels and descriptions. */
const HOME_MUSEUM = [
  /house museum|former (home|residence)|birthplace|birth house|home of|residence/iu,
  /memorial museum|dedicated to|museum-estate|house-museum|geburtshaus|wohnhaus/iu,
  /maison (de|d.|natale)|casa[ -]?(museo|natal|de )|дом-музей|музей-усадьба|мемориальн/iu,
];

/** Words for a home in an item's names, descriptions and article titles. */
const HOME_WORD = [
  /house museum|residence|birthplace|birth house|home of|former home|memorial museum/iu,
  /writer|poet|composer|painter|artist|estate|biograph|geburtshaus|wohnhaus/iu,
  /maison (natale|de)|casa|дом|усадьб|мемориал|故居|記念館|纪念馆|旧居/iu,
];

const says = (words: readonly RegExp[], text: string): boolean => words.some(word => word.test(text));

/** A building of the subset as the rule reads it. */
export interface PoolBuilding {
  item: string;
  museum: boolean;
  /** Of a house museum's class. */
  home: boolean;
  /** Of a class people live or lived in, a museum's included. */
  livedIn: boolean;
  /** The Wikipedias that write about it. */
  wikis: number;
  /** The titles of its articles. */
  titles: string;
  /** Its labels and descriptions. */
  words: string;
}

/** The surnames of listed people: the last word of a name that is longer than three letters. */
export function surnamesOf(people: Iterable<Pick<ListedPerson, 'name'>>): Set<string> {
  const surnames = new Set<string>();
  for (const { name } of people) {
    const last = wordsOf(name).filter(word => [...word].length > 3).at(-1);
    if (last) surnames.add(last);
  }
  return surnames;
}

/** The listed surnames a building's names and titles hold. */
const surnamesOn = ({ words, titles }: PoolBuilding, surnames: ReadonlySet<string>): string[] =>
  [...new Set(wordsOf(`${words} ${titles}`))].filter(word => surnames.has(word));

/** The buildings that may be a home by their class or their words, or by whose name they hold. */
export function mayBeHomes(buildings: readonly PoolBuilding[], surnames: ReadonlySet<string>): Set<string> {
  const lived = buildings.filter(({ livedIn }) => livedIn);
  const heldBy = new Map<string, number>();
  for (const building of lived) {
    for (const surname of surnamesOn(building, surnames)) heldBy.set(surname, (heldBy.get(surname) ?? 0) + 1);
  }
  const telling = new Set([...heldBy].filter(([, held]) => held < COMMON_SURNAME).map(([surname]) => surname));
  const known = buildings.filter(({ wikis, home, museum, words }) =>
    wikis >= KNOWN_HOUSE_WIKIS && (home || (museum && says(HOME_MUSEUM, words))));
  const named = lived.filter(building => (building.museum || says(HOME_WORD, `${building.words} ${building.titles}`))
    && surnamesOn(building, telling).length > 0);
  return new Set([...known, ...named].map(({ item }) => item));
}

/**
 * Of the rows before it, those whose item has a point on earth. The LIMIT holds
 * the planner to a lookup an item: joined, the condition reads every claim of
 * the subset, since nothing tells how many points name no globe.
 */
export const placedSql = (item: string): string => `CROSS JOIN LATERAL (
     SELECT 1 FROM wikidata_claims p
      WHERE p.subject = ${item} AND p.property = 'P625' AND p.rank >= 0 AND ${onEarthSql('p')} LIMIT 1) placed`;

/**
 * Every building of the subset with an article and a point on earth, of a class somebody
 * could have lived in. The OFFSET keeps the claims a lookup a class: joined, the
 * planner reads what every item of the subset is.
 */
const BUILDINGS = `
  WITH kinds AS MATERIALIZED (
    SELECT class, bool_or(ancestor = $1) AS museum, bool_or(ancestor = ANY($2::text[])) AS home, bool_or(ancestor = ANY($3::text[])) AS lived_in
      FROM wikidata_class_closure WHERE ancestor = ANY($2::text[] || $3::text[]) GROUP BY class
  ), items AS MATERIALIZED (
    SELECT c.subject, bool_or(k.museum) AS museum, bool_or(k.home) AS home, bool_or(k.lived_in) AS lived_in
      FROM kinds k CROSS JOIN LATERAL (
        SELECT c.subject FROM wikidata_claims c WHERE c.property = 'P31' AND c.value_item = k.class AND c.rank >= 0 OFFSET 0) c
     GROUP BY c.subject
  ), read AS MATERIALIZED (
    SELECT s.id, count(*)::int AS wikis, string_agg(s.title, ' | ') AS titles
      FROM wikidata_sitelinks s JOIN items i ON i.subject = s.id
     WHERE s.site LIKE '%wiki' AND s.site <> ALL($4::text[]) GROUP BY s.id
  ), said AS MATERIALIZED (
    SELECT l.id, string_agg(concat_ws(' ', l.label, l.description), ' | ') AS words
      FROM wikidata_labels l JOIN read r ON r.id = l.id
     WHERE l.language = ANY($5::text[]) GROUP BY l.id
  )
  SELECT i.subject AS item, i.museum, i.home, i.lived_in AS "livedIn", r.wikis, r.titles, coalesce(said.words, '') AS words
    FROM items i JOIN read r ON r.id = i.subject LEFT JOIN said ON said.id = i.subject
   ${placedSql('i.subject')}`;

/** The items of the English articles filed under a category of homes, itself and not a category under it. */
const CATEGORISED = `
  SELECT DISTINCT i.item
    FROM enwiki_categories c
    JOIN enwiki_category_links l ON l.category = c.id AND NOT l.subcat
    JOIN enwiki_page_items i ON i.page = l.page
   ${placedSql('i.item')}
   WHERE c.title ~* $1 AND i.item IS NOT NULL`;

/** The languages whose labels and descriptions are read for a word that says home. */
const WORD_LANGUAGES = ['en', 'mul', 'de', 'fr', 'es', 'it', 'ru'];

/** A read of the whole subset, which takes a minute or two, once a run. */
async function readWhole<T>(read: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN READ ONLY');
    await client.query("SET LOCAL statement_timeout = '15min'");
    // Compiling the plan costs more than it saves on estimates this far off.
    await client.query('SET LOCAL jit = off');
    return await read(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

/** The places whose article may say whose home they were, without those a person's statement names. */
export async function homePool(people: Iterable<Pick<ListedPerson, 'name'>>): Promise<Set<string>> {
  const surnames = surnamesOf(people);
  return readWhole(async (client) => {
    const buildings = await client.query<PoolBuilding>(BUILDINGS, [MUSEUM, HOME_CLASSES, LIVED_IN_CLASSES, NOT_WIKIPEDIA, WORD_LANGUAGES]);
    const filed = await client.query<{ item: string }>(CATEGORISED, [HOME_CATEGORIES]);
    const homes = mayBeHomes(buildings.rows, surnames);
    for (const { item } of filed.rows) homes.add(item);
    return homes;
  });
}

/**
 * Whether the place is named after someone (ADR-0293 decision 3): a word of
 * their name, longer than two letters, stands in one of its articles' titles.
 */
export function namedAfter(name: string, titles: readonly string[]): boolean {
  const title = plain(titles.join(' '));
  return plain(name).split(/\s+/).some(word => [...word].length > 2 && title.includes(word));
}
