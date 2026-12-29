/**
 * The street address OpenStreetMap gives a place (#1193, ADR-0312), off the
 * object of the layer that names the place's Wikidata item: the church drawn in
 * Washington is tagged 1525 H Street Northwest. It is shown where Wikidata
 * gives none, under the map's credit.
 *
 * The objects at a place have to say one thing: a church with two entrances at
 * two numbers has no address by the map. So does one drawn more than
 * `AT_THE_PLACE_M` away, since an object may name the wrong item: a church in
 * Santiago, Chile, is tagged with the item of one 2,560 km off.
 */

import { pool } from '../../db/index.js';
import { countriesOfPoints } from '../../db/countriesOfPoints.js';
import { layerState } from '../dumps/osm/layerTables.js';
import { addressLine } from './lifeMarkers/addressLine.js';
import type { Said } from './recordAddresses.js';
import type { PlacedItem } from './subset/addresses.js';
import { chunk } from './wikidataQueries.js';

const ITEMS_AN_ASK = 500;
/** How far from the point of the place its object may be drawn, in metres. */
const AT_THE_PLACE_M = 150;

/** What an object of the layer says of its address. */
export interface TaggedAddress {
  item: string;
  /** The object, as `way/76628542`. */
  ref: string;
  street: string;
  streetEn: string | null;
  number: string | null;
}

const spelt = (words: string): string => words.normalize('NFKC').toLowerCase().replaceAll(/\s+/g, ' ').trim();

/**
 * The address the objects at one place agree on: all name one street, and those
 * with a number one number. With no number it is an answer where `streetAlone`.
 */
export function agreedAddress(objects: readonly TaggedAddress[], streetAlone: boolean): TaggedAddress | null {
  const numbered = objects.filter(({ number }) => number !== null);
  const streets = new Set(objects.map(({ street }) => spelt(street)));
  const numbers = new Set(numbered.map(({ number }) => spelt(number ?? '')));
  if (streets.size !== 1 || numbers.size > 1) return null;
  return numbered[0] ?? (streetAlone ? objects[0] : null);
}

/** The objects at each place that name a street, by item, always in one order. */
async function taggedAt(placed: readonly PlacedItem[]): Promise<Map<string, TaggedAddress[]>> {
  // A number with no street is no address, and a village or a quarter in its place (`addr:place`) is no street.
  // "s/n" and "бб" say that the house has no number.
  const { rows } = await pool.query<TaggedAddress>(
    `SELECT at.item, CASE o.osm_type WHEN 'N' THEN 'node/' WHEN 'W' THEN 'way/' ELSE 'relation/' END || o.osm_id AS ref,
            btrim(o.tags->>'addr:street') AS street, o.tags->>'addr:street:en' AS "streetEn", CASE WHEN o.tags->>'addr:housenumber' ~ '[0-9]' THEN o.tags->>'addr:housenumber' END AS number
       FROM osm_objects o JOIN unnest($1::text[], $2::float8[], $3::float8[]) AS at(item, lon, lat) ON at.item = o.wikidata
      WHERE o.wikidata = ANY($1::text[]) AND btrim(o.tags->>'addr:street') <> ''
        AND ST_DWithin(o.geom::geography, ST_SetSRID(ST_MakePoint(at.lon, at.lat), 4326)::geography, $4)
      ORDER BY at.item, o.osm_type, o.osm_id`,
    [placed.map(({ item }) => item), placed.map(({ lon }) => lon), placed.map(({ lat }) => lat), AT_THE_PLACE_M],
  );
  const at = new Map<string, TaggedAddress[]>();
  for (const row of rows) at.set(row.item, [...at.get(row.item) ?? [], row]);
  return at;
}

/**
 * What the map says of the address of each of `placed`, null where it gives
 * none; nothing of any where no layer is held. Of those in `streetAlone` a
 * street with no number is an answer too.
 */
export async function fromTheMap(placed: readonly PlacedItem[], streetAlone: ReadonlySet<string>): Promise<Said> {
  const layer = await layerState();
  if (!layer) return new Map();
  const readAt = layer.currentTo.toISOString().slice(0, 10);
  const countries = await countriesOfPoints(placed);
  const country = new Map(placed.map(({ item }, n) => [item, countries[n]]));
  const said = new Map<string, NonNullable<ReturnType<Said['get']>> | null>(placed.map(({ item }) => [item, null]));
  for (const batch of chunk([...placed], ITEMS_AN_ASK)) {
    for (const [item, objects] of await taggedAt(batch)) {
      const agreed = agreedAddress(objects, streetAlone.has(item));
      const line = agreed && addressLine({
        street: agreed.street, streetEn: agreed.streetEn, houseNumber: agreed.number, houseName: null, houseNameEn: null, readFrom: agreed.ref,
      }, country.get(item) ?? null);
      if (line) said.set(item, { ...line, readFrom: agreed!.ref, readAt });
    }
  }
  return said;
}
