import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import { pool } from './index.js';
import { lockExperience, type LockedExperience } from './experienceWriter.js';
import {
  closeListing, heritageOf, reopenListing, writeDangerStays, writeInscription, writeListings,
  type StoredListing, type StoredStay,
} from './heritageWriter.js';
import type { SourcedDate } from './placePeriodsWriter.js';
import { dangerSinceSql, inDangerSql, inscribedYearSql } from './inscription.js';

/**
 * What the List says of a World Heritage Site, held on its World Heritage
 * membership (`db/init/10-world-heritage.sql`, #2648), executed against
 * PostgreSQL. Liverpool – Maritime Mercantile City (1150): inscribed 2004, on
 * the Danger List from 2012, delisted on 21 July 2021, criteria (ii)(iii)(iv)
 * and 136 ha. Cologne Cathedral (292) stands in for a place of another kind.
 */

const LIVERPOOL = 9741;
const ARCHAEOLOGY_PLACE = 9742;
const CURATORS = 11;

let record = 0;
let otherRecord = 0;
let curator = 0;

const on = (year: number, month: number | null = null, day: number | null = null): SourcedDate => ({
  year, month, day, span: null, circa: false, property: null, statement: null,
});
const listing = (from: SourcedDate | null, rest: Partial<StoredListing> = {}): StoredListing => ({
  from, ended: false, until: null, ending: null, sourceId: 1, decidedBy: null, ...rest,
});
const stay = (from: SourcedDate | null, rest: Partial<StoredStay> = {}): StoredStay => ({
  from, ended: false, until: null, sourceId: 1, decidedBy: null, ...rest,
});

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[LIVERPOOL, ARCHAEOLOGY_PLACE]]);
}

async function place(id: number, sourceName: string, key: string): Promise<number> {
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     SELECT $1, s.id, $2, 'Fixture site', ST_SetSRID(ST_MakePoint(-2.99, 53.4), 4326) FROM experience_sources s WHERE s.name = $3`,
    [id, key, sourceName],
  );
  return (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = $3 RETURNING id`,
    [id, key, sourceName],
  )).rows[0].id;
}

/** Run `write` in a transaction holding `id`'s lock, and commit it. */
async function underLock(id: number, write: (client: PoolClient, lock: LockedExperience) => Promise<unknown>) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const locked = await lockExperience(client, id);
    if (!locked) throw new Error(`no place ${id}`);
    await write(client, locked.lock);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

const listingOf = async (id: number) => (await pool.query<{ source_membership: string }>(
  'SELECT source_membership FROM source_records WHERE id = $1', [id],
)).rows[0].source_membership;

