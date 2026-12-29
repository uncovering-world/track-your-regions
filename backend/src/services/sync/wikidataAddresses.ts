/**
 * The street address Wikidata gives a place, as a run writes it, and the map's
 * beside it (`mapAddresses.ts`; #1193, ADR-0312): one step for every source of
 * `ADDRESSED_SOURCES` (`placeAddressStep`), read once the run knows which places
 * it writes and written with each. The houses of Famous people's places, whose
 * address on the map is that of a marker, read Wikidata's through the same functions
 * (`lifeHomes/houseAddresses.ts`).
 *
 * What is said is a fact of the item and not of the run that asks: a cathedral
 * among the monuments too gets the same line from both runs. No curator is
 * asked, and a curator's own address comes before it.
 */

import { LIFE_HOMES_SOURCE_ID } from '@tyr/shared/commemorates';
import { pool } from '../../db/index.js';
import { WORLD_HERITAGE_KIND_ID } from '../../db/inscription.js';
import { membershipAdmittedInKindSql } from '../../db/membership.js';
import type { AddressOrigin } from '../../db/recordAddressWriter.js';
import { ADDRESSED_SOURCES, ARCHAEOLOGY_SOURCE_ID, PUBLIC_ART_SOURCES } from './passes.js';
import { fromTheMap } from './mapAddresses.js';
import { addressTally, heldAddresses, heldLinesOf, writeSaidAddress, type Said } from './recordAddresses.js';
import { subsetAddresses, type PlacedItem } from './subset/addresses.js';
import { wikidataReadDay } from './subset/runDoor.js';
import type { SyncProgress } from './types.js';

/** The place an item is held as, and what of the kinds that admit it there decides its address. */
export interface HeldPlace {
  id: number;
  /** It is a World Heritage site itself, the Wartburg for one, which gets none. */
  heritage: boolean;
  /** It is a monument or a work of public art, whose street or square alone is an answer. */
  streetAlone: boolean;
  /** Kinds admit it, and none of them is one whose places get an address: a bridge, a square, a ruin. */
  unaddressed: boolean;
}

/** The record `alias` is in a kind whose places get an address, and admitted there; of Archaeology the museums alone, never a site. */
const inAddressedKindSql = (alias: string, sources: string): string =>
  `${membershipAdmittedInKindSql(alias)} AND ${alias}.source_id = ANY (${sources}) AND CASE ${alias}.source_id WHEN ${ARCHAEOLOGY_SOURCE_ID} THEN ${alias}.type = 'museum' ELSE true END`;

/**
 * The place each item is held as: the source's own record's, else the one its
 * write would take, by the registry. A monument a curator set apart from the
 * place keeps the item too, and is not it.
 */
export async function placesHeld(sourceId: number, items: readonly string[]): Promise<ReadonlyMap<string, HeldPlace>> {
  const { rows } = await pool.query<HeldPlace & { item: string }>(
    `SELECT DISTINCT ON (held.item) held.item, held.id,
            EXISTS (SELECT 1 FROM source_records site WHERE site.experience_id = held.id AND site.kind_id = $2 AND site.missing_since IS NULL) AS heritage,
            its.street_alone AS "streetAlone", its.admitted AND NOT its.addressed AS unaddressed
       FROM (SELECT external_id AS item, experience_id AS id, 1 AS rank FROM source_records WHERE source_id = $3 AND external_id = ANY ($1)
             UNION ALL SELECT value, experience_id, 2 FROM place_identifiers WHERE scheme = 'wikidata' AND identifies AND value = ANY ($1)) held
      CROSS JOIN LATERAL (
        SELECT COALESCE(bool_or(${membershipAdmittedInKindSql('r')}), false) AS admitted,
               COALESCE(bool_or(${inAddressedKindSql('r', '$4')}), false) AS addressed,
               COALESCE(bool_or(${inAddressedKindSql('r', '$5')}), false) AS street_alone
          FROM source_records r WHERE r.experience_id = held.id AND r.external_id = held.item) its
      ORDER BY held.item, held.rank, held.id`,
    [items, WORLD_HERITAGE_KIND_ID, sourceId, [...ADDRESSED_SOURCES, LIFE_HOMES_SOURCE_ID], PUBLIC_ART_SOURCES],
  );
  return new Map(rows.map(({ item, ...place }) => [item, place]));
}

/** What is said, with none at a place of which `none` holds. */
export const noneWhere = (said: Said, places: ReadonlyMap<string, HeldPlace>, none: (place: HeldPlace) => boolean): Said =>
  new Map([...said, ...[...places].flatMap(([item, place]) => (none(place) ? [[item, null] as const] : []))]);

/** What is said, with none at a place that is a World Heritage site itself (#1193). */
export const noneAtSites = (said: Said, places: ReadonlyMap<string, HeldPlace>): Said => noneWhere(said, places, ({ heritage }) => heritage);

/** The items whose street or square alone is an answer; one the run writes for the first time has no record of its kind to say so yet. */
function withStreetAlone(sourceId: number, placed: readonly PlacedItem[], places: ReadonlyMap<string, HeldPlace>): ReadonlySet<string> {
  const ofTheRun = PUBLIC_ART_SOURCES.includes(sourceId);
  return new Set(placed.map(({ item }) => item).filter(item => ofTheRun || places.get(item)?.streetAlone));
}

/**
 * What Wikidata says of each place, as its copy of the day `readAt` has it; no
 * entry for one the copy does not hold. `sourceId` is the source that asks, and
 * `places` what its items are held as.
 */
