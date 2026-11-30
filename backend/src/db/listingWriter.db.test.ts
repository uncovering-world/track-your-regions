import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import { pool } from './index.js';
import { lockExperience, type LockedExperience } from './experienceWriter.js';
import { closeListing, listingsOf, reopenDropped, reopenListing, writeListings, type StoredListing } from './listingWriter.js';
import type { SourcedDate } from './placePeriodsWriter.js';

/**
 * A record's listing periods, from which the schema derives its
 * `source_membership` in every kind (`db/init/05-time.sql`, ADR-0217 decision
 * 4, #2649), executed against PostgreSQL. Liverpool – Maritime Mercantile City
 * (1150): listed from 2004, delisted on 21 July 2021. An Art Museums record
 * stands in for a kind the catalogue fills by its own rule, whose source may
 * stop listing a place and list it again.
 */

const LIVERPOOL = 9851;
const MUSEUM = 9852;
const CURATORS = 11;

let heritage = 0;
let museum = 0;
let curator = 0;

const on = (year: number, month: number | null = null, day: number | null = null): SourcedDate => ({
  year, month, day, span: null, circa: false, property: null, statement: null,
});
const listing = (from: SourcedDate | null, rest: Partial<StoredListing> = {}): StoredListing => ({
  from, ended: false, until: null, ending: null, sourceId: 1, decidedBy: null, ...rest,
});

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[LIVERPOOL, MUSEUM]]);
}

async function place(id: number, sourceName: string, key: string): Promise<number> {
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     SELECT $1, s.id, $2, 'Fixture place', ST_SetSRID(ST_MakePoint(-2.99, 53.4), 4326) FROM experience_sources s WHERE s.name = $3`,
    [id, key, sourceName],
  );
  return (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = $3 RETURNING id`,
    [id, key, sourceName],
  )).rows[0].id;
}

/** Run `write` in a transaction holding `id`'s lock, and commit it. */
async function underLock<T>(id: number, write: (client: PoolClient, lock: LockedExperience) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const locked = await lockExperience(client, id);
    if (!locked) throw new Error(`no place ${id}`);
    const answer = await write(client, locked.lock);
    await client.query('COMMIT');
    return answer;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

const membershipOf = async (id: number) => (await pool.query<{ source_membership: string }>(
  'SELECT source_membership FROM source_records WHERE id = $1', [id],
)).rows[0].source_membership;

beforeEach(async () => {
  await clear();
  heritage = await place(LIVERPOOL, 'UNESCO World Heritage Sites', '1150');
  museum = await place(MUSEUM, 'Art Museums', 'Q9852001');
  curator = (await pool.query<{ id: number }>("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1")).rows[0]?.id
    ?? (await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, email, display_name, role)
       VALUES (gen_random_uuid()::text, 'listing-fixture@example.org', 'Fixture', 'admin') RETURNING id`,
    )).rows[0].id;
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a record\'s listing, which its source_membership follows', () => {
  it('reads present with no listing and with one open, and former once the last one ended', async () => {
    expect(await membershipOf(heritage)).toBe('present');
    await underLock(LIVERPOOL, (client, lock) => writeListings(client, lock, heritage, [listing(on(2004))]));
    expect(await membershipOf(heritage)).toBe('present');

    await underLock(LIVERPOOL, (client, lock) => closeListing(client, lock, heritage, on(2021, 7, 21), curator));
    expect(await membershipOf(heritage)).toBe('former');
    const [ended] = await listingsOf(pool, heritage);
    expect(ended).toMatchObject({
      from: expect.objectContaining({ year: 2004 }), ended: true,
      until: expect.objectContaining({ year: 2021, month: 7, day: 21 }), ending: 'delisted', decidedBy: curator,
    });

    await underLock(LIVERPOOL, (client, lock) => reopenListing(client, lock, heritage, null));
    expect(await membershipOf(heritage)).toBe('present');
  });

  it('generates a listing\'s outer days from its ends', async () => {
    await underLock(LIVERPOOL, (client, lock) => writeListings(client, lock, heritage, [
      listing(on(2004), { ended: true, until: on(2021, 7, 21), ending: 'delisted' }),
    ]));
    const { rows } = await pool.query<{ first: boolean; last: boolean }>(
      `SELECT from_first = date_first(2004, NULL, NULL, NULL) AS first, until_last = date_last(2021, 7::smallint, 21::smallint, NULL) AS last
         FROM record_listings WHERE record_id = $1`, [heritage],
    );
    expect(rows).toEqual([{ first: true, last: true }]);
  });

  it('refuses a write of the column that disagrees with the listings, in every kind', async () => {
    await expect(pool.query("UPDATE source_records SET source_membership = 'former' WHERE id = $1", [heritage])).rejects.toThrow();
    await expect(pool.query("UPDATE source_records SET source_membership = 'former' WHERE id = $1", [museum])).rejects.toThrow();
    expect(await membershipOf(museum)).toBe('present');
  });

  it('refuses a new record written former with no listing that says so', async () => {
    await expect(pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, source_membership)
       SELECT $1, s.kind_id, s.id, 'Q9852002', 'auto', NOW(), 'former' FROM experience_sources s WHERE s.name = 'Art Museums'`,
      [MUSEUM],
    )).rejects.toThrow();
  });

  it('ends a listing a curator closes with none held, its start not known: delisted on World Heritage, dropped elsewhere', async () => {
    await underLock(LIVERPOOL, (client, lock) => closeListing(client, lock, heritage, null, curator));
    await underLock(MUSEUM, (client, lock) => closeListing(client, lock, museum, null, curator));
    expect(await listingsOf(pool, heritage))
      .toEqual([expect.objectContaining({ from: null, ended: true, until: null, ending: 'delisted', sourceId: CURATORS })]);
    expect(await listingsOf(pool, museum))
      .toEqual([expect.objectContaining({ from: null, ended: true, until: null, ending: 'dropped', sourceId: CURATORS })]);
    expect(await membershipOf(museum)).toBe('former');
  });
});

describe('a source listing a record again', () => {
  it('opens a dropped listing, and leaves a delisted one to its list', async () => {
    await underLock(LIVERPOOL, (client, lock) => closeListing(client, lock, heritage, on(2021, 7, 21), curator));
    await underLock(MUSEUM, (client, lock) => closeListing(client, lock, museum, null, curator));

    expect(await underLock(MUSEUM, (client, lock) => reopenDropped(client, lock, [museum]))).toEqual([museum]);
    expect(await underLock(LIVERPOOL, (client, lock) => reopenDropped(client, lock, [heritage]))).toEqual([]);
    expect(await membershipOf(museum)).toBe('present');
    expect(await membershipOf(heritage)).toBe('former');
    // The curator's row stays theirs once open: the act outlives the answer.
    expect(await listingsOf(pool, museum)).toEqual([expect.objectContaining({ ended: false, ending: null, sourceId: CURATORS, decidedBy: curator })]);
  });

  it('opens no record of another place than the one the lock holds', async () => {
    await underLock(MUSEUM, (client, lock) => closeListing(client, lock, museum, null, curator));
    expect(await underLock(LIVERPOOL, (client, lock) => reopenDropped(client, lock, [museum]))).toEqual([]);
    expect(await membershipOf(museum)).toBe('former');
  });
});
