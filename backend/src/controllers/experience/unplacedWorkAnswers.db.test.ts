/**
 * A curator's answer to where a famous work is shown (#1751, ADR-0345),
 * against PostgreSQL, and what a later run leaves of it. Ids are the fixture's
 * own, deleted before and after.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { lockExperience } from '../../db/experienceWriter.js';
import { inTransaction, pool } from '../../db/index.js';
import { writeUnplacedWorks } from '../../db/unplacedWorkWriter.js';
import { readPreviousPlacements } from '../../services/sync/museumSyncService.js';
import { reconcileLinks } from '../../services/sync/museum/linkWithdrawal.js';
import { writeLinkTimes } from '../../services/sync/museum/linkPeriodWrites.js';
import { answerUnplacedWorkRoute } from './unplacedWorkAnswers.js';

/** A source of the art museums' kind of its own: writing questions takes back every other one of their source. */
const SOURCE = 'Unplaced work answers test';
let MUSEUMS = 0;
const LIBRARY = 939720;
/** The place the library is merged into. */
const SURVIVOR = 939721;
const LIBRARY_ITEM = 'Q939720001';
const KELLS = 'Q939720002';
const CURATORS = ['kells-admin@example.test', 'kells-region@example.test'];
let admin: Express.User;
let regional: Express.User;

const clear = async () => {
  await pool.query('DELETE FROM unplaced_works WHERE item = $1', [KELLS]);
  await pool.query('DELETE FROM treasures WHERE external_id = $1', [KELLS]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [[LIBRARY, SURVIVOR]]);
  await pool.query('DELETE FROM users WHERE email = ANY($1)', [CURATORS]);
};
const clearSource = async () => {
  await pool.query('DELETE FROM experience_sync_logs WHERE source_id IN (SELECT id FROM experience_sources WHERE name = $1)', [SOURCE]);
  await pool.query('DELETE FROM experience_sources WHERE name = $1', [SOURCE]);
};
const user = async (email: string, role: string) => (await pool.query<Express.User>(
  `INSERT INTO users (uuid, email, display_name, role) VALUES (gen_random_uuid(), $1, 'Kells', $2) RETURNING id, uuid, role`, [email, role])).rows[0];
const answer = (body: { answer: 'shown_at' | 'nowhere' | 'not_one_object'; venue?: string }, caller = admin) =>
  answerUnplacedWorkRoute({ params: { item: KELLS }, body, caller });
const link = async () => (await pool.query(
  `SELECT t.name, t.is_iconic, t.metadata->'imageCredit'->>'license' AS license, et.curation_state, et.missing_since, p.evidence
     FROM treasures t JOIN experience_treasures et ON et.treasure_id = t.id
     LEFT JOIN experience_treasure_placements p ON p.link_id = et.id WHERE t.external_id = $1`, [KELLS])).rows;

beforeAll(async () => {
  await clear();
  await clearSource();
  MUSEUMS = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sources (name, kind_id, id_scheme)
     SELECT $1, kind_id, 'wikidata' FROM experience_sources WHERE name = 'Art Museums' RETURNING id`, [SOURCE])).rows[0].id;
});
beforeEach(async () => {
  await clear();
  admin = await user(CURATORS[0], 'admin');
  regional = await user(CURATORS[1], 'curator');
  await pool.query(
    `INSERT INTO experiences (id, name, location) SELECT i, 'Old Library', ST_SetSRID(ST_MakePoint(-6.2567, 53.3439), 4326) FROM unnest($1::int[]) i`,
    [[LIBRARY, SURVIVOR]]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'verified', NOW() FROM experience_sources s WHERE s.id = $3`, [LIBRARY, LIBRARY_ITEM, MUSEUMS]);
  await writeUnplacedWorks(pool, MUSEUMS, null, [{
    item: KELLS, name: 'Book of Kells', type: 'illuminated manuscript', makers: [], sitelinks: 53, statedAt: [],
    imageUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/KellsFol032vChristEnthroned.jpg',
    imageCredit: { author: null, license: 'Public domain', licenseUrl: null, detailsUrl: null },
  }]);
});
afterAll(async () => {
  await clear();
  await clearSource();
  await pool.end();
});

