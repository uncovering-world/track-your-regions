import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { queryQueueKeys } from './reviewQueueKeys.js';
import { queryQueueMap, queryQueueMapNames } from './reviewQueueMapController.js';
import { getReviewQueue } from './reviewQueueController.js';
import { answerAdmissionUnderLock, answerStateUnderLock } from './lifecycleController.js';
import { reviewQueueQuerySchema } from '../../types/index.js';

/**
 * The review queue asks a waiting question of every membership of a place
 * (#1264), executed against PostgreSQL.
 *
 * The fixture is the Capitoline Museums as Epic #755 will leave them: a place
 * readers already see as an art museum, and an Archaeology membership a gated
 * run has just brought and nobody has passed. Before #1264 the queue joined the
 * membership the place's first source brought, so that arrival was asked about
 * nowhere. Ids are the fixture's own, deleted before and after.
 */

const PLACE = 9600;
const NAME = 'Capitoline Museums (queue fixture)';
const QID = 'Q9600001';
const ADMIN_UUID = '00000000-0000-4000-8000-000000009600';
const CURATOR_UUID = '00000000-0000-4000-8000-000000009601';

let adminId = 0;
let curatorId = 0;
let archaeologySource = 0;
let artSource = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1', [PLACE]);
  await pool.query(
    `DELETE FROM curator_assignments WHERE assigned_by IN (SELECT id FROM users WHERE uuid = ANY($1::text[]))`,
    [[ADMIN_UUID, CURATOR_UUID]],
  );
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[ADMIN_UUID, CURATOR_UUID]]);
}

async function sourceId(name: string): Promise<number> {
  const result = await pool.query<{ id: number }>('SELECT id FROM experience_sources WHERE name = $1', [name]);
  return result.rows[0].id;
}

