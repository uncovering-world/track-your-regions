/**
 * The small copies of Wikidata, of the articles about houses and of the map's
 * plaques that whole runs of Famous people's houses read in `lifeHomes.db.test.ts`:
 *
 * - KLUSHINO: the museum in Gagarin's village, which no other kind holds;
 * - CASA_AZUL: Kahlo's house, held by Monuments & memorials first, with a plaque
 *   to her 45 m away;
 * - FINCA: Hemingway's house, with a plaque of his at its gate that a run of the
 *   markers found first and a traveller visited;
 * - STATION: a museum of three Wikipedias that says of nobody that they lived there.
 */

import { pool } from '../db/index.js';
import { HOUSE_EDITIONS } from '../services/dumps/houseArticles/editions.js';

export const KLUSHINO = 'Q57540438';
export const CASA_AZUL = 'Q2663377';
export const FINCA = 'Q5449801';
export const STATION = 'Q990033491';
const HOUSE_MUSEUM = 'Q2087181';
const MUSEUM = 'Q33506';
export const BUILDING = 'Q41176';
export const GAGARIN = 'Q7327';
export const KAHLO = 'Q5588';
export const HEMINGWAY = 'Q23434';
export const KAHLO_PLAQUE = 990033490001;
export const HEMINGWAY_PLAQUE = 990033490002;
export const SUTTNER_PLAQUE = 990033490003;
export const DUMP_DAY = '2026-12-14';

export interface House { item: string; label: string; words: string; lat: number; lon: number; titles: Record<string, string>; opening: string }
export const HOUSES: House[] = [
  { item: KLUSHINO, label: 'Yuri Gagarin House Museum', words: 'museum in Klushino, Russia', lat: 55.6711, lon: 34.7394, titles: { enwiki: 'Gagarin House (Klushino)', ruwiki: 'Дом Гагарина' }, opening: 'The house where Yuri Gagarin was born and lived until 1945.' },
  { item: CASA_AZUL, label: 'Frida Kahlo Museum', words: 'house museum in Mexico City', lat: 19.3551, lon: -99.1625, titles: { enwiki: 'Frida Kahlo Museum', eswiki: 'Museo Frida Kahlo', dewiki: 'Museo Frida Kahlo' }, opening: 'The Blue House, where Frida Kahlo was born, lived and died in 1954.' },
  { item: FINCA, label: 'Finca Vigía', words: 'house museum in Cuba', lat: 23.0678, lon: -82.2964, titles: { enwiki: 'Finca Vigía', eswiki: 'Finca Vigía', frwiki: 'Finca Vigía' }, opening: 'The house where Ernest Hemingway lived from 1939.' },
  { item: STATION, label: 'Old Station Museum', words: 'house museum', lat: 50.1, lon: 14.4, titles: { enwiki: 'Old Station', dewiki: 'Alter Bahnhof', frwiki: 'Vieille gare' }, opening: 'A museum of a station. Yuri Gagarin opened it.' },
];
const PLAQUES: Array<[id: number, person: string, inscription: string, lon: number, lat: number]> = [
  [KAHLO_PLAQUE, KAHLO, 'Frida Kahlo lived here', -99.1621, 19.3552],
  [HEMINGWAY_PLAQUE, HEMINGWAY, 'Ernest Hemingway lived here', -82.2961, 23.0681],
  // Near no house of hers, so a run of the markers always admits one.
  [SUTTNER_PLAQUE, 'Q18456', 'Bertha von Suttner lived here', 15.76, 48.63],
];

const SUBSET = 'wikidata_entities, wikidata_claims, wikidata_labels, wikidata_sitelinks, wikidata_class_closure, wikidata_subset_builds';

/** Takes away the subset and the map's layer. */
export async function clearSubset(): Promise<void> {
  await pool.query(`TRUNCATE ${SUBSET}, osm_layer_builds, osm_objects, life_marker_addresses`);
  await pool.query("DELETE FROM dump_builds WHERE dump IN ('wikidata-entities', 'osm-planet')");
}

/** A finished build of a dump, by its id. */
const buildOf = async (dump: string) => (await pool.query<{ id: number }>(
  "INSERT INTO dump_builds (dump, mode, status) VALUES ($1, 'local', 'success') RETURNING id", [dump],
)).rows[0].id;

