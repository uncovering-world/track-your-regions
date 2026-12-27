/**
 * The address each source gives of a place, on that source's record
 * (`record_addresses`, ADR-0312): the table's one writer (ADR-0069). Its
 * callers: the run of Famous people's markers, for the address the map gives a
 * marker (`services/sync/lifeMarkers/service.ts`), and the run of their houses,
 * for what Wikidata gives a house and the map the marker at it
 * (`services/sync/lifeHomes/houseAddresses.ts`).
 *
 * A writer states what its source says now, an address or none, and speaks for
 * its own origin alone. Which address the place shows follows by trigger
 * (`settle_shown_addresses()`, `db/init/20-addresses.sql`).
 */

import type { PoolClient } from 'pg';
import { OBJECT_LOCK } from './locks.js';

/** A connection that can run a statement: the pool or a transaction's client. */
type Queryable = Pick<PoolClient, 'query'>;

/** Who says the address: OpenStreetMap, or Wikidata (#1193). */
export type AddressOrigin = 'osm' | 'wikidata';

/** A record in a kind, by its source and the id the source knows it by. */
export interface AddressedRecord {
  sourceId: number;
  externalId: string;
  origin: AddressOrigin;
}

export interface AddressSaid {
  /** As it is written there, and in English where the source has that. */
  text: string;
  textEn: string | null;
  /** The object or the item it was read from. */
  readFrom: string;
  /** The day the source was current to, as `YYYY-MM-DD`. */
  readAt: string;
}

/**
 * The record, once its place is locked: a merge locks the place before it
 * touches the record, so this does too. What Wikidata says of an item every
 * record of the item holds (ADR-0312 decision 5): a house among the Art Museums
 * too keeps its street where one of the two stops counting.
 */
const RECORD_LOCKED = `
  record AS MATERIALIZED (
    SELECT r.id FROM source_records said JOIN experiences e ON e.id = said.experience_id
      JOIN source_records r ON r.experience_id = e.id AND (r.id = said.id OR ($3 = 'wikidata' AND r.external_id = said.external_id))
     WHERE said.source_id = $1 AND said.external_id = $2 AND said.kind_id IS NOT NULL AND r.kind_id IS NOT NULL
       ${OBJECT_LOCK} OF e)`;

/**
 * The address `said` is what the record's source gives now: written where it is
 * another than the record holds, and taken away where it is null. An address
 * read the same again writes nothing, its day included.
 */
export async function writeRecordAddress(client: Queryable, record: AddressedRecord, said: AddressSaid | null): Promise<void> {
  const { sourceId, externalId, origin } = record;
  if (said === null) {
    await client.query(
      `WITH ${RECORD_LOCKED}
       DELETE FROM record_addresses a USING record WHERE a.record_id = record.id AND a.origin = $3`,
      [sourceId, externalId, origin],
    );
    return;
  }
  await client.query(
    `WITH ${RECORD_LOCKED}
     INSERT INTO record_addresses AS held (record_id, origin, text, text_en, read_from, read_at)
     SELECT record.id, $3, $4, $5, $6, $7 FROM record
     ON CONFLICT (record_id, origin) DO UPDATE
        SET text = EXCLUDED.text, text_en = EXCLUDED.text_en, read_from = EXCLUDED.read_from, read_at = EXCLUDED.read_at
      WHERE (held.text, held.text_en, held.read_from) IS DISTINCT FROM (EXCLUDED.text, EXCLUDED.text_en, EXCLUDED.read_from)`,
    [sourceId, externalId, origin, said.text, said.textEn, said.readFrom, said.readAt],
  );
}
