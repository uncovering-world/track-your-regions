import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { queryQueueKeys } from '../controllers/experience/reviewQueueKeys.js';
import { arrivalOpenSql } from '../controllers/experience/reviewQueuePredicates.js';
import { partOfferedSql } from './readerPredicates.js';
import { waitingCountsBySource } from '../controllers/experience/waitingCounts.js';
import { writeComponentLines } from '../services/sync/componentLineWriter.js';
import { recordIds, setListed } from '../testSupport/listings.js';

/**
 * A part's gate is its record in its whole (ADR-0213, #2123), against
 * PostgreSQL: the review queue and a reader ask the record, and the record
 * asks the queue nothing of its own.
 *
 * The fixture is Baalbek as the World Heritage run leaves it under its gate:
 * the temples read, the quarry waiting for a curator. Ids are the fixture's
 * own, deleted before and after.
 */

const SITE = 9690;
const COMPONENTS_SOURCE = 10;
const ADMIN_UUID = '00000000-0000-4000-8000-000000009690';
const TEMPLES = { ref: '294-001', name: 'Temples of Bacchus and Jupiter', lon: 36.2039, lat: 34.0069 };
const QUARRY = { ref: '294-002', name: 'Quarry of the Stone of the Pregnant Woman', lon: 36.1997, lat: 33.9993 };
const MOSQUE = { ref: '294-003', name: 'Great Mosque', lon: 36.2069, lat: 34.0048 };

let run: { sourceId: number; syncLogId: number | null };

interface Gate {
  part_id: number;
  curation_state: string;
  admission: string;
  missing: boolean;
}

async function clear(): Promise<void> {
  await pool.query(
    'DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1) OR merged_into_id = $1',
    [SITE],
  );
  await pool.query('DELETE FROM experiences WHERE id = $1', [SITE]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN_UUID]);
}

async function partOf(ref: string): Promise<number> {
  return (await pool.query<{ experience_id: number }>(
    'SELECT experience_id FROM source_records WHERE source_id = 10 AND whole_id = $1 AND external_id = $2',
    [SITE, ref],
  )).rows[0].experience_id;
}

async function gate(ref: string): Promise<Gate> {
  return (await pool.query<Gate>(
    `SELECT experience_id AS part_id, curation_state, admission, missing_since IS NOT NULL AS missing
       FROM source_records WHERE source_id = 10 AND whole_id = $1 AND external_id = $2`,
    [SITE, ref],
  )).rows[0];
}

/** Write `set` on the record of the line `ref`, as a curator's answer would. */
async function setRecord(ref: string, set: string): Promise<void> {
  await pool.query(
    `UPDATE source_records SET ${set} WHERE source_id = $1 AND whole_id = $2 AND external_id = $3`,
    [COMPONENTS_SOURCE, SITE, ref],
  );
}