/** Takes away the articles. */
export async function clearArticles(): Promise<void> {
  await pool.query('TRUNCATE house_articles, house_article_links, house_article_editions');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'wikipedia-articles'");
}

/** The copy of the houses' articles, whole, each read in the first of its editions; `links` gives the item of each title one links. */
export async function articlesOf(houses: readonly House[], links: Record<string, Record<string, string>> = {}): Promise<void> {
  await clearArticles();
  await pool.query(
    "INSERT INTO house_article_editions (wiki, dump_date, build_id, looked_for, found) SELECT unnest($1::text[]), $2, $3, '{}', 0",
    [HOUSE_EDITIONS, DUMP_DAY, await buildOf('wikipedia-articles')],
  );
  for (const { item, titles, opening } of houses) {
    const wiki = HOUSE_EDITIONS.find(edition => titles[edition])!;
    const linked = Object.entries(links[item] ?? {});
    await pool.query(
      `INSERT INTO house_articles (item, wiki, title, revision, opening, further, links)
       VALUES ($1, $2, $3, 1, $4, 'A museum of a station. Yuri Gagarin opened it in 1961.', $5::text[])`,
      [item, wiki, titles[wiki], opening, linked.map(([title]) => title)],
    );
    for (const [title, of] of linked) await pool.query('INSERT INTO house_article_links (wiki, title, item) VALUES ($1, $2, $3)', [wiki, title, of]);
  }
}

/** The houses with other openings, by item. */
export const opening = (by: (house: House) => string | undefined) => HOUSES.map(house => ({ ...house, opening: by(house) ?? house.opening }));

/** The copies of Wikidata, the articles and the map that hold `houses` and the plaques. */
export async function subsetOf(houses: readonly House[]): Promise<void> {
  await articlesOf(houses);
  await clearSubset();
  await pool.query("INSERT INTO wikidata_subset_builds (build_id, dump_date, counts) VALUES ($1, $2, '{}')", [await buildOf('wikidata-entities'), DUMP_DAY]);
  await pool.query("INSERT INTO wikidata_class_closure (class, ancestor) SELECT $1, unnest($2::text[])", [HOUSE_MUSEUM, [HOUSE_MUSEUM, MUSEUM, BUILDING]]);
  for (const { item, label, words, lat, lon, titles } of houses) {
    const point = { latitude: lat, longitude: lon, altitude: null, precision: 0.0001, globe: 'http://www.wikidata.org/entity/Q2' };
    const claims = { P31: [{ id: `${item}$1`, value: HOUSE_MUSEUM }], P625: [{ id: `${item}$2`, value: point }] };
    await pool.query('INSERT INTO wikidata_entities (id, sitelink_count, entity) VALUES ($1, $2, $3)',
      [item, Object.keys(titles).length, JSON.stringify({ id: item, labels: { en: label }, descriptions: { en: words }, claims, sitelinks: titles })]);
    await pool.query(
      `INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item, value)
       VALUES ($1, 'P31', $1 || '$1', 0, $2, NULL), ($1, 'P625', $1 || '$2', 0, NULL, $3)`, [item, HOUSE_MUSEUM, JSON.stringify(point)],
    );
    await pool.query("INSERT INTO wikidata_labels (id, language, label, description) VALUES ($1, 'en', $2, $3)", [item, label, words]);
    await pool.query('INSERT INTO wikidata_sitelinks (id, site, title) SELECT $1, * FROM unnest($2::text[], $3::text[])', [item, Object.keys(titles), Object.values(titles)]);
  }
  await pool.query(
    `INSERT INTO osm_layer_builds (build_id, planet_file, dump_date, replicated_at, objects, pinned) VALUES ($1, 'planet.osm.pbf', $2, '2026-12-14T00:00:00Z', $3, 0)`,
    [await buildOf('osm-planet'), DUMP_DAY, PLAQUES.length],
  );
  for (const plaque of PLAQUES) await mapPlaque(plaque);
}

/** Puts one more plaque on the map. */
export const mapPlaque = ([id, person, inscription, lon, lat]: (typeof PLAQUES)[number]) =>
  pool.query("INSERT INTO osm_objects (osm_type, osm_id, tags, geom) VALUES ('N', $1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))",
    [id, JSON.stringify({ historic: 'memorial', memorial: 'plaque', 'subject:wikidata': person, inscription }), lon, lat]);