describe('where a famous work is shown', () => {
  it('hangs the work at the place its item names, in the curator\'s name, and asks no more', async () => {
    expect(await answer({ answer: 'shown_at', venue: LIBRARY_ITEM }))
      .toEqual({ item: KELLS, answer: 'shown_at', placeId: LIBRARY, placeName: 'Old Library' });
    expect(await link()).toEqual([{
      name: 'Book of Kells', is_iconic: true, license: 'Public domain', curation_state: 'verified', missing_since: null, evidence: 'curator',
    }]);
    const { rows } = await pool.query('SELECT action, curator_id FROM experience_curation_log WHERE experience_id = $1', [LIBRARY]);
    expect(rows).toEqual([{ action: 'work_placed', curator_id: admin.id }]);
    await expect(answer({ answer: 'nowhere' })).rejects.toThrow('no longer asked about');
  });

  it('stays through a run that places the work nowhere', async () => {
    await answer({ answer: 'shown_at', venue: LIBRARY_ITEM });
    const delta = await reconcileLinks(LIBRARY, { sourceId: MUSEUMS, offered: [], placedElsewhere: [], withdraw: true });
    expect(delta.withdrawn).toEqual([]);
    expect(await link()).toMatchObject([{ missing_since: null, evidence: 'curator' }]);
  });

  // 1950: the source has since read another year than the link's own.
  it.each([1953, 1950])('is here again where its source knows it as gone since %i, and the time it left is kept', async (read) => {
    await pool.query(
      `WITH work AS (INSERT INTO treasures (external_id, name, treasure_type) VALUES ($1, 'Book of Kells', 'manuscript') RETURNING id),
            hung AS (INSERT INTO experience_treasures (experience_id, treasure_id) SELECT $2, id FROM work RETURNING id)
       INSERT INTO experience_treasure_periods (link_id, ordinal, source_id, ended, until_year) SELECT id, 1, $3, true, 1953 FROM hung`,
      [KELLS, LIBRARY, MUSEUMS]);
    await pool.query(
      `INSERT INTO experience_treasure_period_views (link_id, ordinal, source_id, ended, until_year)
       SELECT id, 1, $2, true, $3 FROM experience_treasures WHERE experience_id = $1`, [LIBRARY, MUSEUMS, read]);
    await pool.query(
      `WITH run AS (INSERT INTO experience_sync_logs (source_id, status) VALUES ($1, 'success') RETURNING id)
       UPDATE unplaced_works SET sync_log_id = run.id FROM run WHERE item = $2`, [MUSEUMS, KELLS]);
    await answer({ answer: 'shown_at', venue: LIBRARY_ITEM });
    expect((await pool.query(
      `SELECT et.here_today, p.ordinal, p.ended, p.until_year, p.decided_by FROM experience_treasures et
         JOIN experience_treasure_periods p ON p.link_id = et.id WHERE et.experience_id = $1 ORDER BY p.ordinal`, [LIBRARY])).rows)
      .toEqual([
        { here_today: true, ordinal: 1, ended: true, until_year: 1953, decided_by: admin.id },
        { here_today: true, ordinal: 2, ended: false, until_year: null, decided_by: admin.id },
      ]);
    // Its source says the same on the next run, and the curator is not asked what they have just answered.
    const until = { year: read, month: null, day: null, span: null, circa: false, property: null, statement: null };
    const [{ id, treasure_id }] = (await pool.query('SELECT id, treasure_id FROM experience_treasures WHERE experience_id = $1', [LIBRARY])).rows;
    const filed = await inTransaction(async (client) => writeLinkTimes(client, (await lockExperience(client, LIBRARY))!.lock, { sourceId: MUSEUMS }, [{
      linkId: id, treasureId: treasure_id, name: 'Book of Kells', ref: KELLS, seen: true, fresh: false,
      periods: [{ from: null, ended: true, until, ending: null }],
    }]));
    expect(filed).toEqual([]);
  });

  it('is refused where the place was merged into another while the answer waited for it', async () => {
    const merge = await pool.connect();
    try {
      await merge.query('BEGIN');
      await merge.query('SELECT 1 FROM experiences WHERE id = $1 FOR UPDATE', [LIBRARY]);
      const waiting = answer({ answer: 'shown_at', venue: LIBRARY_ITEM });
      const settled = expect(waiting).rejects.toThrow('has just changed');
      await vi.waitFor(async () => expect((await pool.query(
        `SELECT 1 FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%experiences%' AND datname = current_database()`)).rowCount).toBeGreaterThan(0));
      await merge.query('UPDATE source_records SET experience_id = $2 WHERE experience_id = $1', [LIBRARY, SURVIVOR]);
      await merge.query('COMMIT');
      await settled;
    } finally {
      // Closed, not given back: a merge the test left open ends with its connection.
      merge.release(true);
    }
    expect(await link()).toEqual([]);
    expect((await pool.query('SELECT answer FROM unplaced_works WHERE item = $1', [KELLS])).rows).toEqual([{ answer: null }]);
  });

  it("is no work the source's next run has to see again", async () => {
    await answer({ answer: 'shown_at', venue: LIBRARY_ITEM });
    expect(await readPreviousPlacements(MUSEUMS)).toEqual({});
    await pool.query(`UPDATE experience_treasure_placements p SET evidence = 'statement' FROM experience_treasures et
                       WHERE et.id = p.link_id AND et.experience_id = $1`, [LIBRARY]);
    expect(await readPreviousPlacements(MUSEUMS)).toEqual({ [KELLS]: [LIBRARY_ITEM] });
  });

  it('writes no work for one a visitor can see nowhere', async () => {
    expect(await answer({ answer: 'nowhere' })).toMatchObject({ placeId: null });
    expect(await link()).toEqual([]);
    expect((await pool.query('SELECT answer, answered_by FROM unplaced_works WHERE item = $1', [KELLS])).rows)
      .toEqual([{ answer: 'nowhere', answered_by: admin.id }]);
  });

  it('refuses a place the catalogue does not hold, and a curator of a region, and writes nothing', async () => {
    await expect(answer({ answer: 'shown_at', venue: 'Q939720009' })).rejects.toThrow('does not hold this place');
    await expect(answer({ answer: 'shown_at', venue: LIBRARY_ITEM }, regional)).rejects.toThrow('no longer asked about');
    expect(await link()).toEqual([]);
    expect((await pool.query('SELECT answer FROM unplaced_works WHERE item = $1', [KELLS])).rows).toEqual([{ answer: null }]);
  });
});
