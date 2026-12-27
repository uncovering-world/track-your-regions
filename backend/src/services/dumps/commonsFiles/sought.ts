/**
 * What the copy of Wikimedia Commons is looked through for (ADR-0332 decision 3),
 * read from the catalogue and the other local copies as a build begins: the
 * places some kind admits, a curator's word on them given or still waited for,
 * and the markers of famous people the map gives no words of. A part of a World
 * Heritage site that is in no kind of its own is not looked for.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import { MEMBERSHIPS, placeAdmittedSql } from '../../../db/membership.js';
import { hasPinSql } from '../../../db/readerPredicates.js';
import type { PlaceIdentifiersRow, WikidataSitelinksRow } from '../../../db/schema.generated.js';
import { readFamousPeople } from '../../famousPeople/people.js';
import { readLifeMarkers } from '../../sync/lifeMarkers/candidates.js';
import { COMMONS_WIKI } from '../catalog.js';
import type { Sought, SoughtPoint } from './keeping.js';

const CATEGORY = 'Category:';

/** Every Wikidata item of the places held. */
async function itemsOfPlaces(): Promise<string[]> {
  const { rows } = await pool.query<Pick<PlaceIdentifiersRow, 'value'>>(
    `SELECT DISTINCT pi.value FROM place_identifiers pi JOIN experiences e ON e.id = pi.experience_id
      WHERE pi.scheme = 'wikidata' AND ${placeAdmittedSql('e')}`,
  );
  return rows.map(({ value }) => value);
}

/** The Commons categories Wikidata gives those items; an item whose page there is a gallery has none. */
async function categoriesOf(items: readonly string[]): Promise<string[]> {
  const { rows } = await pool.query<Pick<WikidataSitelinksRow, 'title'>>(
    'SELECT DISTINCT title FROM wikidata_sitelinks WHERE site = $1 AND id = ANY($2::text[]) AND starts_with(title, $3)', [COMMONS_WIKI, items, CATEGORY],
  );
  return rows.map(({ title }) => title.slice(CATEGORY.length).replaceAll('_', ' '));
}

/**
 * The pins of the places held that have no picture, and of those whose picture is this copy's
 * (`record_rule_reads.photo`): left out, such a place would lose it at the run after the build.
 */
async function placesWithoutPicture(): Promise<SoughtPoint[]> {
  const { rows } = await pool.query<SoughtPoint>(
    `SELECT 'place/' || e.id AS ref, ST_X(e.pin) AS lon, ST_Y(e.pin) AS lat FROM experiences e
      WHERE (e.image_url IS NULL OR EXISTS (
              SELECT 1 FROM ${MEMBERSHIPS} m JOIN record_rule_reads r ON r.record_id = m.id
               WHERE m.experience_id = e.id AND r.photo IS NOT NULL))
        AND ${hasPinSql('e')} AND ${placeAdmittedSql('e')}`,
  );
  return rows;
}

/**
 * Everything looked for. A build reads for hours, so one of the inputs missing
 * stops it before it starts: a copy cut without the Wikidata copy would hold no
 * place's category, and read as if Commons had none.
 */
export async function whatIsSought(): Promise<Sought> {
  const items = await itemsOfPlaces();
  const categories = await categoriesOf(items);
  if (categories.length === 0) throw new Error('The Wikidata copy names no Commons category of any place: build it first, then this copy');
  const markers = await readLifeMarkers(readFamousPeople());
  if (markers.length === 0) throw new Error('The OpenStreetMap layer holds no marker of a famous person: build it first, then this copy');
  const silent = markers.filter(({ inscription }) => inscription === null).map(({ ref, lon, lat }) => ({ ref, lon, lat }));
  return { items, categories, points: [...await placesWithoutPicture(), ...silent] };
}
