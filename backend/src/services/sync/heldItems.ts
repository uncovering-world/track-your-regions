/**
 * The items the parts of World Heritage sites hold by their own number, and
 * stand apart from (#1944, ADR-0301): what Jev is asked about, and the
 * candidate row an answer is written on.
 *
 * A run gives a part the one item that states its number (ADR-0088), unless
 * the site's own list says the item is another of its lines (ADR-0298). The
 * list says nothing where the item is a place outside it: Trelleborg in
 * Denmark, 1660-004, held the ring fort of Trelleborg in Sweden, 119 km away.
 * So an item that stands some way from its part, or states no point, is read
 * with everything the question compares (`heldItemQuestion.ts`), from the
 * catalogue and the local Wikidata subset; one at the part is not asked about.
 *
 * Never an item somebody decided on: a claimed one, one answered or taken back
 * for that part, and one a curator said is the part (`curatorSaidItSql`).
 */

import { distanceMeters } from '@tyr/shared/moves';
import { pool } from '../../db/index.js';
import { claimedSql } from '../../db/claims.js';
import { curatorSaidItSql, itemRefusedSql } from '../../db/componentItemRefusal.js';
import { MEMBERSHIPS, componentRecordSql, partRecordSql } from '../../db/membership.js';
import { placeCountryNamesSql } from '../../db/placeRegionNames.js';
import { componentRecordAskedSql } from '../../db/readerPredicates.js';
import { carrierKey, carriersByReference } from './componentItemFinder.js';
import type { ItemEvidence } from './componentItemEvidence.js';
import { nameMatch, nameWords } from './nameMatch.js';
import { componentNumbers } from './subset/componentItems.js';
import { heldItemFactsOf } from './subset/heldItemFacts.js';
import { evidenceOf } from './subset/itemEvidence.js';

/** An item a part holds by its number, with what the question about it is told. */
export interface HeldItem {
  recordId: number;
  siteId: number;
  ref: string;
  /** The part as the list names it. */
  name: string | null;
  item: string;
  label: string | null;
  names: readonly string[];
  /** Where the item stands, the nearest to the part of the points it states; null where it states none. */
  at: { lat: number; lon: number } | null;
  /** Metres from the part to there. */
  metres: number | null;
  evidence: ItemEvidence;
  /** The countries of the part's place, and the ones the item states. */
  countries: readonly string[];
  itemCountries: readonly string[];
  /** The two lines before the part in the list and the two after it. */
  neighbours: readonly string[];
  /** The three other components nearest to where the item stands. */
  nearest: ReadonlyArray<{ name: string; metres: number }>;
  site: { name: string; countries: readonly string[]; description: string | null; components: number };
}

/** How many lines of the list are told on each side of the part. */
const LINES_EACH_SIDE = 2;
/** How many of the components nearest to the item are told. */
const NEAREST = 3;

interface Line {
  id: number;
  site: number;
  part: number;
  ref: string;
  name: string | null;
  lat: number | null;
  lon: number | null;
  item: string | null;
  held: boolean;
}

