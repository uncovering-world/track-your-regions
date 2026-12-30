/**
 * The casts of a work cast more than once, as places of their own (ADR-0225
 * decision 24, ADR-0232 decision 4). *Maman* stands in Bilbao, Ottawa, London
 * and Minato: four places, each a part of the work of the role `copy`, through
 * its source's record of it in the work. The record is keyed by the id of the
 * coordinate statement the cast is read from (`castKey`,
 * `services/sync/publicArt/castNaming.ts`), so a cast is found again by its
 * statement however far it moves, and its place keeps its row and the visits
 * on it. The work holds no coordinate: a whole of copies is `none`
 * (`default_shape()`, `db/init/08-ground.sql`), and every reader shows it by
 * its casts.
 *
 * This module is the one writer of a cast's place and of its record in the
 * work, under the work's lock and its parts' (a whole before its parts,
 * ADR-0206 decision 8). It writes the place's name and coordinate, unless a
 * curator claimed them, and the record's view of the cast; a cast its source
 * no longer reads keeps its place and its record, whose listing ends
 * (`missing_since`, ADR-0217 decision 4) and with it the cast's part in the
 * work (`trg_cast_part_follows_listing`), and one read again opens both. No
 * cast holds a stored point: its place is where a reader finds it (#2652).
 */

import type { PoolClient } from 'pg';
import { pool, rollbackQuietly } from './index.js';
import { claimedSql } from './claims.js';
import { holdPairingShared, lockExperience, lockPartsAndRegionKeys, type LockedExperience } from './experienceWriter.js';
import { reopenDropped } from './listingWriter.js';
import { MEMBERSHIPS, placeHoldsKindSql } from './membership.js';

/** One cast as the run read it: its key, the name of where it stands, and its coordinate. */
export interface CastWrite {
  key: string;
  name: string | null;
  lon: number;
  lat: number;
}

/** What the write left: the place of every cast read, and the places of the casts no longer read. */
export interface CastsWritten {
  /**
   * The place of each cast the run read, with what it read of it, whether
   * this write created that place (the count the run's line reports, #2790),
   * and whether it created or moved it, which the run places again.
   */
  standing: (CastWrite & { placeId: number; created: boolean; moved: boolean })[];
  /** The places of the casts the source no longer reads, on this write or before, that no other work holds. */
  left: number[];
}

/** A cast's record in the work, as stored. */
interface StoredCast {
  record_id: number;
  place_id: number;
  key: string;
  missing: boolean;
}

/**
 * Write the casts `casts` of the work `workId` that the source `sourceId`
 * reads, on the run `syncLogId`: a cast with no record gets a place and its
 * record in the work, a cast with one gets its name and coordinate again, and
 * a record no cast names any more is marked missing, as is one read at 0°, 0°.
 * Null where the work is gone.
 */
