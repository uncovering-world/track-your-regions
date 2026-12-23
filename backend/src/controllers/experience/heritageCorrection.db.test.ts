import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { insertChange, type SpecField } from '../../testSupport/changes.js';
import type { PoolClient } from 'pg';
import { pool } from '../../db/index.js';
import { lockExperience, type LockedExperience } from '../../db/experienceWriter.js';
import { heritageOf, writeInscription } from '../../db/heritageWriter.js';
import { writeListings } from '../../db/listingWriter.js';
import type { SourcedDate } from '../../db/placePeriodsWriter.js';
import { writeHeritage, type HeritageReading } from '../../services/sync/heritageWrites.js';
import type { DatedFactChange } from '../../types/index.js';
import { correctPlaceHeritage, getPlaceHeritage } from './heritageCorrectionController.js';
import { changeDatedFact, getDatedFacts } from './datedFactsController.js';
import { acceptSourceUnderLock } from './acceptSourceController.js';
import { declineSourceUnderLock } from './declineSourceController.js';
import { publishUnderLock } from './publishController.js';

/**
 * A curator corrects a World Heritage fact from the place's card, and a later
 * run that reads otherwise asks rather than overwrites (#2648), executed
 * against PostgreSQL. Seville, inscribed 1987, whose (vi) UNESCO's dataset
 * leaves out, and Cologne Cathedral, whose stay on the Danger List of July
 * 2004 to July 2006 neither the dataset nor Wikidata states. The criteria and
 * the area go by `/heritage`, a stay by the one path of a dated fact
 * (`endangered`, #3353, ADR-0302). Each site's number is its pinned place's
 * id, so the records stay inside the fixture's own identity space. Deleted
 * before and after.
 */

const SEVILLE = 9786;
const COLOGNE = 9787;
const ADMIN_UUID = '00000000-0000-4000-8000-000000009786';
const CURATOR_UUID = '00000000-0000-4000-8000-000000009787';

let admin: Express.User;
let unscoped: Express.User;
const records: Record<number, number> = {};
const syncLogs: number[] = [];

const on = (year: number, month: number | null = null): SourcedDate => ({
  year, month, day: null, span: null, circa: false, property: null, statement: null,
});
const params = (id: number) => ({ id });

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1::int[])', [[SEVILLE, COLOGNE]]);
  await pool.query('DELETE FROM experience_conflict_decisions WHERE experience_id = ANY($1::int[])', [[SEVILLE, COLOGNE]]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[SEVILLE, COLOGNE]]);
  if (syncLogs.length > 0) await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [syncLogs]);
  syncLogs.length = 0;
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[ADMIN_UUID, CURATOR_UUID]]);
}

/** Run `write` in a transaction holding `id`'s lock, and commit it. */
async function underLock<T>(id: number, write: (client: PoolClient, lock: LockedExperience) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const locked = await lockExperience(client, id);
    if (!locked) throw new Error(`no place ${id}`);
    const out = await write(client, locked.lock);
    await client.query('COMMIT');
    return out;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/** A World Heritage Site as the UNESCO run leaves it: listed since `year`, its criteria and area. Its number is its place's id. */
async function site(id: number, name: string, year: number, criteria: string[], areaHa: number | null) {
  const reference = String(id);
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, $2, ST_SetSRID(ST_MakePoint(-5.99, 37.38), 4326))`,
    [id, name],
  );
  records[id] = (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'admitted', 'verified', NOW() FROM experience_sources s WHERE s.id = 1 RETURNING id`,
    [id, reference],
  )).rows[0].id;
  await underLock(id, async (client, lock) => {
    await writeInscription(client, lock, records[id], { criteria: criteria as never, areaHa });
    await writeListings(client, lock, records[id], [{ from: on(year), ended: false, until: null, ending: null, sourceId: 1, decidedBy: null }]);
  });
}

const claimsOf = async (id: number) => (await pool.query<{ curated_fields: string[] }>(
  'SELECT curated_fields FROM source_records WHERE id = $1', [records[id]],
)).rows[0].curated_fields;