/** Every line of the sites asked about, in the list's order, and whether its record holds an item nobody has decided on. */
async function readLines(siteId?: number): Promise<Line[]> {
  const { rows } = await pool.query<Line>(
    `SELECT rec.id, rec.whole_id AS site, rec.experience_id AS part, rec.external_id AS ref, rec.reported_name AS name,
            ST_Y(rec.reported_location) AS lat, ST_X(rec.reported_location) AS lon, rec.wikidata_items[1] AS item,
            ($1::int IS NULL OR $1 IN (rec.whole_id, rec.experience_id))
              AND ${partRecordSql('rec')} AND ${componentRecordAskedSql('rec', 'pl')}
              AND cardinality(rec.wikidata_items) = 1 AND NOT ${claimedSql('rec', 'wikidata_items')}
              AND NOT EXISTS (SELECT 1 FROM experience_component_item_proposals p
                               WHERE p.record_id = rec.id AND p.wikidata_item = rec.wikidata_items[1]
                                 AND (p.answer IS NOT NULL OR p.taken_back_at IS NOT NULL))
              AND NOT ${itemRefusedSql('rec.experience_id', 'rec.wikidata_items[1]')}
              AND NOT ${curatorSaidItSql('rec', 'rec.wikidata_items[1]')} AS held
       FROM ${MEMBERSHIPS} rec JOIN experiences pl ON pl.id = rec.experience_id
      WHERE ${componentRecordSql('rec')} AND rec.missing_since IS NULL
        AND ($1::int IS NULL OR rec.whole_id = $1 OR rec.whole_id IN (
              SELECT own.whole_id FROM ${MEMBERSHIPS} own WHERE own.experience_id = $1 AND ${partRecordSql('own')}))
      ORDER BY rec.whole_id, rec.listing_ordinal NULLS LAST, rec.id`,
    [siteId ?? null],
  );
  // By reference, read as numbers, as the list is read; two lines under one reference keep the list's order.
  return rows.sort((a, b) => a.site - b.site || a.ref.localeCompare(b.ref, 'en', { numeric: true }));
}

/** A held item with where it stands from its part, before anything is read of it. */
interface Apart {
  line: Line;
  item: string;
  at: HeldItem['at'];
  metres: number | null;
}

/** The point of `coords` nearest the line; none where the item states none or the list gives the line none. */
function nearestPoint(line: Line, coords: ReadonlyArray<readonly [lat: number, lon: number]>): Pick<Apart, 'at' | 'metres'> {
  const { lat, lon } = line;
  if (lat === null || lon === null || coords.length === 0) return { at: null, metres: null };
  const [best] = coords
    .map(([itemLat, itemLon]) => ({ at: { lat: itemLat, lon: itemLon }, metres: distanceMeters(lon, lat, itemLon, itemLat) }))
    .sort((a, b) => a.metres - b.metres);
  return best;
}

function aroundIt({ line, at }: Apart, lines: readonly Line[]): Pick<HeldItem, 'neighbours' | 'nearest'> {
  const i = lines.indexOf(line);
  const beside = [...lines.slice(Math.max(0, i - LINES_EACH_SIDE), i), ...lines.slice(i + 1, i + 1 + LINES_EACH_SIDE)];
  const nearest = at === null ? [] : lines.flatMap(({ id, name, lat, lon }) =>
    (id !== line.id && name !== null && lat !== null && lon !== null ? [{ name, metres: distanceMeters(lon, lat, at.lon, at.lat) }] : []));
  return {
    neighbours: beside.flatMap(one => one.name ?? []),
    nearest: nearest.sort((a, b) => a.metres - b.metres).slice(0, NEAREST),
  };
}

function grouped<T>(values: readonly T[], keyOf: (value: T) => number): Map<number, T[]> {
  const groups = new Map<number, T[]>();
  for (const value of values) {
    const group = groups.get(keyOf(value));
    if (group) group.push(value);
    else groups.set(keyOf(value), [value]);
  }
  return groups;
}

async function placesNamed(ids: readonly number[]): Promise<Map<number, Omit<HeldItem['site'], 'components'>>> {
  const { rows } = await pool.query<{ id: number; name: string; description: string | null; countries: string[] | null }>(
    `SELECT e.id, e.name, e.description, ${placeCountryNamesSql('e.id')} AS countries FROM experiences e WHERE e.id = ANY($1::int[])`,
    [ids],
  );
  return new Map(rows.map(({ id, name, description, countries }) => [id, { name, description, countries: countries ?? [] }]));
}

/**
 * The items held by number that stand `apartM` metres or more from their part
 * or state no point, of every site or of the place `siteId`: the parts of that
 * site, or the part itself. Site by site, the sites with the fewest first, so
 * that a pass that stops at its cap has read whole sites.
 */
