/**
 * What a run says of the addresses of its places, and how it writes that on
 * their records (#1193, ADR-0312): Art Museums (`museum/museumAddresses.ts`)
 * and the houses of Famous people's places (`lifeHomes/houseAddresses.ts`) go
 * through here. Which address a place shows
 * is the catalogue's rule, and a curator's own comes before every source's.
 *
 * A source answers one of three things of a place: its address; none, which
 * takes away the one held; or nothing, where that was not found out, and the
 * one held stands.
 */

import { pool } from '../../db/index.js';
import { WORLD_HERITAGE_KIND_ID } from '../../db/inscription.js';
import { writeRecordAddress, type AddressOrigin, type AddressSaid } from '../../db/recordAddressWriter.js';
import { subsetAddresses, type PlacedItem } from './subset/addresses.js';
import type { AddressTally } from './types.js';

/** What one source says of the addresses of places, by item: null where it gives none, and no entry where that was not found out. */
export type Said = ReadonlyMap<string, AddressSaid | null>;

/** The place an item is held as, and whether that is a World Heritage site. */
export interface HeldPlace {
  id: number;
  heritage: boolean;
}

/** What each record of a source holds of an address, by item. */
export type Held = ReadonlyMap<string, Partial<Record<AddressOrigin, AddressSaid>>>;

export async function heldAddresses(sourceId: number): Promise<Held> {
  const { rows } = await pool.query<AddressSaid & { item: string; origin: AddressOrigin }>(
    `SELECT r.external_id AS item, a.origin, a.text, a.text_en AS "textEn", a.read_from AS "readFrom", a.read_at::text AS "readAt"
       FROM record_addresses a JOIN source_records r ON r.id = a.record_id
      WHERE r.source_id = $1`,
    [sourceId],
  );
  const held = new Map<string, Partial<Record<AddressOrigin, AddressSaid>>>();
  for (const { item, origin, ...said } of rows) held.set(item, { ...held.get(item), [origin]: said });
  return held;
}

/**
 * The place each item is held as: the source's own record's, else the one its
 * write would take, by the registry. A monument a curator set apart from the
 * place keeps the item too, and is not it.
 */
export async function placesHeld(sourceId: number, items: readonly string[]): Promise<ReadonlyMap<string, HeldPlace>> {
  const { rows } = await pool.query<HeldPlace & { item: string }>(
    `SELECT DISTINCT ON (held.item) held.item, held.id,
            EXISTS (SELECT 1 FROM source_records site WHERE site.experience_id = held.id AND site.kind_id = $2 AND site.missing_since IS NULL) AS heritage
       FROM (SELECT external_id AS item, experience_id AS id, 1 AS rank FROM source_records WHERE source_id = $3 AND external_id = ANY ($1)
             UNION ALL SELECT value, experience_id, 2 FROM place_identifiers WHERE scheme = 'wikidata' AND identifies AND value = ANY ($1)) held
      ORDER BY held.item, held.rank, held.id`,
    [items, WORLD_HERITAGE_KIND_ID, sourceId],
  );
  return new Map(rows.map(({ item, ...place }) => [item, place]));
}

/** What Wikidata says of each place, as its copy of the day `readAt` has it; no entry for one the copy does not hold. */
export async function fromWikidata(placed: readonly PlacedItem[], readAt: string): Promise<Said> {
  const read = await subsetAddresses(placed, new Set());
  return new Map([...read].map(([item, { line }]) => [item, line && { ...line, readFrom: item, readAt }]));
}

/** What is said, with none at a place that is a World Heritage site itself, the Wartburg for one (#1193). */
export const noneAtSites = (said: Said, places: ReadonlyMap<string, HeldPlace>): Said =>
  new Map([...said, ...[...places].flatMap(([item, { heritage }]) => (heritage ? [[item, null] as const] : []))]);

const sameAddress = (a: AddressSaid, b: AddressSaid): boolean => a.text === b.text && a.textEn === b.textEn && a.readFrom === b.readFrom;

/** How many places gain, change and lose an address by what is said now. */
export function addressTally(said: Said, held: (item: string) => AddressSaid | undefined): AddressTally {
  const tally: AddressTally = { gained: 0, changed: 0, lost: 0 };
  for (const [item, address] of said) {
    const before = held(item);
    if (address && !before) tally.gained += 1;
    else if (!address && before) tally.lost += 1;
    else if (address && before && !sameAddress(address, before)) tally.changed += 1;
  }
  return tally;
}

/** Writes on the record what its source says now; where that was not found out, what is held stands. */
export async function writeSaidAddress(sourceId: number, item: string, origin: AddressOrigin, said: Said): Promise<void> {
  const address = said.get(item);
  if (address !== undefined) await writeRecordAddress(pool, { sourceId, externalId: item, origin }, address);
}

/** A record that holds an address of Wikidata's, and the point it reports. */
export interface RecordToRenew extends PlacedItem {
  sourceId: number;
}

/** Writes what Wikidata says now on each of `records`; a run of `sourceId` asks. */
export async function renewWikidataAddresses(sourceId: number, records: readonly RecordToRenew[], readAt: string): Promise<void> {
  const said = noneAtSites(await fromWikidata(records, readAt), await placesHeld(sourceId, records.map(({ item }) => item)));
  for (const record of records) await writeSaidAddress(record.sourceId, record.item, 'wikidata', said);
}