beforeEach(async () => {
  await clear();
  archaeologySource = await sourceId('Archaeology');
  artSource = await sourceId('Art Museums');
  const users = await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin'), ($2, 'A curator', 'curator')
     RETURNING id`,
    [ADMIN_UUID, CURATOR_UUID],
  );
  [adminId, curatorId] = users.rows.map(row => row.id);
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, $2, ST_SetSRID(ST_MakePoint(12.48278, 41.89306), 4326))`,
    [PLACE, NAME],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, v.state, CASE WHEN v.state = 'auto' THEN NOW() END
       FROM (VALUES ('Art Museums', 'auto'), ('Archaeology', 'pending')) AS v(source, state)
       JOIN experience_sources s ON s.name = v.source`,
    [PLACE, QID],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const filters = (over: Record<string, unknown> = {}) => ({ q: NAME, sort: 'date' as const, limit: 25, ...over });

async function membershipOf(source: number): Promise<number> {
  const result = await pool.query<{ id: number }>(
    'SELECT id FROM source_records WHERE experience_id = $1 AND source_id = $2', [PLACE, source],
  );
  return result.rows[0].id;
}

/** The fixture's curator, given one source's scope. */
async function assignSource(source: number): Promise<void> {
  await pool.query(
    `INSERT INTO curator_assignments (user_id, scope_type, source_id, assigned_by) VALUES ($1, 'source', $2, $3)`,
    [curatorId, source, adminId],
  );
}

describe('a waiting question of each membership (#1264)', () => {
  it('asks about the arrival a second kind brought, whichever source brought the place', async () => {
    const { keys, facets } = await queryQueueKeys({ userId: adminId, isAdmin: true, filters: filters() });

    expect(keys).toEqual([expect.objectContaining({ kind: 'waiting', id: PLACE, subs: ['arrival'] })]);
    // Counted under the source that asks, not the one that brought the place.
    const counted = Object.fromEntries(facets.source.map(source => [source.id, source.count]));
    expect(counted[archaeologySource]).toBe(1);
    expect(counted[artSource]).toBe(0);
  });

  it('finds it under the source that asks, and not under the one that does not', async () => {
    const archaeology = await queryQueueKeys({
      userId: adminId, isAdmin: true, filters: filters({ sourceIds: [archaeologySource] }),
    });
    const art = await queryQueueKeys({ userId: adminId, isAdmin: true, filters: filters({ sourceIds: [artSource] }) });

    expect(archaeology.total).toBe(1);
    expect(art.total).toBe(0);
  });

  it('puts it in the scope of a curator who holds the source that asks', async () => {
    await assignSource(artSource);
    const artCurator = await queryQueueKeys({ userId: curatorId, isAdmin: false, filters: filters() });
    expect(artCurator.total).toBe(0);

    await assignSource(archaeologySource);
    const archaeologyCurator = await queryQueueKeys({ userId: curatorId, isAdmin: false, filters: filters() });
    expect(archaeologyCurator.total).toBe(1);
  });

  it('draws it on the map at the place, under the chips and the scope the list reads (#2477)', async () => {
    const map = await queryQueueMap({ userId: adminId, isAdmin: true, selection: { q: NAME } });
    // One marker for the place, at the place, asking its arrival.
    expect(map).toEqual({
      places: [{
        placeId: PLACE, lon: 12.48278, lat: 41.89306, questions: [{ kind: 'waiting', subs: ['arrival'] }],
      }],
      unplaced: 0,
    });

    const heldOnly = await queryQueueMap({ userId: adminId, isAdmin: true, selection: { q: NAME, kinds: ['held'] } });
    expect(heldOnly.places).toEqual([]);

    // A region chip reaches the statement, which Postgres runs: the fixture's place is in no region.
    const unplacedRegion = await queryQueueMap({ userId: adminId, isAdmin: true, selection: { q: NAME, regionId: 'none', runId: 1 } });
    expect(unplacedRegion.places.map((p) => p.placeId)).toEqual([]);
    const inRegion = await queryQueueMap({ userId: adminId, isAdmin: true, selection: { q: NAME, regionId: 2147483000 } });
    expect(inRegion).toEqual({ places: [], unplaced: 0 });
    const regionOnly = await queryQueueMap({ userId: adminId, isAdmin: true, selection: { regionId: 2147483000 } });
    expect(regionOnly.places).toEqual([]);

    // A curator of Archaeology alone is asked the arrival.
    await pool.query(
      `INSERT INTO curator_assignments (user_id, scope_type, source_id, assigned_by) VALUES ($1, 'source', $2, $3)`,
      [curatorId, archaeologySource, adminId],
    );
    const curator = await queryQueueMap({ userId: curatorId, isAdmin: false, selection: { q: NAME } });
    expect(curator.places.map(place => place.questions)).toEqual([[{ kind: 'waiting', subs: ['arrival'] }]]);
  });

  it('names the unpassed place to a curator whose scope holds its question, and to no other (#2501)', async () => {
    const named = { names: [{ placeId: PLACE, name: NAME }] };
    // An id naming no place is left out, as the place is below for a curator it is not in scope of.
    expect(await queryQueueMapNames({ userId: adminId, isAdmin: true, ids: [PLACE, 2147483000] })).toEqual(named);

    // The place's one open question is the Archaeology arrival nobody has passed. A curator with
    // no scope, then one of Art Museums alone, is not asked it, and is not told the place's name.
    expect(await queryQueueMapNames({ userId: curatorId, isAdmin: false, ids: [PLACE] })).toEqual({ names: [] });
    await assignSource(artSource);
    expect(await queryQueueMapNames({ userId: curatorId, isAdmin: false, ids: [PLACE] })).toEqual({ names: [] });

    await assignSource(archaeologySource);
    expect(await queryQueueMapNames({ userId: curatorId, isAdmin: false, ids: [PLACE] })).toEqual(named);
  });

  it("draws the arrival as the Archaeology membership's", async () => {
    const queue = await getReviewQueue({
      query: reviewQueueQuerySchema.parse({ q: NAME }),
      caller: { id: adminId, role: 'admin' } as Express.User,
    });

    // Readers already see the place as an art museum, which the card says
    // rather than that nobody can see it.
    expect(queue.arrivals).toEqual([
      expect.objectContaining({ id: PLACE, kind_name: 'Archaeology', seen_in: ['Art Museums'] }),
    ]);
    const membership = await membershipOf(archaeologySource);
    expect(queue.arrivals[0].membership_id).toBe(membership);
  });
});

describe('a refusal of each membership (#1264)', () => {
  /** The Archaeology rule refuses the museums, which readers see as an art museum. */
  async function refuseArchaeology(): Promise<number> {
    const archaeology = await membershipOf(archaeologySource);
    await pool.query(
      `UPDATE source_records SET admission = 'refused', admission_code = 'not-this-kind'
        WHERE id = $1`,
      [archaeology],
    );
    return archaeology;
  }

  /** A batch's confirmation of the refusal, which pins nothing: the log holds the answer (ADR-0067). */
  async function confirmedByABatch(membershipId: number): Promise<void> {
    await pool.query(
      `INSERT INTO experience_curation_log (experience_id, curator_id, action, record_id, kind_id)
       SELECT m.experience_id, $2, 'admission_confirmed', m.id, m.kind_id FROM source_records m WHERE m.id = $1`,
      [membershipId, adminId],
    );
  }

  it('asks nothing while readers see the place as an art museum (#1838)', async () => {
    await refuseArchaeology();

    const archaeologyKeys = await queryQueueKeys({
      userId: adminId, isAdmin: true, filters: filters({ sourceIds: [archaeologySource] }),
    });
    expect(archaeologyKeys.total).toBe(0);
    const queue = await getReviewQueue({
      query: reviewQueueQuerySchema.parse({ q: NAME }),
      caller: { id: adminId, role: 'admin' } as Express.User,
    });
    expect(queue.refused).toEqual([]);
    expect(queue.keptOut).toEqual([]);
  });

  it('asks it under the kind whose rule refused once no other kind offers the place', async () => {
    const archaeology = await refuseArchaeology();
    await pool.query(
      `UPDATE source_records SET admission = 'refused', admission_code = 'not-a-museum-class' WHERE id = $1`,
      [await membershipOf(artSource)],
    );

    const archaeologyKeys = await queryQueueKeys({
      userId: adminId, isAdmin: true, filters: filters({ sourceIds: [archaeologySource] }),
    });
    expect(archaeologyKeys.keys).toEqual([expect.objectContaining({ kind: 'refused', id: PLACE })]);

    const queue = await getReviewQueue({
      query: reviewQueueQuerySchema.parse({ q: NAME }),
      caller: { id: adminId, role: 'admin' } as Express.User,
    });
    expect(queue.refused).toEqual(expect.arrayContaining([expect.objectContaining({
      id: PLACE, membership_id: archaeology, kind_name: 'Archaeology',
    })]));
  });

  it('keeps a confirmed refusal in the kept-out list under its own kind', async () => {
    const archaeology = await refuseArchaeology();
    await confirmedByABatch(archaeology);

    const queue = await getReviewQueue({
      query: reviewQueueQuerySchema.parse({ q: NAME }),
      caller: { id: adminId, role: 'admin' } as Express.User,
    });

    expect(queue.refused).toEqual([]);
    expect(queue.keptOut).toEqual([expect.objectContaining({
      id: PLACE, membership_id: archaeology, kind_name: 'Archaeology', seen_in: ['Art Museums'],
    })]);
  });

  it('dates and notes each kept-out kind by its own answer', async () => {
    // Both kinds' rules refused the place, and a curator kept it out of each
    // with a different note: neither card may show the other's.
    const archaeology = await refuseArchaeology();
    const art = await membershipOf(artSource);
    await pool.query(
      `UPDATE source_records SET admission = 'refused', admission_code = 'painting-share'
        WHERE id = $1`,
      [art],
    );
    for (const [membershipId, note] of [[archaeology, 'no excavated holdings'], [art, 'antiquities only']] as const) {
      const outcome = await answerAdmissionUnderLock(PLACE, adminId, null, { decision: 'confirm', note, membershipId });
      expect(outcome.refusal).toBeUndefined();
    }

    const queue = await getReviewQueue({
      query: reviewQueueQuerySchema.parse({ q: NAME }),
      caller: { id: adminId, role: 'admin' } as Express.User,
    });

    const noteOf = Object.fromEntries(queue.keptOut.map(item => [item.membership_id, item.answer_note]));
    expect(noteOf).toEqual({ [archaeology]: 'no excavated holdings', [art]: 'antiquities only' });
  });

  it("carries what the system recorded about a kept-out answer apart from the curator's words (#2195)", async () => {
    // A script released the unread batch answer's pin (ADR-0096) and recorded how:
    // its sentence is the system's, never the curator's note.
    const archaeology = await refuseArchaeology();
    await pool.query(
      `INSERT INTO experience_curation_log (experience_id, curator_id, action, record_id, kind_id, details)
       SELECT $1, $2, 'admission_pin_released', m.id, m.kind_id, $4 FROM source_records m WHERE m.id = $3`,
      [PLACE, adminId, archaeology, JSON.stringify({
        systemNote: 'released when the batch answer of 14 September 2026 was read',
      })],
    );

    const queue = await getReviewQueue({
      query: reviewQueueQuerySchema.parse({ q: NAME }),
      caller: { id: adminId, role: 'admin' } as Express.User,
    });

    expect(queue.keptOut).toEqual([expect.objectContaining({
      membership_id: archaeology, answer_note: null,
      answer_system_note: 'released when the batch answer of 14 September 2026 was read',
    })]);
  });
});

describe('a kind whose source stopped listing the place (#1264)', () => {
  /** Archaeology passed, and its source no longer lists the museums; the art-museum source still does. */
  async function archaeologyDropped(): Promise<number> {
    const archaeology = await membershipOf(archaeologySource);
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified', published_at = NOW(),
              missing_since = NOW() WHERE id = $1`,
      [archaeology],
    );
    return archaeology;
  }

  const queueFor = () => getReviewQueue({
    query: reviewQueueQuerySchema.parse({ q: NAME }),
    caller: { id: adminId, role: 'admin' } as Express.User,
  });

  it('asks it of that kind, saying where readers still see the place', async () => {
    const archaeology = await archaeologyDropped();

    const keys = await queryQueueKeys({
      userId: adminId, isAdmin: true, filters: filters({ sourceIds: [archaeologySource] }),
    });
    expect(keys.keys).toEqual([expect.objectContaining({ kind: 'missing', id: PLACE })]);
    const place = await pool.query('SELECT missing_since FROM experiences WHERE id = $1', [PLACE]);
    expect(place.rows[0].missing_since).toBeNull();

    const queue = await queueFor();
    expect(queue.missing).toEqual([expect.objectContaining({
      id: PLACE, membership_id: archaeology, kind_name: 'Archaeology', seen_in: ['Art Museums'], list_kept_outside: false,
    })]);
  });

  it('takes the place out of that kind, and only that kind, on "no longer this kind"', async () => {
    const archaeology = await archaeologyDropped();
    const expected = { membership: 'present' as const, gone: false as const, flagged: true };

    const outcome = await answerStateUnderLock(PLACE, adminId, null, {
      membership: 'former', note: 'reclassified as a museum building', expected, membershipId: archaeology,
    });

    expect(outcome.refusal).toBeUndefined();
    const rows = await pool.query<{ id: number; admission: string; source_membership: string; missing_since: Date | null }>(
      'SELECT id, admission, source_membership, missing_since FROM source_records WHERE experience_id = $1',
      [PLACE],
    );
    const byId = Object.fromEntries(rows.rows.map(row => [row.id, row]));
    // Refused rather than ended: the kept-out list can take a refusal back, and
    // the record's listing stays as the source last gave it. The flag stays:
    // the source still does not list the place.
    expect(byId[archaeology]).toMatchObject({ admission: 'refused', source_membership: 'present' });
    expect(byId[archaeology].missing_since).not.toBeNull();
    expect(byId[await membershipOf(artSource)]).toMatchObject({ admission: 'admitted', source_membership: 'present' });

    const queue = await queueFor();
    expect(queue.missing).toEqual([]);
    expect(queue.keptOut).toEqual([expect.objectContaining({
      membership_id: archaeology, answer_note: 'reclassified as a museum building',
    })]);
  });

  it('keeps it in the kind on a false alarm', async () => {
    const archaeology = await archaeologyDropped();

    const outcome = await answerStateUnderLock(PLACE, adminId, null, {
      membership: 'present', expected: { membership: 'present', flagged: true }, membershipId: archaeology,
    });

    expect(outcome.refusal).toBeUndefined();
    const row = await pool.query(
      'SELECT admission, missing_since FROM source_records WHERE id = $1', [archaeology],
    );
    expect(row.rows[0]).toMatchObject({ admission: 'admitted', missing_since: null });
  });

  it('keeps a delisted World Heritage Site, marked former, in its kind', async () => {
    const heritage = await sourceId('UNESCO World Heritage Sites');
    const added = await pool.query<{ id: number }>(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state,
              published_at, missing_since)
       SELECT $1, s.kind_id, s.id, '9600', 'verified', NOW(), NOW() FROM experience_sources s WHERE s.id = $2
       RETURNING id`,
      [PLACE, heritage],
    );
    const membershipId = added.rows[0].id;
    const queue = await queueFor();
    expect(queue.missing).toEqual([expect.objectContaining({ membership_id: membershipId, list_kept_outside: true })]);

    const outcome = await answerStateUnderLock(PLACE, adminId, null, {
      membership: 'former', expected: { membership: 'present', flagged: true }, membershipId,
      listingEnded: { year: 2021, month: 7, day: 21 },
    });

    expect(outcome.refusal).toBeUndefined();
    const row = await pool.query(
      'SELECT admission, source_membership FROM source_records WHERE id = $1', [membershipId],
    );
    expect(row.rows[0]).toEqual({ admission: 'admitted', source_membership: 'former' });
    // Written as its listing, ended on the day the curator chose, which the
    // schema derives the column from (#2648): Liverpool's 21 July 2021.
    const listing = await pool.query(
      `SELECT ended, until_year, until_month, until_day, ending, decided_by FROM record_listings WHERE record_id = $1`, [membershipId],
    );
    expect(listing.rows).toEqual([{ ended: true, until_year: 2021, until_month: 7, until_day: 21, ending: 'delisted', decided_by: adminId }]);
  });

  it('keeps the flag of a delisted World Heritage Site through a false alarm on the place', async () => {
    // Liverpool answered delisted keeps its flag, since no run flags a former
    // record again; then every other source seemed to drop the place, and the
    // place's card was answered as a false alarm.
    const heritage = await sourceId('UNESCO World Heritage Sites');
    const membershipId = (await pool.query<{ id: number }>(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state,
              published_at, missing_since)
       SELECT $1, s.kind_id, s.id, '9600', 'verified', NOW(), NOW() FROM experience_sources s WHERE s.id = $2
       RETURNING id`,
      [PLACE, heritage],
    )).rows[0].id;
    await answerStateUnderLock(PLACE, adminId, null, {
      membership: 'former', expected: { membership: 'present', flagged: true }, membershipId,
      listingEnded: { year: 2021, month: 7, day: 21 },
    });
    await pool.query('UPDATE source_records SET missing_since = NOW() WHERE experience_id = $1 AND id <> $2', [PLACE, membershipId]);
    const place = await pool.query('SELECT missing_since FROM experiences WHERE id = $1', [PLACE]);
    expect(place.rows[0].missing_since).not.toBeNull();

    const outcome = await answerStateUnderLock(PLACE, adminId, null, {
      membership: 'present', expected: { membership: 'present', flagged: true },
    });

    expect(outcome.refusal).toBeUndefined();
    const rows = await pool.query<{ id: number; source_membership: string; flagged: boolean }>(
      'SELECT id, source_membership, missing_since IS NOT NULL AS flagged FROM source_records WHERE experience_id = $1 ORDER BY id',
      [PLACE],
    );
    const byId = Object.fromEntries(rows.rows.map((row) => [row.id, row]));
    expect(byId[membershipId]).toMatchObject({ source_membership: 'former', flagged: true });
    const others = rows.rows.filter((row) => row.id !== membershipId);
    expect(others.length).toBeGreaterThan(0);
    expect(others.every((row) => !row.flagged)).toBe(true);
  });

  it('asks the place itself once the last source drops it too', async () => {
    // Archaeology answered "no longer this kind"; then the art-museum source
    // stops listing the museums as well. Whether they still stand is now the
    // place's own question, not a kind's.
    const archaeology = await archaeologyDropped();
    await answerStateUnderLock(PLACE, adminId, null, {
      membership: 'former', expected: { membership: 'present', flagged: true }, membershipId: archaeology,
    });
    await pool.query('UPDATE source_records SET missing_since = NOW() WHERE id = $1', [await membershipOf(artSource)]);

    const place = await pool.query('SELECT missing_since FROM experiences WHERE id = $1', [PLACE]);
    expect(place.rows[0].missing_since).not.toBeNull();
    const queue = await queueFor();
    expect(queue.missing).toEqual([expect.objectContaining({ id: PLACE })]);
    expect(queue.missing[0].membership_id).toBeUndefined();
  });

  it('leaves a kind\'s question to the place once every source has dropped it', async () => {
    const archaeology = await archaeologyDropped();
    await pool.query('UPDATE source_records SET missing_since = NOW() WHERE id = $1', [await membershipOf(artSource)]);

    const outcome = await answerStateUnderLock(PLACE, adminId, null, {
      membership: 'former', expected: { membership: 'present', flagged: true }, membershipId: archaeology,
    });

    expect(outcome.refusal).toMatchObject({ status: 409 });
  });

  it('keeps a kind answered former when the place\'s own question turns out a false alarm', async () => {
    // Archaeology answered "no longer this kind", which kept it out of the
    // kind; then every source seemed to drop the place, and the place's card
    // was answered as a false alarm. The Archaeology answer stands.
    const archaeology = await archaeologyDropped();
    await answerStateUnderLock(PLACE, adminId, null, {
      membership: 'former', expected: { membership: 'present', flagged: true }, membershipId: archaeology,
    });
    const art = await membershipOf(artSource);
    await pool.query('UPDATE source_records SET missing_since = NOW() WHERE id = $1', [art]);

    const outcome = await answerStateUnderLock(PLACE, adminId, null, {
      membership: 'present', expected: { membership: 'present', flagged: true },
    });

    expect(outcome.refusal).toBeUndefined();
    const rows = await pool.query<{ id: number; admission: string }>(
      'SELECT id, admission FROM source_records WHERE experience_id = $1', [PLACE],
    );
    const admission = Object.fromEntries(rows.rows.map(row => [row.id, row.admission]));
    expect(admission).toEqual({ [archaeology]: 'refused', [art]: 'admitted' });
  });
});
