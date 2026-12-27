import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { getCurationActivity, getCuratorActivity } from './curationActivityController.js';
import { getCurationLog } from '../experience/curationLogController.js';

/**
 * The curation log read across curators and filtered (#611), against PostgreSQL.
 *
 * Japan holds Kyoto in a fixture world view; Kinkaku-ji sits in Kyoto, Itsukushima
 * Shrine in Japan itself, and Cologne Cathedral in neither. An admin with no
 * assignment row and a former curator, whose scope was revoked, act on them, and
 * the catalogue merges one place on its own. Every act is dated in 2001, and every read is bounded to 2001, so rows
 * other specs leave in the log never enter the answer.
 */

const WORLD_VIEW = 9711;
const JAPAN = 97110;
const KYOTO = 97111;
const KINKAKU = 9711;
const ITSUKUSHIMA = 9712;
const COLOGNE = 9713;
const ADMIN_UUID = '00000000-0000-4000-8000-000000009711';
const CURATOR_UUID = '00000000-0000-4000-8000-000000009712';
const YEAR = { since: '2001-01-01T00:00:00Z', before: '2002-01-01T00:00:00Z' };

let admin = 0;
let curator = 0;
const logIds: Record<string, number> = {};

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[KINKAKU, ITSUKUSHIMA, COLOGNE]]);
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[ADMIN_UUID, CURATOR_UUID]]);
  await pool.query('DELETE FROM regions WHERE world_view_id = $1', [WORLD_VIEW]);
  await pool.query('DELETE FROM world_views WHERE id = $1', [WORLD_VIEW]);
}