beforeEach(async () => {
  await clear();
  record = await place(LIVERPOOL, 'UNESCO World Heritage Sites', '1150');
  otherRecord = await place(ARCHAEOLOGY_PLACE, 'Archaeology', 'Q9742001');
  curator = (await pool.query<{ id: number }>("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1")).rows[0]?.id
    ?? (await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, email, display_name, role)
       VALUES (gen_random_uuid()::text, 'heritage-fixture@example.org', 'Fixture', 'admin') RETURNING id`,
    )).rows[0].id;
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a site\'s inscription', () => {
  it('is written and read back whole', async () => {
    await underLock(LIVERPOOL, (client, lock) => writeInscription(client, lock, record, { criteria: ['(ii)', '(iii)', '(iv)'], areaHa: 136 }));
    await underLock(LIVERPOOL, (client, lock) => writeDangerStays(client, lock, record, [stay(on(2012))]));
    await underLock(LIVERPOOL, (client, lock) => writeListings(client, lock, record, [listing(on(2004))]));

    const held = await heritageOf(pool as unknown as PoolClient, record);
    expect(held.inscription).toEqual({ criteria: ['(ii)', '(iii)', '(iv)'], areaHa: 136 });
    expect(held.stays).toEqual([expect.objectContaining({ from: expect.objectContaining({ year: 2012 }), ended: false })]);
    expect(held.listings).toEqual([expect.objectContaining({ from: expect.objectContaining({ year: 2004 }), ended: false })]);
  });

  it('is refused on a record of another kind', async () => {
    await expect(underLock(ARCHAEOLOGY_PLACE, (client, lock) => writeInscription(client, lock, otherRecord, { criteria: null, areaHa: 1 })))
      .rejects.toThrow();
  });

  it('refuses an area of 0 and a criterion outside the ten', async () => {
    await expect(underLock(LIVERPOOL, (client, lock) => writeInscription(client, lock, record, { criteria: null, areaHa: 0 }))).rejects.toThrow();
    await expect(underLock(LIVERPOOL, (client, lock) => writeInscription(client, lock, record, { criteria: ['(xi)'] as never, areaHa: 1 })))
      .rejects.toThrow();
  });
});

describe('a site\'s stays on the Danger List', () => {
  it('refuses two stays that overlap', async () => {
    await expect(underLock(LIVERPOOL, (client, lock) => writeDangerStays(client, lock, record, [
      stay(on(2004), { ended: true, until: on(2010) }), stay(on(2008)),
    ]))).rejects.toThrow();
  });

  it('keeps a curator\'s stay only where the curator claimed the stays', async () => {
    await expect(underLock(LIVERPOOL, (client, lock) => writeDangerStays(client, lock, record, [
      stay(on(2004), { ended: true, until: on(2006), sourceId: CURATORS, decidedBy: curator }),
    ]))).rejects.toThrow();
    await pool.query("UPDATE source_records SET curated_fields = '[\"heritage.danger\"]'::jsonb WHERE id = $1", [record]);
    await underLock(LIVERPOOL, (client, lock) => writeDangerStays(client, lock, record, [
      stay(on(2004), { ended: true, until: on(2006), sourceId: CURATORS, decidedBy: curator }),
    ]));
    expect((await heritageOf(pool as unknown as PoolClient, record)).stays).toHaveLength(1);
  });
});

describe('a site\'s listing, which its source_membership follows', () => {
  it('reads present with no listing and with one open, and former once the last one ended', async () => {
    expect(await listingOf(record)).toBe('present');
    await underLock(LIVERPOOL, (client, lock) => writeListings(client, lock, record, [listing(on(2004))]));
    expect(await listingOf(record)).toBe('present');

    await underLock(LIVERPOOL, (client, lock) => closeListing(client, lock, record, on(2021, 7, 21), curator));
    expect(await listingOf(record)).toBe('former');
    const [ended] = (await heritageOf(pool as unknown as PoolClient, record)).listings;
    expect(ended).toMatchObject({ ended: true, until: expect.objectContaining({ year: 2021, month: 7, day: 21 }), ending: 'delisted', decidedBy: curator });

    await underLock(LIVERPOOL, (client, lock) => reopenListing(client, lock, record, null));
    expect(await listingOf(record)).toBe('present');
  });

  it('refuses a write of the column that disagrees with the listings', async () => {
    await expect(pool.query("UPDATE source_records SET source_membership = 'former' WHERE id = $1", [record])).rejects.toThrow();
    // Another kind's column is the run's and the curator's to write.
    await pool.query("UPDATE source_records SET source_membership = 'former' WHERE id = $1", [otherRecord]);
    expect(await listingOf(otherRecord)).toBe('former');
  });

  it('ends a listing a curator closes with no listing held, its start not known', async () => {
    await underLock(LIVERPOOL, (client, lock) => closeListing(client, lock, record, null, curator));
    expect((await heritageOf(pool as unknown as PoolClient, record)).listings)
      .toEqual([expect.objectContaining({ from: null, ended: true, until: null, sourceId: CURATORS })]);
    expect(await listingOf(record)).toBe('former');
  });
});

describe('the area, which a pairing reads', () => {
  it('marks the place for pairing when it is written and when it moves', async () => {
    const due = async () => (await pool.query('SELECT 1 FROM experience_pairing_due WHERE experience_id = $1', [LIVERPOOL])).rowCount;
    await pool.query('DELETE FROM experience_pairing_due WHERE experience_id = $1', [LIVERPOOL]);
    await underLock(LIVERPOOL, (client, lock) => writeInscription(client, lock, record, { criteria: null, areaHa: 136 }));
    expect(await due()).toBe(1);
    await pool.query('DELETE FROM experience_pairing_due WHERE experience_id = $1', [LIVERPOOL]);
    await underLock(LIVERPOOL, (client, lock) => writeInscription(client, lock, record, { criteria: ['(ii)'], areaHa: 136 }));
    expect(await due()).toBe(0);
  });
});

describe('what a reader is shown of a site today', () => {
  const shown = async () => (await pool.query<{ in_danger: boolean; since: number | null; inscribed: string | null }>(
    `SELECT ${inDangerSql()} AS in_danger, ${dangerSinceSql()} AS since, ${inscribedYearSql()} AS inscribed
       FROM experiences e WHERE e.id = $1`, [LIVERPOOL],
  )).rows[0];

  it('badges an open stay with its year, as the Ancient City of Aleppo, in danger since 2013', async () => {
    await underLock(LIVERPOOL, async (client, lock) => {
      await writeListings(client, lock, record, [listing(on(1986))]);
      await writeDangerStays(client, lock, record, [stay(on(2013))]);
    });
    expect(await shown()).toEqual({ in_danger: true, since: 2013, inscribed: '1986' });
  });

  it('badges no past stay: Cologne Cathedral, on the Danger List from July 2004 to July 2006 (entities-004)', async () => {
    await underLock(LIVERPOOL, async (client, lock) => {
      await writeListings(client, lock, record, [listing(on(1996))]);
      await writeDangerStays(client, lock, record, [stay(on(2004, 7), { ended: true, until: on(2006, 7) })]);
    });
    expect(await shown()).toEqual({ in_danger: false, since: null, inscribed: '1996' });
  });

  it('shows a delisted site neither a badge nor its year: Liverpool, in danger in 2015 and not today (time-013)', async () => {
    await underLock(LIVERPOOL, async (client, lock) => {
      await writeListings(client, lock, record, [listing(on(2004), { ended: true, until: on(2021, 7, 21), ending: 'delisted' })]);
      await writeDangerStays(client, lock, record, [stay(on(2012), { ended: true, until: on(2021, 7, 21) })]);
    });
    expect(await shown()).toEqual({ in_danger: false, since: null, inscribed: null });
  });
});