beforeEach(async () => {
  await clear();
  const source = (await pool.query<{ id: number }>(
    "SELECT id FROM experience_sources WHERE name = 'UNESCO World Heritage Sites'",
  )).rows[0];
  run = { sourceId: source.id, syncLogId: null };
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Baalbek (gate fixture)', ST_SetSRID(ST_MakePoint(36.2039, 34.0069), 4326))`,
    [SITE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, '9690', 'verified', NOW() FROM experience_sources s WHERE s.id = $2`,
    [SITE, source.id],
  );
  await writeComponentLines(SITE, [TEMPLES, QUARRY], run);
  // A curator has read the temples; the quarry still waits.
  await setRecord(TEMPLES.ref, "curation_state = 'verified', published_at = NOW()");
});

// The World Heritage source holds its new lines for a curator, as on the
// catalogue: the record of a new part arrives by that gate (ADR-0213).
let unescoGated: boolean;
beforeAll(async () => {
  unescoGated = (await pool.query<{ gated: boolean }>(
    "SELECT requires_curation AS gated FROM experience_sources WHERE name = 'UNESCO World Heritage Sites'",
  )).rows[0].gated;
  await pool.query("UPDATE experience_sources SET requires_curation = true WHERE name = 'UNESCO World Heritage Sites'");
});

afterAll(async () => {
  await clear();
  await pool.query("UPDATE experience_sources SET requires_curation = $1 WHERE name = 'UNESCO World Heritage Sites'", [unescoGated]);
  await pool.end();
});

describe('a new part takes its record by its source\'s gate', () => {
  it('writes the record pending while the source holds its lines for a curator', async () => {
    expect(await gate(QUARRY.ref)).toMatchObject({ curation_state: 'pending', admission: 'admitted', missing: false });
  });

  it('parts a line the next run adds into a part whose record waits too', async () => {
    await writeComponentLines(SITE, [TEMPLES, QUARRY, MOSQUE], run);

    expect(await gate(MOSQUE.ref)).toMatchObject({ curation_state: 'pending' });
  });
});

describe('a part\'s record asks the review queue nothing of its own', () => {
  /** The keys an admin's queue holds for the quarry's part, by kind. */
  async function quarryKeys(): Promise<string[]> {
    const admin = (await pool.query<{ id: number }>(
      "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id", [ADMIN_UUID],
    )).rows[0].id;
    const quarry = await partOf(QUARRY.ref);
    const { keys } = await queryQueueKeys({
      userId: admin, isAdmin: true, filters: { q: 'Pregnant Woman', sort: 'date', limit: 25 },
    });
    return keys.filter(key => key.id === quarry).map(key => key.kind);
  }

  it('makes a pending part record no arrival: no key, no count, nothing still arriving', async () => {
    expect(await gate(QUARRY.ref)).toMatchObject({ curation_state: 'pending' });

    expect(await quarryKeys()).toEqual([]);
    expect((await waitingCountsBySource()).get(COMPONENTS_SOURCE)?.arrivals ?? 0).toBe(0);
    // What the visit and kind suggestions ask before they suggest (STILL_ARRIVING).
    const arriving = await pool.query(
      `SELECT 1 FROM source_records m JOIN experiences e ON e.id = m.experience_id
        WHERE m.experience_id = $1 AND ${arrivalOpenSql('e', 'm')}`,
      [await partOf(QUARRY.ref)],
    );
    expect(arriving.rows).toEqual([]);
  });

  it('makes a turned-down part record no refusal a rule asks about', async () => {
    await setRecord(QUARRY.ref, "admission = 'refused', admission_code = 'curator'");
    expect(await gate(QUARRY.ref)).toMatchObject({ admission: 'refused' });

    expect(await quarryKeys()).toEqual([]);
  });
});

describe('the review queue and a reader ask a part\'s gate of its record (ADR-0213)', () => {
  async function adminId(): Promise<number> {
    return (await pool.query<{ id: number }>(
      "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id", [ADMIN_UUID],
    )).rows[0].id;
  }

  /** The subs of the site's waiting key in an admin's queue: 'contents' while it holds a part nobody has read. */
  async function siteSubs(admin: number): Promise<string[]> {
    const { keys } = await queryQueueKeys({
      userId: admin, isAdmin: true, filters: { q: 'Baalbek (gate fixture)', sort: 'date', limit: 25 },
    });
    return keys.filter(key => key.id === SITE && key.kind === 'waiting').flatMap(key => key.subs);
  }

  async function partOffered(ref: string): Promise<boolean> {
    return (await pool.query<{ offered: boolean }>(
      `SELECT ${partOfferedSql('e')} AS offered FROM experiences e WHERE e.id = $1`, [await partOf(ref)],
    )).rows[0].offered;
  }

  it('asks the site about a part while its record is unread, and no longer once it is read', async () => {
    const admin = await adminId();
    expect(await siteSubs(admin)).toEqual(['contents']);
    expect(await partOffered(QUARRY.ref)).toBe(false);

    await setRecord(QUARRY.ref, "curation_state = 'verified', published_at = NOW()");

    expect(await siteSubs(admin)).not.toContain('contents');
    expect(await partOffered(QUARRY.ref)).toBe(true);
  });

  it('shows a part by its record: withdrawn it still is, judged former or turned down it is not', async () => {
    await setRecord(QUARRY.ref, "curation_state = 'verified', published_at = NOW()");
    expect(await partOffered(QUARRY.ref)).toBe(true);

    // Written on the record alone. A withdrawal waits for a curator (ADR-0216).
    await setRecord(QUARRY.ref, 'missing_since = NOW()');
    expect(await partOffered(QUARRY.ref)).toBe(true);

    const quarry = await recordIds('r.source_id = $1 AND r.whole_id = $2 AND r.external_id = $3', [COMPONENTS_SOURCE, SITE, QUARRY.ref]);
    await setListed(quarry, 'former');
    expect(await partOffered(QUARRY.ref)).toBe(false);

    await setListed(quarry, 'present');
    await setRecord(QUARRY.ref, "missing_since = NULL, admission = 'refused'");
    expect(await partOffered(QUARRY.ref)).toBe(false);
  });

  it("shows a part a curator's word alone keeps in the site", async () => {
    // A curator's word makes the quarry a part, and the list's record goes.
    const quarry = await partOf(QUARRY.ref);
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curation_state, published_at)
       VALUES ($1, $2, 11, 'curator-9690-1', 'admitted', 'verified', NOW())`,
      [quarry, SITE],
    );
    await pool.query('DELETE FROM source_records WHERE source_id = $1 AND whole_id = $2 AND experience_id = $3',
      [COMPONENTS_SOURCE, SITE, quarry]);

    expect((await pool.query<{ offered: boolean }>(
      `SELECT ${partOfferedSql('e')} AS offered FROM experiences e WHERE e.id = $1`, [quarry],
    )).rows[0].offered).toBe(true);
  });
});