export async function writeCasts(
  workId: number,
  read: readonly CastWrite[],
  run: { sourceId: number; syncLogId: number | null },
): Promise<CastsWritten | null> {
  // A cast read at 0°, 0° holds a coordinate read from nothing and stands nowhere
  // (#2766, `experiences_pin_off_null_island`): no cast, and one held before ends.
  const casts = read.filter(cast => cast.lon !== 0 || cast.lat !== 0);
  // Nearly every work stands in one place: one probe, and no lock, says it never had a cast.
  if (casts.length === 0) {
    const held = await pool.query(
      `SELECT 1 FROM ${MEMBERSHIPS} rec
        WHERE rec.whole_id = $1 AND rec.source_id = $2 AND rec.part_role = 'copy' LIMIT 1`,
      [workId, run.sourceId],
    );
    if (held.rowCount === 0) return { standing: [], left: [] };
  }
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    // The pairing key first, shared: a drain's batch and this write never overlap (`PAIRING_LOCK`).
    await holdPairingShared(client);
    const work = await lockExperience(client, workId);
    if (!work) {
      await client.query('ROLLBACK');
      return null;
    }
    await lockPartsAndRegionKeys(client, [work.lock]);
    const stored = await client.query<StoredCast>(
      `SELECT rec.id AS record_id, rec.experience_id AS place_id, rec.external_id AS key,
              rec.missing_since IS NOT NULL AS missing
         FROM ${MEMBERSHIPS} rec
        WHERE rec.whole_id = $1 AND rec.source_id = $2 AND rec.part_role = 'copy'`,
      [workId, run.sourceId],
    );
    const byKey = new Map(stored.rows.map(row => [row.key, row]));
    const standing: CastsWritten['standing'] = [];
    for (const cast of casts) {
      const held = byKey.get(cast.key);
      const placed = held
        ? { placeId: held.place_id, created: false, moved: await rewriteCast(client, held, cast, run) }
        : { ...await insertCast(client, workId, cast, run), moved: true };
      standing.push({ ...cast, ...placed });
    }
    const standingKeys = new Set(casts.map(cast => cast.key));
    const relisted = stored.rows.filter(row => standingKeys.has(row.key) && row.missing).map(row => row.record_id);
    await reopenDropped(client, work.lock, relisted);
    const leaving = stored.rows.filter(row => !standingKeys.has(row.key));
    const left = leaving.length > 0 ? await endListings(client, leaving) : [];
    await client.query('COMMIT');
    return { standing, left };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/**
 * End the listing of the casts `leaving` in the work where it still stands,
 * and answer the places of all of them that no other work holds, ended now or
 * before, so the run places the work again over a write that failed after the
 * listing ended. A cast the source still states under another work stays a
 * standing part of it, and keeps its pin, as a cast of *The Thinker* stated
 * part of *The Gates of Hell* too keeps its pin when only the Thinker stops
 * naming it.
 */
async function endListings(client: PoolClient, leaving: readonly StoredCast[]): Promise<number[]> {
  // The outer read sees the records as they were before the update, so the
  // records ending here are left out of "another work holds it" by id.
  const ended = await client.query<{ place_id: number }>(
    `WITH ended AS (
       UPDATE ${MEMBERSHIPS} SET missing_since = NOW(), updated_at = NOW()
        WHERE id = ANY($1::int[]) AND missing_since IS NULL
     )
     SELECT DISTINCT rec.experience_id AS place_id FROM ${MEMBERSHIPS} rec
      WHERE rec.id = ANY($1::int[])
        AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} other
                         WHERE other.experience_id = rec.experience_id AND other.part_role = 'copy'
                           AND other.missing_since IS NULL AND other.id <> ALL($1::int[]))
      ORDER BY rec.experience_id`,
    [leaving.map(row => row.record_id)],
  );
  return ended.rows.map(row => row.place_id);
}

/**
 * A new cast of the work: its record in the work, of the role `copy`, which
 * makes it a part (`refresh_part_relation()`), on the cast's place. The place
 * is the one a cast's record already names by the key, the coordinate
 * statement every Wikidata kind reads the cast from: another kind's record of
 * it in this work, as Public art's and Monuments & memorials' records of the
 * Burghers of Calais in Calais name one cast (ADR-0253), or a record of it
 * under another work, as a cast of *The Thinker* can be stated part of *The
 * Gates of Hell* as well: one cast, standing in one place, in both. Otherwise
 * it is a new place, named for where it stands and standing at its
 * coordinate; a cast whose place the source names nothing is called by its
 * work. `created` says which of the two it was.
 */
async function insertCast(
  client: PoolClient, workId: number, cast: CastWrite, run: { sourceId: number; syncLogId: number | null },
): Promise<{ placeId: number; created: boolean }> {
  // A cast is known by its key, whichever kind's record names it.
  const known = await client.query<{ id: number }>(
    `SELECT experience_id AS id FROM ${MEMBERSHIPS} WHERE external_id = $1 AND part_role = 'copy'
      ORDER BY experience_id LIMIT 1`,
    [cast.key],
  );
  const created = known.rows.length === 0;
  const placeId = known.rows[0]?.id ?? (await client.query<{ id: number }>(
    `INSERT INTO experiences (name, location, created_at, updated_at)
     SELECT COALESCE($1::text, work.name), ST_SetSRID(ST_MakePoint($2::float8, $3::float8), 4326), NOW(), NOW()
       FROM experiences work WHERE work.id = $4
     RETURNING id`,
    [cast.name, cast.lon, cast.lat, workId],
  )).rows[0].id;
  await client.query(
    `INSERT INTO ${MEMBERSHIPS}
       (experience_id, source_id, whole_id, external_id, part_role, reported_name, reported_location,
        accepted_name, accepted_location, first_seen_sync_log_id, last_seen_sync_log_id, last_seen_at)
     VALUES ($1, $2, $3, $4, 'copy', $5, ST_SetSRID(ST_MakePoint($6::float8, $7::float8), 4326),
             $5, ST_SetSRID(ST_MakePoint($6::float8, $7::float8), 4326), $8, $8, NOW())`,
    [placeId, run.sourceId, workId, cast.key, cast.name, cast.lon, cast.lat, run.syncLogId],
  );
  return { placeId, created };
}

/**
 * End the listing of the cast `castId` in the work `work` holds the lock of,
 * whichever source's record states it: a curator added the museum it stands at,
 * whose work it now is (ADR-0355). Answers the keys of the records ended, none
 * where the cast had left already.
 */
export async function endCast(client: PoolClient, work: LockedExperience, castId: number): Promise<string[]> {
  const { rows } = await client.query<{ key: string }>(
    `UPDATE ${MEMBERSHIPS} SET missing_since = NOW(), updated_at = NOW()
      WHERE whole_id = $1 AND experience_id = $2 AND part_role = 'copy' AND missing_since IS NULL
      RETURNING external_id AS key`, [work.id, castId]);
  return rows.map(row => row.key);
}

/**
 * A cast read again: its place takes the name and coordinate the source gives,
 * unless a curator claimed them or it holds a kind of its own, whose sources
 * name and place it (`shown_reading()`, ADR-0287), and its record the source's view and the run
 * that saw it, listed again where it was missing. The place is written only
 * where something differs; the record every run, which saw it. Answers
 * whether the place's coordinate moved.
 */
async function rewriteCast(
  client: PoolClient, held: StoredCast, cast: CastWrite, run: { syncLogId: number | null },
): Promise<boolean> {
  const at = 'ST_SetSRID(ST_MakePoint($3::float8, $4::float8), 4326)';
  const moves = `NOT ${claimedSql('e', 'location')} AND NOT coalesce(ST_Equals(e.location, ${at}), false)`;
  const written = await client.query<{ moved: boolean }>(
    `WITH before AS (SELECT ${moves} AS moved FROM experiences e WHERE e.id = $1)
     UPDATE experiences e
        SET name = CASE WHEN ${claimedSql('e', 'name')} OR $2::text IS NULL THEN e.name ELSE $2::text END,
            location = CASE WHEN ${claimedSql('e', 'location')} THEN e.location ELSE ${at} END,
            updated_at = NOW()
       FROM before
      WHERE e.id = $1 AND NOT ${placeHoldsKindSql('e.id')}
        AND ((NOT ${claimedSql('e', 'name')} AND $2::text IS NOT NULL AND e.name IS DISTINCT FROM $2::text)
             OR (${moves}))
      RETURNING before.moved`,
    [held.place_id, cast.name, cast.lon, cast.lat],
  );
  await client.query(
    `UPDATE ${MEMBERSHIPS} rec
        SET reported_name = $2::text, reported_location = ${at}, accepted_name = $2::text, accepted_location = ${at},
            last_seen_sync_log_id = COALESCE($5::int, rec.last_seen_sync_log_id),
            last_seen_at = NOW(), missing_since = NULL, updated_at = NOW()
      WHERE rec.id = $1`,
    [held.record_id, cast.name, cast.lon, cast.lat, run.syncLogId],
  );
  return written.rows[0]?.moved === true;
}
