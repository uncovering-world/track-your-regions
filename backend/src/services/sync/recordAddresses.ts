/**
 * What a run says of the addresses of its places, and how it writes that on
 * their records (#1193, ADR-0312): every run that reads Wikidata's and the
 * map's (`wikidataAddresses.ts`, `mapAddresses.ts`), the houses of Famous
 * people's places among them (`lifeHomes/houseAddresses.ts`), goes through here. Which address
 * a place shows is the catalogue's rule, and a curator's own comes before every
 * source's.
 *
 * A source answers one of three things of a place: its address; none, which
 * takes away the one held; or nothing, where that was not found out, and the
 * one held stands.
 */

import { pool } from '../../db/index.js';
import { writeRecordAddress, type AddressOrigin, type AddressSaid } from '../../db/recordAddressWriter.js';
import type { AddressTally } from './types.js';

/** What one source says of the addresses of places, by item: null where it gives none, and no entry where that was not found out. */
export type Said = ReadonlyMap<string, AddressSaid | null>;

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
 * The line of Wikidata's each of `items` gave before, off the source's own
 * record, else another's: one line stands on every record of an item at a
 * place (ADR-0312 decision 5), and a run about to join the place says it too.
 */
export async function heldLinesOf(sourceId: number, items: readonly string[]): Promise<ReadonlyMap<string, string>> {
  const { rows } = await pool.query<{ item: string; text: string }>(
    `SELECT DISTINCT ON (a.read_from) a.read_from AS item, a.text
       FROM record_addresses a JOIN source_records r ON r.id = a.record_id
      WHERE a.origin = 'wikidata' AND a.read_from = ANY ($2)
      ORDER BY a.read_from, r.source_id = $1 DESC, r.id`,
    [sourceId, items],
  );
  return new Map(rows.map(({ item, text }) => [item, text]));
}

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
