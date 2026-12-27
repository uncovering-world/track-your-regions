/**
 * The kept biographies and what they lead to (ADR-0336 decisions 2 to 5): the
 * articles, the buildings and sites their links are of, and how each is
 * described to Jev, out of the copy a dump build keeps
 * (`dumps/personArticles/`) and the local Wikidata copy. Nothing here asks an
 * outside service.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import type { PersonArticlesRow, WikidataSitelinksRow } from '../../../db/schema.generated.js';
import { PERSON_EDITIONS } from '../../dumps/personArticles/editions.js';
import { subsetArticleItems } from '../subset/articleItems.js';
import { chunk } from '../wikidataQueries.js';
import { placedSql } from './candidates.js';

/** An article about a person, as the copy holds it. */
export type Biography = Pick<PersonArticlesRow, 'person' | 'wiki' | 'wikitext'>;

/** Their articles, the longer one of each person first. */
export async function biographiesOf(people: readonly string[]): Promise<Biography[]> {
  const { rows } = await pool.query<Biography>(
    'SELECT person, wiki, wikitext FROM person_articles WHERE person = ANY($1::text[]) ORDER BY person, letters DESC, wiki', [people],
  );
  return rows;
}

const TITLES_AN_ASK = 20_000;

/** The item each title of an edition leads to, a redirect followed, of those the Wikidata copy holds. */
export async function itemsOfTitles(wiki: string, titles: Iterable<string>): Promise<Map<string, string>> {
  const language = wiki.replace(/wiki$/, '');
  const items = new Map<string, string>();
  for (const batch of chunk([...titles], TITLES_AN_ASK)) {
    for (const [tag, item] of await subsetArticleItems(batch.map(title => `${language}:${title}`))) items.set(tag.slice(language.length + 1), item);
  }
  return items;
}

/** What a place of a life is one of: built structure, building, museum, house. */
const PLACES = ['Q811979', 'Q41176', 'Q33506', 'Q3947'];
/** And none of these, which a biography links as often: road, street, square, monument, memorial, cemetery, tomb. */
const NO_PLACES = ['Q34442', 'Q79007', 'Q174782', 'Q4989906', 'Q5003624', 'Q39614', 'Q381885'];
/** Nor a country or a settlement, which Wikidata's classes put among built structures: country, sovereign state, city or town, city, village, town, urban-type settlement, island. */
const WHOLE_TOWNS = ['Q6256', 'Q3624078', 'Q7930989', 'Q515', 'Q532', 'Q3957', 'Q15078955', 'Q23442'];

const ITEMS_AN_ASK = 5000;

/** Those of the items that are a building or a site with a point on earth. One class of no place is enough to leave an item out. */
export async function sitesAmong(items: Iterable<string>): Promise<Set<string>> {
  const sites = new Set<string>();
  for (const batch of chunk([...new Set(items)], ITEMS_AN_ASK)) {
    const { rows } = await pool.query<{ item: string }>(
      `WITH read AS MATERIALIZED (
         SELECT c.subject AS item
           FROM wikidata_claims c JOIN wikidata_class_closure k ON k.class = c.value_item
          WHERE c.subject = ANY($1::text[]) AND c.property = 'P31' AND c.rank >= 0 AND k.ancestor = ANY($2::text[] || $3::text[])
          GROUP BY c.subject
         HAVING bool_or(k.ancestor = ANY($2::text[])) AND NOT bool_or(k.ancestor = ANY($3::text[]))
       )
       SELECT read.item FROM read ${placedSql('read.item')}`,
      [batch, PLACES, [...NO_PLACES, ...WHOLE_TOWNS]],
    );
    for (const { item } of rows) sites.add(item);
  }
  return sites;
}

/** What each edition a biography is read in calls the places, by edition: what its common words are counted in. */
export async function titlesOfSites(items: readonly string[]): Promise<Map<string, string[]>> {
  const { rows } = await pool.query<Pick<WikidataSitelinksRow, 'site' | 'title'>>(
    'SELECT site, title FROM wikidata_sitelinks WHERE id = ANY($1::text[]) AND site = ANY($2::text[])', [items, PERSON_EDITIONS],
  );
  const titles = new Map<string, string[]>(PERSON_EDITIONS.map(wiki => [wiki, []]));
  for (const { site, title } of rows) titles.get(site)!.push(title);
  return titles;
}

/** What the place's statements of a property name, each once, on one line. One with no English label is left out, save where `otherwise` stands for it. */
const namedSql = (property: string, between: string, otherwise = 'NULL'): string => `(
  SELECT string_agg(DISTINCT COALESCE(n.label, ${otherwise}), '${between}')
    FROM wikidata_claims c LEFT JOIN wikidata_labels n ON n.id = c.value_item AND n.language = 'en'
   WHERE c.subject = asked.item AND c.property = '${property}' AND c.rank >= 0)`;

/** A place as Wikidata describes it. */
interface Described { item: string; name: string | null; kind: string | null; town: string | null; country: string | null }

/** How each place is described to Jev: "Conciergerie (court; prison; in 1st arrondissement of Paris, France)"; `titleOf` names one with no English label. */
export async function describedSites(items: readonly string[], titleOf: (item: string) => string): Promise<Map<string, string>> {
  const { rows } = await pool.query<Described>(
    `SELECT asked.item, (SELECT label FROM wikidata_labels n WHERE n.id = asked.item AND n.language = 'en') AS name,
            ${namedSql('P31', '; ', 'c.value_item')} AS kind, ${namedSql('P131', ', ')} AS town, ${namedSql('P17', ', ')} AS country
       FROM unnest($1::text[]) AS asked(item)`,
    [items],
  );
  return new Map(rows.map(({ item, name, kind, town, country }) =>
    [item, `${name ?? titleOf(item)} (${kind}; in ${[town, country].filter(Boolean).join(', ') || 'an unknown place'})`]));
}

/** Open ground, in which a building is the place to stand before: park, garden. */
const GROUNDS = ['Q22698', 'Q1107656'];

/**
 * Of places told of one person, what each gives way to: a part to its whole, as
 * the Sistine Chapel's ceiling to the chapel, and a park or a garden to the
 * building in it, as the Gardens of Vatican City to the monastery where Benedict XVI lived and died.
 */
export async function givingWayAmong(items: readonly string[]): Promise<Map<string, string[]>> {
  const { rows } = await pool.query<{ part: string; whole: string; ground: boolean }>(
    `SELECT DISTINCT p.subject AS part, p.value_item AS whole,
            EXISTS (SELECT 1 FROM wikidata_claims c JOIN wikidata_class_closure k ON k.class = c.value_item
                     WHERE c.subject = p.value_item AND c.property = 'P31' AND c.rank >= 0 AND k.ancestor = ANY($2::text[])) AS ground
       FROM wikidata_claims p
      WHERE p.subject = ANY($1::text[]) AND p.property IN ('P361', 'P276') AND p.rank >= 0
        AND p.value_item = ANY($1::text[]) AND p.value_item <> p.subject`,
    [items, GROUNDS],
  );
  const givingWay = new Map<string, string[]>();
  for (const { part, whole, ground } of rows) {
    const [gone, stays] = ground ? [whole, part] : [part, whole];
    givingWay.set(gone, [...(givingWay.get(gone) ?? []), stays]);
  }
  return givingWay;
}