async function act(
  name: string, experienceId: number, curatorId: number | null, action: string, at: string,
  regionId: number | null = null, batchId: string | null = null, kindId: number | null = null,
) {
  const row = await pool.query<{ id: number }>(
    `INSERT INTO experience_curation_log (experience_id, curator_id, actor, action, region_id, created_at, batch_id, kind_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [experienceId, curatorId, curatorId === null ? 'catalogue' : 'curator', action, regionId, at, batchId, kindId],
  );
  logIds[name] = row.rows[0].id;
}

beforeEach(async () => {
  await clear();
  await pool.query(`INSERT INTO world_views (id, name, is_default, tile_version) VALUES ($1, 'Activity fixture', false, 0)`, [WORLD_VIEW]);
  await pool.query(`INSERT INTO regions (id, world_view_id, name) VALUES ($1, $2, 'Japan (activity fixture)')`, [JAPAN, WORLD_VIEW]);
  await pool.query(
    `INSERT INTO regions (id, world_view_id, name, parent_region_id) VALUES ($1, $2, 'Kyoto (activity fixture)', $3)`,
    [KYOTO, WORLD_VIEW, JAPAN],
  );
  for (const [id, name, lon, lat] of [
    [KINKAKU, 'Kinkaku-ji', 135.7292, 35.0394], [ITSUKUSHIMA, 'Itsukushima Shrine', 132.3196, 34.2959],
    [COLOGNE, 'Cologne Cathedral', 6.9583, 50.9413],
  ] as const) {
    await pool.query(
      `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))`,
      [id, `${name} (activity fixture)`, lon, lat],
    );
  }
  await pool.query(
    `INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'auto'), ($3, $4, 'auto')`,
    [KINKAKU, KYOTO, ITSUKUSHIMA, JAPAN],
  );
  admin = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id`, [ADMIN_UUID],
  )).rows[0].id;
  curator = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'user') RETURNING id`, [CURATOR_UUID],
  )).rows[0].id;
  await act('published', KINKAKU, admin, 'published', '2001-10-01T09:00:00Z');
  await act('edited', ITSUKUSHIMA, curator, 'edited', '2001-10-05T09:00:00Z');
  await act('merged', COLOGNE, null, 'merged', '2001-10-06T09:00:00Z');
  // Two acts one batch wrote in the same instant: the later id is the newer.
  await act('added', COLOGNE, curator, 'added_to_region', '2001-10-07T09:00:00Z', KYOTO);
  await act('publishedToo', COLOGNE, admin, 'published', '2001-10-07T09:00:00Z');
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const feed = (over: Record<string, unknown> = {}) => getCurationActivity({
  query: { limit: 50, offset: 0, ...YEAR, ...over },
});
const named = (answer: { activity: Array<{ id: number }> }) =>
  answer.activity.map(entry => Object.keys(logIds).find(name => logIds[name] === entry.id));

describe('the curation activity feed (#611)', () => {
  it('lists every curator\'s acts and the catalogue\'s own merges, newest first, with who acted', async () => {
    const answer = await feed();
    expect(named(answer)).toEqual(['publishedToo', 'added', 'merged', 'edited', 'published']);
    expect(answer.total).toBe(5);
    expect(answer.activity[0]).toMatchObject({ curator_id: admin, curator_name: 'An admin', experience_id: COLOGNE });
    expect(answer.activity[2]).toMatchObject({ action: 'merged', curator_id: null, curator_name: null });
    expect(answer.activity[1]).toMatchObject({ region_id: KYOTO, region_name: 'Kyoto (activity fixture)' });
  });

  it("leaves a run's own refusal out, one migration 275 restated without its run too (#2650)", async () => {
    const run = (await pool.query<{ id: number }>(
      `INSERT INTO experience_sync_logs (source_id, status, completed_at, mode)
       SELECT s.id, 'success', NOW(), 'live' FROM experience_sources s WHERE s.name = 'Archaeology' RETURNING id`,
    )).rows[0].id;
    try {
      await pool.query(
        `WITH record AS (
           INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, admission_code)
           SELECT $1, s.kind_id, s.id, 'Q97130013', 'refused', 'below-world-bars'
             FROM experience_sources s WHERE s.name = 'Archaeology' RETURNING id, kind_id)
         INSERT INTO experience_curation_log (experience_id, actor, action, record_id, kind_id, sync_log_id, created_at)
         SELECT $1, 'catalogue', 'admission_changed', record.id, record.kind_id, run.id, '2001-10-08T09:00:00Z'
           FROM record, (VALUES ($2::int), (NULL)) AS run(id)`,
        [COLOGNE, run],
      );
      const answer = await feed();
      expect(named(answer)).toEqual(['publishedToo', 'added', 'merged', 'edited', 'published']);
      expect(answer.total).toBe(5);
    } finally {
      await pool.query('DELETE FROM experiences WHERE id = $1', [COLOGNE]);
      await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [run]);
    }
  });

  it('names everyone who has acted, a curator whose scope was revoked included', async () => {
    const answer = await feed();
    expect(answer.curators).toEqual(expect.arrayContaining([
      { id: admin, name: 'An admin' }, { id: curator, name: 'A curator' },
    ]));
  });

  it('narrows to one curator, an admin with no assignment row among them', async () => {
    const answer = await feed({ curatorId: admin });
    expect(named(answer)).toEqual(['publishedToo', 'published']);
    expect(answer.total).toBe(2);
  });

  it('narrows to one action', async () => {
    expect(named(await feed({ action: 'published' }))).toEqual(['publishedToo', 'published']);
  });

  it('keeps the acts on places in a region or below it, and the acts naming such a region', async () => {
    expect(named(await feed({ regionId: JAPAN }))).toEqual(['added', 'edited', 'published']);
    expect(named(await feed({ regionId: KYOTO }))).toEqual(['added', 'published']);
  });

  it('keeps the acts from `since` up to, not including, `before`', async () => {
    const answer = await feed({ since: '2001-10-05T09:00:00Z', before: '2001-10-07T09:00:00Z' });
    expect(named(answer)).toEqual(['merged', 'edited']);
    expect(answer.total).toBe(2);
  });

  it('composes the filters with each other and with the page', async () => {
    const page = await feed({ curatorId: curator, regionId: JAPAN, limit: 1, offset: 1 });
    expect(named(page)).toEqual(['edited']);
    expect(page).toMatchObject({ total: 2, limit: 1, offset: 1 });
  });

  it('keeps the acts on a place whose name holds the search, a LIKE character searched for itself', async () => {
    expect(named(await feed({ q: 'kinkaku' }))).toEqual(['published']);
    expect(named(await feed({ q: '100%' }))).toEqual([]);
  });

  it("carries the reason a curator picked, and keeps only the acts they gave one for when asked (#959)", async () => {
    const said = async (name: string, action: string, code: string | null, details: object, curatorId: number | null = curator) => {
      await act(name, KINKAKU, curatorId, action, '2001-12-01T09:00:00Z');
      await pool.query('UPDATE experience_curation_log SET reason_code = $2, details = $3 WHERE id = $1', [logIds[name], code, JSON.stringify(details)]);
    };
    await said('picked', 'kept_out', 'not-worth-a-visit', { note: null });
    await said('wrote', 'edited', null, { note: 'The sign at the gate says so' });
    await said('rejected', 'rejected', null, { reason: 'It stands in Nara' });
    await said('blank', 'edited', null, { note: ' \n\t ' });
    await said('ruled', 'admission_confirmed', null, { reason: 'no temple class' });
    await said('mergedAlone', 'merged', null, { reason: 'equal_wikidata_item' }, null);
    const answer = await feed({ withWords: 'true' });
    expect(named(answer)).toEqual(['rejected', 'wrote', 'picked']);
    expect(answer.total).toBe(3);
    expect(answer.activity.map(entry => entry.reason_code)).toEqual([null, null, 'not-worth-a-visit']);
    expect((await feed({ withWords: 'false' })).total).toBe(11);
  });

  it('reads the acts of one click as one entry with its count, first names and kind, and counts every place of it (#957)', async () => {
    const PUT_BACK = '0f9b6a52-9711-4d2e-8a3c-000000000001';
    for (const [i, place] of [KINKAKU, ITSUKUSHIMA, COLOGNE].entries()) {
      await act(`batch${i}`, place, admin, 'admission_overridden', `2001-11-02T05:15:5${i}Z`, null, PUT_BACK, 4);
    }
    const answer = await feed({ since: '2001-11-01T00:00:00Z' });
    expect(named(answer)).toEqual(['batch2']);
    expect(answer.activity[0]).toMatchObject({ action: 'admission_overridden', kind_id: 4 });
    expect(answer.activity[0].batch).toEqual({ id: PUT_BACK, count: 3, names: [
      'Cologne Cathedral (activity fixture)', 'Itsukushima Shrine (activity fixture)', 'Kinkaku-ji (activity fixture)',
    ] });
    expect(answer.total).toBe(1);
    expect(answer.counts.againstTheRule).toBe(3);
    // Its own acts, read by its id, are an entry each.
    const opened = await feed({ batchId: PUT_BACK });
    expect(named(opened)).toEqual(['batch2', 'batch1', 'batch0']);
    expect(opened.activity.every(entry => entry.batch === null)).toBe(true);
    // Under a region, the row counts the click's places there, and opens to those.
    const inJapan = await feed({ since: '2001-11-01T00:00:00Z', regionId: JAPAN });
    expect(inJapan.activity[0].batch).toMatchObject({ id: PUT_BACK, count: 2 });
    expect(named(await feed({ batchId: PUT_BACK, regionId: JAPAN }))).toEqual(['batch1', 'batch0']);
    // A place's History says the act was one of the click's, and a considered act says nothing.
    const history = await getCurationLog({ params: { id: KINKAKU }, caller: { id: admin, role: 'admin' } as Express.User });
    expect(history.find(entry => entry.id === logIds.batch0)?.batch).toEqual({ id: PUT_BACK, count: 3 });
    expect(history.find(entry => entry.id === logIds.published)?.batch).toBeNull();
  });

  it('names no kind on a batch whose acts span several, and folds each act of one click apart', async () => {
    const CLICK = '0f9b6a52-9711-4d2e-8a3c-000000000002';
    await act('towers', KINKAKU, admin, 'published', '2001-11-05T08:00:00Z', null, CLICK, 7);
    await act('bridges', ITSUKUSHIMA, admin, 'published', '2001-11-05T08:00:00Z', null, CLICK, 8);
    await act('putBack', COLOGNE, admin, 'admission_overridden', '2001-11-05T08:00:00Z', null, CLICK, 4);
    const answer = await feed({ since: '2001-11-05T00:00:00Z', before: '2001-11-06T00:00:00Z' });
    const published = answer.activity.find(entry => entry.action === 'published')!;
    expect(published).toMatchObject({ kind_id: null, kind_name: null, batch: { id: CLICK, count: 2 } });
    // Opened with its action, the row lists its own two places and not the put-back.
    expect(named(await feed({ batchId: CLICK, action: 'published' }))).toEqual(['bridges', 'towers']);
    // One place's act of the click reads as an act on one place.
    expect(answer.activity.find(entry => entry.action === 'admission_overridden')).toMatchObject({ batch: null, kind_id: 4 });
  });

  it('counts the places of a click, not its acts: a place refused in two kinds is put back once (#957)', async () => {
    const TWO_PLACES = '0f9b6a52-9711-4d2e-8a3c-000000000003';
    await act('kinkakuWorship', KINKAKU, admin, 'admission_overridden', '2001-11-07T08:00:00Z', null, TWO_PLACES, 4);
    await act('kinkakuTowers', KINKAKU, admin, 'admission_overridden', '2001-11-07T08:00:00Z', null, TWO_PLACES, 7);
    await act('itsukushima', ITSUKUSHIMA, admin, 'admission_overridden', '2001-11-07T08:00:00Z', null, TWO_PLACES, 4);
    const ONE_PLACE = '0f9b6a52-9711-4d2e-8a3c-000000000004';
    await act('cologneWorship', COLOGNE, admin, 'admission_overridden', '2001-11-08T08:00:00Z', null, ONE_PLACE, 4);
    await act('cologneTowers', COLOGNE, admin, 'admission_overridden', '2001-11-08T08:00:00Z', null, ONE_PLACE, 7);
    const answer = await feed({ since: '2001-11-07T00:00:00Z', before: '2001-11-09T00:00:00Z' });
    expect(answer.activity).toHaveLength(3);
    const twoPlaces = answer.activity.find(entry => entry.batch?.id === TWO_PLACES)!;
    expect(twoPlaces.batch).toMatchObject({ id: TWO_PLACES, count: 2 });
    expect([...twoPlaces.batch!.names].sort()).toEqual(['Itsukushima Shrine (activity fixture)', 'Kinkaku-ji (activity fixture)']);
    // One place put back in two kinds folds nothing: each act is an entry with its kind, as its History reads them.
    expect(answer.activity.filter(entry => entry.experience_id === COLOGNE).map(entry => [entry.kind_id, entry.batch]))
      .toEqual(expect.arrayContaining([[4, null], [7, null]]));
    const history = await getCurationLog({ params: { id: COLOGNE }, caller: { id: admin, role: 'admin' } as Express.User });
    expect(history.find(entry => entry.id === logIds.cologneWorship)?.batch).toBeNull();
    const kinkaku = await getCurationLog({ params: { id: KINKAKU }, caller: { id: admin, role: 'admin' } as Express.User });
    expect(kinkaku.find(entry => entry.id === logIds.kinkakuWorship)?.batch).toEqual({ id: TWO_PLACES, count: 2 });
  });

  it('never folds acts with no batch, however close together: six quick publications are six acts', async () => {
    for (let i = 0; i < 6; i += 1) {
      await act(`quick${i}`, KINKAKU, admin, 'published', `2001-11-03T12:00:0${i}Z`);
    }
    const answer = await feed({ since: '2001-11-03T00:00:00Z', before: '2001-11-04T00:00:00Z' });
    expect(answer.activity).toHaveLength(6);
    expect(answer.activity.every(entry => entry.batch === null)).toBe(true);
  });

  it('answers a page past the end, or a search that matches nothing, with no row and the counts still read', async () => {
    const past = await feed({ offset: 50 });
    expect(past.activity).toEqual([]);
    expect(past.total).toBe(5);
    expect(past.counts.published).toBe(2);
    const none = await feed({ q: 'Nowhere at all' });
    expect(none).toMatchObject({ activity: [], total: 0 });
    expect(none.counts).toEqual({ againstTheRule: 0, arrivalsTurnedAway: 0, keptOutAsTheRuleSaid: 0, editedByHand: 0, published: 0 });
  });

  it("counts the period's acts by what an auditor reads them for", async () => {
    await act('putBack', KINKAKU, curator, 'admission_overridden', '2001-12-01T09:00:00Z');
    await act('turnedAway', ITSUKUSHIMA, curator, 'arrival_refused', '2001-12-01T10:00:00Z');
    await act('upheld', COLOGNE, curator, 'admission_confirmed', '2001-12-01T11:00:00Z');
    // An arrival turned away is the gate's routine review, counted on its own line, not against the rule.
    expect((await feed()).counts).toEqual({
      againstTheRule: 1, arrivalsTurnedAway: 1, keptOutAsTheRuleSaid: 1, editedByHand: 1, published: 2,
    });
  });

  it('reads one curator\'s acts through the same filters', async () => {
    const answer = await getCuratorActivity({
      params: { userId: curator }, query: { limit: 50, offset: 0, ...YEAR, action: 'edited' },
    });
    expect(named(answer)).toEqual(['edited']);
    expect(answer.total).toBe(1);
  });
});