export async function fromWikidata(sourceId: number, placed: readonly PlacedItem[], places: ReadonlyMap<string, HeldPlace>, readAt: string): Promise<Said> {
  const read = await subsetAddresses(placed, withStreetAlone(sourceId, placed, places), await heldLinesOf(sourceId, placed.map(({ item }) => item)));
  return new Map([...read].map(([item, { line }]) => [item, line && { ...line, readFrom: item, readAt }]));
}

/** A record that holds an address of Wikidata's, and the point it reports. */
export interface RecordToRenew extends PlacedItem {
  sourceId: number;
}

/**
 * Writes what Wikidata says now on each of `records`, which hold an address and
 * are no place of the run: none where the kinds that admit the place today get
 * none. What no kind admits any more keeps an address, which nobody is shown.
 */
export async function renewWikidataAddresses(records: readonly RecordToRenew[], readAt: string): Promise<void> {
  for (const sourceId of new Set(records.map(record => record.sourceId))) {
    const its = records.filter(record => record.sourceId === sourceId);
    const places = await placesHeld(sourceId, its.map(({ item }) => item));
    const said = noneWhere(await fromWikidata(sourceId, its, places, readAt), places, ({ heritage, unaddressed }) => heritage || unaddressed);
    for (const { item } of its) await writeSaidAddress(sourceId, item, 'wikidata', said);
  }
}

/**
 * Renews every record of the source that holds an address of `origin` and is
 * no place of this run: a museum that left the kind, a museum of Archaeology
 * that is a site now. The houses' run leaves these to this one
 * (`renewOtherAddresses`, `lifeHomes/houseAddresses.ts`).
 */
async function renewLeft(sourceId: number, ofThisRun: readonly string[], origin: AddressOrigin, renew: (left: readonly RecordToRenew[]) => Promise<void>): Promise<void> {
  const { rows } = await pool.query<RecordToRenew>(
    `SELECT r.source_id AS "sourceId", r.external_id AS item, ST_X(r.reported_location) AS lon, ST_Y(r.reported_location) AS lat
       FROM record_addresses a JOIN source_records r ON r.id = a.record_id
      WHERE a.origin = $3 AND r.source_id = $1 AND r.kind_id IS NOT NULL AND r.reported_location IS NOT NULL
        AND r.external_id <> ALL ($2)
      ORDER BY r.id`,
    [sourceId, ofThisRun, origin],
  );
  await renew(rows);
}

/** Writes what the map says now on each of the source's `records` that left the run, as `renewWikidataAddresses` writes Wikidata's. */
async function renewMapAddresses(sourceId: number, records: readonly RecordToRenew[]): Promise<void> {
  const places = await placesHeld(sourceId, records.map(({ item }) => item));
  const said = noneWhere(await fromTheMap(records, withStreetAlone(sourceId, records, places)), places, ({ heritage, unaddressed }) => heritage || unaddressed);
  for (const { item } of records) await writeSaidAddress(sourceId, item, 'osm', said);
}

/** A place a run writes, as its address is asked for. */
export interface PlaceToAddress extends PlacedItem {
  /** The work stands in several places, each a cast of its own, so that no one address is its. */
  inSeveralPlaces?: boolean;
}

/** The addresses of one source's run. */
export interface AddressStep {
  /**
   * Reads what the local copies of Wikidata and of the map say of the addresses
   * of the places the run writes, counts what that changes, and renews the
   * records that left the run. A run that asks the live service has no copy of
   * Wikidata to read, and one with no layer none of the map, so an address held
   * of theirs stands. A place that may have none (a World Heritage site, a work
   * in several places) loses the map's with no layer too.
   */
  read(placed: readonly PlaceToAddress[], onSubset: boolean, progress: SyncProgress): Promise<void>;
  /** Writes what was read of one place, once its record is written; never on a dry run. */
  write(item: string): Promise<void>;
}

/** What each source says of the addresses of a run's places. */
type SaidByOrigin = Readonly<Record<AddressOrigin, Said>>;

const NOTHING_SAID: SaidByOrigin = { wikidata: new Map(), osm: new Map() };

/** The step of the source's runs. What a run read is kept here until the next one reads, since a run writes one place at a time. */
export function placeAddressStep(sourceId: number): AddressStep {
  let said = NOTHING_SAID;
  return {
    read: async (placed, onSubset, progress) => {
      said = NOTHING_SAID;
      if (!ADDRESSED_SOURCES.includes(sourceId)) return;
      const items = placed.map(({ item }) => item);
      const places = await placesHeld(sourceId, items);
      const held = await heldAddresses(sourceId);
      const severally = placed.flatMap(({ item, inSeveralPlaces }) => (inSeveralPlaces ? [[item, null] as const] : []));
      const allowed = (read: Said): Said => new Map([...noneAtSites(read, places), ...severally]);
      const readAt = onSubset ? await wikidataReadDay(sourceId) : null;
      said = {
        wikidata: readAt === null ? new Map() : allowed(await fromWikidata(sourceId, placed, places, readAt)),
        osm: allowed(await fromTheMap(placed, withStreetAlone(sourceId, placed, places))),
      };
      const tallyOf = (origin: AddressOrigin) => addressTally(said[origin], item => held.get(item)?.[origin]);
      progress.addresses = { wikidata: tallyOf('wikidata'), osm: tallyOf('osm') };
      if (progress.dryRun) return;
      if (readAt !== null) await renewLeft(sourceId, items, 'wikidata', left => renewWikidataAddresses(left, readAt));
      await renewLeft(sourceId, items, 'osm', left => renewMapAddresses(sourceId, left));
    },
    write: async (item) => {
      await writeSaidAddress(sourceId, item, 'wikidata', said.wikidata);
      await writeSaidAddress(sourceId, item, 'osm', said.osm);
    },
  };
}