/** What the UNESCO run reads of Seville: the dataset's (i)(ii)(iii), with the site's items read and stating no (vi). */
const sevilleReading: HeritageReading = {
  criteria: ['(i)', '(ii)', '(iii)'], areaHa: 12,
  listing: { from: on(1987), ended: false, until: null, ending: null }, openStay: null, stated: [],
};

/** What it reads of Cologne Cathedral: on the Danger List since the year given, or not on it. */
const cologneReading = (dangerSince: number | null): HeritageReading => ({
  criteria: ['(i)', '(ii)', '(iv)'], areaHa: null, stated: [],
  listing: { from: on(1996), ended: false, until: null, ending: null },
  openStay: dangerSince === null ? null : { from: on(dangerSince), ended: false, until: null },
});

/** The next run over a site, as the upsert writes it: through the gate, against the record's claims. */
async function nextRun(id = SEVILLE, reading = sevilleReading) {
  return underLock(id, async (client, lock) => writeHeritage(client, lock, records[id], reading, {
    gated: false, held: false, claimed: await claimsOf(id),
  }));
}

/** The run's record of what it read against the claim, which the review page asks about. */
async function conflictRun(changes: SpecField[], id = SEVILLE): Promise<number> {
  const log = await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, completed_at) VALUES (1, 'success', NOW()) RETURNING id`,
  );
  syncLogs.push(log.rows[0].id);
  await insertChange(pool, { syncLogId: log.rows[0].id, experienceId: id, externalId: String(id), changeType: 'conflict', fields: changes });
  return log.rows[0].id;
}

beforeEach(async () => {
  await clear();
  const user = (uuid: string, role: 'admin' | 'curator') => pool.query<{ id: number }>(
    'INSERT INTO users (uuid, display_name, role) VALUES ($1, $2, $3) RETURNING id', [uuid, `Fixture ${role}`, role],
  );
  admin = { id: (await user(ADMIN_UUID, 'admin')).rows[0].id, role: 'admin' } as Express.User;
  unscoped = { id: (await user(CURATOR_UUID, 'curator')).rows[0].id, role: 'curator' } as Express.User;
  await site(SEVILLE, 'Cathedral, Alcázar and Archivo de Indias in Seville', 1987, ['(i)', '(ii)', '(iii)'], 12);
  await site(COLOGNE, 'Cologne Cathedral', 1996, ['(i)', '(ii)', '(iv)'], null);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a curator\'s correction of a World Heritage fact', () => {
  it('writes Seville\'s criteria with (vi), claims them, and logs why', async () => {
    const answer = await correctPlaceHeritage({
      params: params(SEVILLE), caller: admin,
      body: { criteria: ['(vi)', '(i)', '(ii)', '(iii)'], reasonCode: 'source-page' },
    });

    expect(answer.corrected).toEqual(['heritage.criteria']);
    const { facts: listed } = answer.heritage;
    expect(listed.criteria).toEqual(['(i)', '(ii)', '(iii)', '(vi)']);
    expect(answer.heritage.claimed).toEqual(['heritage.criteria']);
    expect(await claimsOf(SEVILLE)).toEqual(['heritage.criteria']);
    const log = await pool.query(
      `SELECT action, record_id, reason_code, details FROM experience_curation_log WHERE experience_id = $1`, [SEVILLE],
    );
    expect(log.rows).toEqual([{ action: 'edited', record_id: records[SEVILLE], reason_code: 'source-page', details: expect.objectContaining({
      'heritage.criteria': { old: ['(i)', '(ii)', '(iii)'], new: ['(i)', '(ii)', '(iii)', '(vi)'] },
    }) }]);
  });

  it('raises a conflict at the next run that reads (i)(ii)(iii), and leaves the curator\'s value shown', async () => {
    await correctPlaceHeritage({ params: params(SEVILLE), caller: admin, body: { criteria: ['(i)', '(ii)', '(iii)', '(vi)'], reasonCode: 'source-page' } });

    const decision = await nextRun();

    expect(decision.claimed.map(c => [c.field, c.old, c.new, c.curatedConflict]))
      .toEqual([['heritage.criteria', ['(i)', '(ii)', '(iii)', '(vi)'], ['(i)', '(ii)', '(iii)'], true]]);
    expect((await heritageOf(pool, records[SEVILLE])).inscription?.criteria).toEqual(['(i)', '(ii)', '(iii)', '(vi)']);
  });

  it('hands the criteria back with "Use UNESCO\'s": the run\'s value is written and the claim released', async () => {
    await correctPlaceHeritage({ params: params(SEVILLE), caller: admin, body: { criteria: ['(i)', '(ii)', '(iii)', '(vi)'], reasonCode: 'source-page' } });
    const { claimed } = await nextRun();
    const logId = await conflictRun(claimed);
    // Claimed, the reading is answered only within UNESCO's scope, either way, and nothing changes.
    expect((await acceptSourceUnderLock(SEVILLE, unscoped.id, null, 'all', logId)).refusal).toMatchObject({ status: 403 });
    expect((await declineSourceUnderLock(SEVILLE, unscoped.id, null, 'all', logId)).refusal).toMatchObject({ status: 403 });
    expect(await claimsOf(SEVILLE)).toEqual(['heritage.criteria']);

    const { result, refusal } = await acceptSourceUnderLock(SEVILLE, admin.id, null, 'all', logId);

    expect(refusal).toBeUndefined();
    expect(result?.applied).toEqual(['heritage.criteria']);
    expect((await heritageOf(pool, records[SEVILLE])).inscription?.criteria).toEqual(['(i)', '(ii)', '(iii)']);
    expect(await claimsOf(SEVILLE)).toEqual([]);
    // Handed back, the fact is answered: a later batch answer of the same run meets no open conflict, not a 403.
    expect((await declineSourceUnderLock(SEVILLE, unscoped.id, null, 'all', logId)).refusal)
      .toEqual(expect.objectContaining({ error: 'None of the requested fields is still an open conflict' }));
    // Released, the next run writes UNESCO's reading again and asks nothing.
    expect((await nextRun()).claimed).toEqual([]);
  });

  it('keeps the curator\'s criteria with "Keep my answer", and records the refused reading', async () => {
    await correctPlaceHeritage({ params: params(SEVILLE), caller: admin, body: { criteria: ['(i)', '(ii)', '(iii)', '(vi)'], reasonCode: 'source-page' } });
    const { claimed } = await nextRun();
    const logId = await conflictRun(claimed);

    const { result, refusal } = await declineSourceUnderLock(SEVILLE, admin.id, null, 'all', logId);

    expect(refusal).toBeUndefined();
    expect(result?.declined).toEqual(['heritage.criteria']);
    expect(await claimsOf(SEVILLE)).toEqual(['heritage.criteria']);
    const refused = await pool.query('SELECT field, declined FROM experience_conflict_decisions WHERE experience_id = $1', [SEVILLE]);
    expect(refused.rows).toEqual([{ field: 'heritage.criteria', declined: ['(i)', '(ii)', '(iii)'] }]);
  });

  it('logs no region the place does not lie in, whatever region the body names', async () => {
    // An id no region holds: logged as sent, it would break the log's reference and name nothing.
    await correctPlaceHeritage({
      params: params(SEVILLE), caller: admin, body: { areaHa: 13, reasonCode: 'source-page', regionId: 2147480000 },
    });
    const log = await pool.query('SELECT region_id FROM experience_curation_log WHERE experience_id = $1', [SEVILLE]);
    expect(log.rows).toEqual([{ region_id: null }]);
  });

  it('refuses a correction that changes nothing', async () => {
    await expect(correctPlaceHeritage({
      params: params(SEVILLE), caller: admin, body: { criteria: ['(i)', '(ii)', '(iii)'], areaHa: 12, reasonCode: 'source-text' },
    })).rejects.toMatchObject({ statusCode: 409 });
    expect(await claimsOf(SEVILLE)).toEqual([]);
  });

  it('refuses a curator whose scope does not reach the place', async () => {
    await expect(getPlaceHeritage({ params: params(SEVILLE), caller: unscoped })).rejects.toMatchObject({ statusCode: 403 });
    await expect(correctPlaceHeritage({
      params: params(SEVILLE), caller: unscoped, body: { areaHa: 13, reasonCode: 'source-page' },
    })).rejects.toMatchObject({ statusCode: 403 });
  });

  it('reads none for a place UNESCO does not hold', async () => {
    await pool.query('DELETE FROM source_records WHERE id = $1', [records[COLOGNE]]);
    expect(await getPlaceHeritage({ params: params(COLOGNE), caller: admin })).toEqual({ heritage: null });
  });
});

/** A day as the curator's form sends it, and as the read showed it. */
const typed = (year: number, month: number | null = null) => ({ year, month, day: null });
const shown = (year: number, month: number | null = null) => ({ ...typed(year, month), span: null, circa: false });
const JULY_2004_TO_2006 = { from: typed(2004, 7), ended: true, until: typed(2006, 7) };
const SINCE_2013 = { from: shown(2013), ended: false, until: null };

describe('a curator\'s correction of a stay on the Danger List (#3353)', () => {
  const act = (id: number, body: object, caller = admin) => changeDatedFact({
    params: params(id), caller, body: { fact: 'endangered', of: { kindId: 1 }, reasonCode: 'source-page', ...body } as DatedFactChange,
  });
  const add = (id: number, period: object, caller = admin) => act(id, { act: 'add', period }, caller);
  /** UNESCO's own open stay on Cologne, as a run writes it. */
  const unescosStay = (year: number) => nextRun(COLOGNE, cologneReading(year));
  const refused = (status: number, words: RegExp) => ({ statusCode: status, body: { error: expect.stringMatching(words) } });

  /** The stays as the table holds them: their years, and whose word each is. */
  const staysOf = async (id: number) => (await pool.query(
    `SELECT from_year, from_month, until_year, ended, source_id, decided_by IS NOT NULL AS decided
       FROM record_danger_periods WHERE record_id = $1 ORDER BY ordinal`, [records[id]],
  )).rows;
  const CURATORS = { from_year: 2004, from_month: 7, until_year: 2006, ended: true, source_id: 11, decided: true };
  const UNESCOS = { from_year: 2013, from_month: null, until_year: null, ended: false, source_id: 1, decided: false };

  /** The stays as the curate dialog reads them: whose word the list is, and each stay. */
  async function read(id: number) {
    const { facts } = await getDatedFacts({ params: params(id), caller: admin });
    const fact = facts.find((one) => one.fact === 'endangered');
    return fact && { source: fact.source, addable: fact.addable, of: fact.of?.kindId, stays: fact.periods.map((one) => [one.from?.year, one.source]) };
  }

  it('adds Cologne\'s 2004 to 2006 as the curator\'s, claims the stays, and keeps UNESCO\'s open stay UNESCO\'s', async () => {
    await unescosStay(2013);
    expect(await read(COLOGNE)).toEqual({
      source: 'UNESCO World Heritage Sites', addable: true, of: 1, stays: [[2013, 'UNESCO World Heritage Sites']],
    });

    await add(COLOGNE, JULY_2004_TO_2006);

    expect(await staysOf(COLOGNE)).toEqual([CURATORS, UNESCOS]);
    expect(await claimsOf(COLOGNE)).toEqual(['heritage.danger']);
    // Each stay is read with its own source: the added one does not make UNESCO's a curator's.
    expect(await read(COLOGNE)).toEqual({
      source: 'Curators', addable: true, of: 1, stays: [[2004, 'Curators'], [2013, 'UNESCO World Heritage Sites']],
    });
  });

  it('logs the list before and after on the World Heritage membership, as its history reads it', async () => {
    await unescosStay(2013);
    await add(COLOGNE, JULY_2004_TO_2006);

    const log = await pool.query('SELECT action, record_id, kind_id, reason_code, details FROM experience_curation_log WHERE experience_id = $1', [COLOGNE]);
    const unescos = { from: on(2013), ended: false, until: null };
    expect(log.rows).toEqual([{
      action: 'edited', record_id: records[COLOGNE], kind_id: 1, reason_code: 'source-page',
      details: expect.objectContaining({
        'heritage.danger': { old: [unescos], new: [{ from: on(2004, 7), ended: true, until: on(2006, 7) }, unescos] },
      }),
    }]);
  });

  it('changes UNESCO\'s stay to the curator\'s, and takes one off', async () => {
    await unescosStay(2013);
    await act(COLOGNE, { act: 'change', seen: SINCE_2013, period: { from: typed(2013), ended: true, until: null } });
    // It ended on a day nobody states.
    expect(await staysOf(COLOGNE)).toEqual([{ ...UNESCOS, ended: true, source_id: 11, decided: true }]);

    await act(COLOGNE, { act: 'remove', seen: { ...SINCE_2013, ended: true } });
    expect(await staysOf(COLOGNE)).toEqual([]);
    expect(await claimsOf(COLOGNE)).toEqual(['heritage.danger']);
    expect(await read(COLOGNE)).toMatchObject({ source: 'Curators', stays: [] });
  });

  it('asks at the next run that reads UNESCO\'s stay ended, and hands the stays back with "Use UNESCO\'s"', async () => {
    await unescosStay(2013);
    await add(COLOGNE, JULY_2004_TO_2006);
    // Still read as the record holds it, and nothing of UNESCO's contradicts 2004 to 2006.
    expect((await unescosStay(2013)).claimed).toEqual([]);

    const { claimed } = await nextRun(COLOGNE, cologneReading(null));
    expect(claimed.map((c) => [c.field, c.new, c.curatedConflict])).toEqual([
      ['heritage.danger', [{ from: on(2013), ended: true, until: null }], true],
    ]);
    expect(await staysOf(COLOGNE)).toEqual([CURATORS, UNESCOS]);

    const logId = await conflictRun(claimed, COLOGNE);
    expect((await acceptSourceUnderLock(COLOGNE, unscoped.id, null, 'all', logId)).refusal).toMatchObject({ status: 403 });
    expect((await acceptSourceUnderLock(COLOGNE, admin.id, null, 'all', logId)).result?.applied).toEqual(['heritage.danger']);
    expect(await staysOf(COLOGNE)).toEqual([{ ...UNESCOS, ended: true }]);
    expect(await claimsOf(COLOGNE)).toEqual([]);
  });

  it('leaves the curator\'s stays when a held proposal of the run\'s stays is published after the correction', async () => {
    // A gated run held a stay from 2013; the curator then gives Cologne's 2004 to 2006 instead.
    const log = await pool.query<{ id: number }>(
      `INSERT INTO experience_sync_logs (source_id, status, completed_at) VALUES (1, 'success', NOW()) RETURNING id`,
    );
    syncLogs.push(log.rows[0].id);
    const held = [{ field: 'heritage.danger', old: [], new: [{ from: on(2013), ended: false, until: null }], significance: 'major', held: true }];
    await insertChange(pool, { syncLogId: log.rows[0].id, experienceId: COLOGNE, externalId: String(COLOGNE), changeType: 'held', fields: held });
    await pool.query('UPDATE source_records SET pending_change_sync_log_id = $2 WHERE id = $1', [records[COLOGNE], log.rows[0].id]);
    await add(COLOGNE, JULY_2004_TO_2006);

    const { result, refusal } = await publishUnderLock(COLOGNE, admin.id, null, { expectedSyncLogId: log.rows[0].id });

    expect(refusal).toBeUndefined();
    expect(result?.claimedFieldsSkipped).toEqual(['heritage.danger']);
    expect(await staysOf(COLOGNE)).toEqual([CURATORS]);
  });

  it('refuses in words a stay that overlaps another, a second one still open and one from before the Convention, and changes nothing', async () => {
    await unescosStay(2013);
    await expect(add(COLOGNE, { ...JULY_2004_TO_2006, until: typed(2014) })).rejects.toMatchObject(refused(400, /^Those dates overlap another stay on the Danger List/));
    await expect(add(COLOGNE, { from: typed(1990), ended: false, until: null })).rejects.toMatchObject(refused(400, /^A stay on the Danger List that has not ended/));
    await expect(add(COLOGNE, { ...JULY_2004_TO_2006, until: typed(2003) })).rejects.toMatchObject(refused(400, /ends before it starts/));
    await expect(add(COLOGNE, { ...JULY_2004_TO_2006, from: typed(1960) })).rejects.toMatchObject(refused(400, /Convention of 1972/));
    expect(await staysOf(COLOGNE)).toEqual([UNESCOS]);
    expect(await claimsOf(COLOGNE)).toEqual([]);
  });

  it('takes a curator\'s confirmation of UNESCO\'s stay beside one of theirs, once', async () => {
    await unescosStay(2013);
    await add(COLOGNE, JULY_2004_TO_2006);
    const asItIs = { act: 'change', seen: SINCE_2013, period: { from: typed(2013), ended: false, until: null } };
    await act(COLOGNE, asItIs);
    expect(await staysOf(COLOGNE)).toEqual([CURATORS, { ...UNESCOS, source_id: 11, decided: true }]);
    await expect(act(COLOGNE, asItIs)).rejects.toMatchObject(refused(409, /nothing here differs/));
  });

  it('holds no stay twice, so a removal never takes UNESCO\'s off for the curator\'s', async () => {
    await unescosStay(2013);
    await nextRun(COLOGNE, cologneReading(null));
    await expect(add(COLOGNE, { from: typed(2013), ended: true, until: null })).rejects.toMatchObject(refused(409, /already there/));
    expect(await staysOf(COLOGNE)).toEqual([{ ...UNESCOS, ended: true }]);
  });

  it('refuses a change of a stay that changed since the form opened, and changes nothing', async () => {
    await unescosStay(2013);
    const ended = { act: 'change', seen: SINCE_2013, period: { from: typed(2013), ended: true, until: typed(2020) } };
    await nextRun(COLOGNE, cologneReading(null));
    await expect(act(COLOGNE, ended)).rejects.toMatchObject(refused(409, /no longer there/));
    expect(await staysOf(COLOGNE)).toEqual([{ ...UNESCOS, ended: true }]);
  });

  it('refuses a curator whose scope does not reach UNESCO\'s source, another kind, and a place UNESCO does not hold', async () => {
    // A curator of Places of worship reaches the cathedral, and not what the List says of it.
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $2, 'admitted', 'verified', NOW() FROM experience_sources s WHERE s.kind_id = 4 ORDER BY s.id LIMIT 1`,
      [COLOGNE, `Q${COLOGNE}004`],
    );
    await pool.query(
      `INSERT INTO curator_assignments (user_id, scope_type, source_id, assigned_by)
       SELECT $1, 'source', source_id, $2 FROM source_records WHERE experience_id = $3 AND kind_id = 4`, [unscoped.id, admin.id, COLOGNE],
    );
    const { facts } = await getDatedFacts({ params: params(COLOGNE), caller: unscoped });
    expect(facts.find((one) => one.fact === 'endangered')?.of?.canAnswer).toBe(false);
    await expect(add(COLOGNE, JULY_2004_TO_2006, unscoped)).rejects.toMatchObject({ statusCode: 403 });

    await expect(act(COLOGNE, { act: 'add', of: { kindId: 4 }, period: JULY_2004_TO_2006 })).rejects.toMatchObject(refused(400, /^Only a World Heritage Site/));
    await pool.query('DELETE FROM source_records WHERE id = $1', [records[COLOGNE]]);
    expect(await read(COLOGNE)).toBeUndefined();
    await expect(add(COLOGNE, JULY_2004_TO_2006)).rejects.toMatchObject({ statusCode: 404 });
  });
});