export async function readHeldItems(
  { apartM, siteId, isCancelled }: { apartM: number; siteId?: number; isCancelled?: () => boolean },
): Promise<HeldItem[]> {
  const lines = await readLines(siteId);
  if (!lines.some(line => line.held)) return [];
  const numbers = await componentNumbers({ isCancelled });
  const stating = carriersByReference(numbers);
  const coordsOf = new Map(numbers.map(one => [one.item, one.coords]));
  const apart = lines.flatMap((line): Apart[] => {
    if (!line.held || line.item === null || !stating.get(carrierKey(line.ref))?.includes(line.item)) return [];
    const stands = nearestPoint(line, coordsOf.get(line.item) ?? []);
    return stands.metres !== null && stands.metres < apartM ? [] : [{ line, item: line.item, ...stands }];
  });
  if (apart.length === 0 || isCancelled?.()) return [];
  const items = [...new Set(apart.map(one => one.item))];
  const facts = await heldItemFactsOf(items);
  const [evidence, places] = await Promise.all([
    evidenceOf(items, new Map(items.map(item => [item, facts.get(item)?.label ?? item]))),
    placesNamed([...new Set(apart.flatMap(({ line }) => [line.site, line.part]))]),
  ]);
  const bySite = grouped(lines, line => line.site);
  return [...grouped(apart, ({ line }) => line.site).values()]
    .sort((a, b) => a.length - b.length)
    .flat()
    .map((one): HeldItem => {
      const { line, item, at, metres } = one;
      const ofItem = facts.get(item)!;
      const ofSite = bySite.get(line.site)!;
      const { name, description, countries } = places.get(line.site)!;
      return {
        recordId: line.id, siteId: line.site, ref: line.ref, name: line.name, item, label: ofItem.label, names: ofItem.names, at, metres,
        evidence: evidence.get(item)!, countries: places.get(line.part)!.countries, itemCountries: ofItem.countries,
        ...aroundIt(one, ofSite), site: { name, description, countries, components: ofSite.length },
      };
    });
}

/**
 * Keep the items `held` as candidates of their parts, by the number they were
 * held by (`own_number`): the row the catalogue's refusal is written on, which
 * is what keeps the item off the part. One already answered or taken back is
 * left as it is.
 */
export async function proposeHeldItems(held: readonly HeldItem[]): Promise<void> {
  if (held.length === 0) return;
  await pool.query(
    `INSERT INTO experience_component_item_proposals AS p
            (record_id, wikidata_item, item_label, distance_m, name_similarity, basis, item_location, evidence)
     SELECT m."recordId", m.item, m.label, m."distanceM", m.similarity, 'own_number',
            CASE WHEN m.lon IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint(m.lon, m.lat), 4326) END, m.evidence
       FROM jsonb_to_recordset($1::jsonb)
            AS m("recordId" int, item text, label text, "distanceM" int, similarity real, lat float8, lon float8, evidence jsonb)
     ON CONFLICT (record_id, wikidata_item) DO UPDATE
        SET item_label = EXCLUDED.item_label, distance_m = EXCLUDED.distance_m, name_similarity = EXCLUDED.name_similarity,
            exact = false, basis = EXCLUDED.basis, item_location = EXCLUDED.item_location, evidence = EXCLUDED.evidence,
            proposed_at = NOW()
      WHERE p.answer IS NULL AND p.taken_back_at IS NULL`,
    [JSON.stringify(held.map(one => ({
      recordId: one.recordId, item: one.item, label: one.label ?? one.names[0] ?? one.item,
      distanceM: one.metres === null ? -1 : Math.round(one.metres),
      similarity: nameMatch(one.label, nameWords(one.name)).shared, lat: one.at?.lat ?? null, lon: one.at?.lon ?? null,
      evidence: { ...one.evidence, carriesReference: true, carriersFor: one.ref },
    })))],
  );
}
