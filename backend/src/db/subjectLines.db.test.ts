import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import { pool } from './index.js';
import { lockExperience, type LockedExperience } from './experienceWriter.js';
import { isSubjectOnBothLines, placeSubjectLines, subjectLinesOf, writeSubjectLines } from './subjectWriter.js';
import { CURATOR_SOURCE_ID } from './membership.js';
import { nobodyStandsBehind, writeSubjects } from '../services/sync/subjectWrites.js';
import { settledLines } from '../services/sync/curatorLines.js';
import { lineKey } from '../services/sync/places/lineCheck.js';
import { lineAnswerStore } from '../services/sync/places/lineCheckStore.js';
import { insertChange } from '../testSupport/changes.js';

/**
 * A place's subject lines as rows (`db/init/04-subjects.sql`, #2650), executed
 * against PostgreSQL on places a traveller knows. Each test runs in a
 * transaction of its own and rolls it back, so nothing it writes outlives it.
 * The statement ids of the Neptune Fountain are Wikidata's own; the others are
 * in Wikidata's shape. Each place's own key is the fixture's (`Q` with its id
 * and three digits), so no row of the smoke fixture is met.
 */

// The seeded sources, looked up by name before the specs run.
let MONUMENTS = 0;
let PUBLIC_ART = 0;

// The Lincoln Memorial (Q213559) commemorates Abraham Lincoln (Q91), by its P547 statement.
const LINCOLN = {
  item: 'Q91', label: 'Abraham Lincoln', articleUrl: 'https://en.wikipedia.org/wiki/Abraham_Lincoln',
  readFrom: 'statement' as const, statement: 'Q213559$0A1B2C3D-0000-4000-8000-000000000001',
};
// The Neptune Fountain in Berlin (Q650657) depicts Neptune (Q3954) and Triton (Q148030), by its P180 statements.
const NEPTUNE = {
  item: 'Q3954', label: 'Neptune', articleUrl: 'https://en.wikipedia.org/wiki/Neptune_(mythology)',
  readFrom: 'statement' as const, statement: 'Q650657$05cebce1-44a3-39e0-f1eb-bbcf3e03b7f6',
};
const TRITON = {
  item: 'Q148030', label: 'Triton', articleUrl: 'https://en.wikipedia.org/wiki/Triton_(mythology)',
  readFrom: 'statement' as const, statement: 'Q650657$ad41e862-49be-5bec-5ee4-e56f317f9708',
};
// Shaheed Minar in Dhaka (Q2425991) commemorates the Bengali language movement (Q1975418), read from its article's lead.
const LANGUAGE_MOVEMENT = {
  item: 'Q1975418', label: 'Bengali language movement', articleUrl: 'https://en.wikipedia.org/wiki/Bengali_language_movement',
  readFrom: 'lead-reading' as const,
};
// Big Vishnu (Q12498977): Vishnu (Q11380) riding Garuda (Q188676).
const VISHNU = { item: 'Q11380', label: 'Vishnu', articleUrl: null };
const GARUDA = { item: 'Q188676', label: 'Garuda', articleUrl: null, readFrom: 'statement' as const, statement: 'Q12498977$0A1B2C3D-0000-4000-8000-000000000002' };

const LINCOLN_MEMORIAL = 9631;
const NEPTUNE_FOUNTAIN = 9632;
const SHAHEED_MINAR = 9633;
const BIG_VISHNU = 9634;
const INDIA_GATE = 9635;
const GODIVA_STATUE = 9636;

/** Run `body` in a transaction holding the fixture places, rolled back whatever it does. */
async function inTransaction(body: (client: PoolClient, lock: (id: number) => Promise<LockedExperience>) => Promise<void>): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO experiences (id, name, location)
       SELECT p.id, p.name, ST_SetSRID(ST_MakePoint(p.lon, p.lat), 4326)
         FROM jsonb_to_recordset($1::jsonb) AS p(id int, name text, lon float8, lat float8)`,
      [JSON.stringify([
        { id: LINCOLN_MEMORIAL, name: 'Lincoln Memorial', lon: -77.0502, lat: 38.8893 },
        { id: NEPTUNE_FOUNTAIN, name: 'Neptune Fountain', lon: 13.4064, lat: 52.5192 },
        { id: SHAHEED_MINAR, name: 'Shaheed Minar', lon: 90.3958, lat: 23.7270 },
        { id: BIG_VISHNU, name: 'Garuda Wisnu Kencana statue', lon: 115.1664, lat: -8.8104 },
        { id: INDIA_GATE, name: 'India Gate', lon: 77.2295, lat: 28.6129 },
        { id: GODIVA_STATUE, name: 'Lady Godiva', lon: -1.5085, lat: 52.4081 },
      ])],
    );
    await body(client, async (id) => {
      const locked = await lockExperience(client, id);
      if (!locked) throw new Error(`no place ${id}`);
      return locked.lock;
    });
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

/** Whether a statement is refused by the schema, inside a savepoint so the transaction goes on. */
async function refused(client: PoolClient, write: () => Promise<unknown>): Promise<unknown> {
  await client.query('SAVEPOINT attempt');
  try {
    await write();
    await client.query('RELEASE SAVEPOINT attempt');
    return null;
  } catch (error) {
    await client.query('ROLLBACK TO SAVEPOINT attempt');
    return error;
  }
}

beforeAll(async () => {
  const sources = await pool.query<{ id: number; name: string }>(
    `SELECT id, name FROM experience_sources WHERE name IN ('Monuments & memorials', 'Public art')`,
  );
  MONUMENTS = sources.rows.find((s) => s.name === 'Monuments & memorials')!.id;
  PUBLIC_ART = sources.rows.find((s) => s.name === 'Public art')!.id;
});

afterAll(async () => {
  await pool.end();
});

describe('a place\'s subject lines as rows (#2650)', () => {
  it('reads back each line as the run wrote it, with where each subject was read', async () => {
    await inTransaction(async (client, lock) => {
      await writeSubjectLines(client, await lock(LINCOLN_MEMORIAL), {
        commemorates: { value: { via: 'commemorates', subjects: [LINCOLN] }, sourceId: MONUMENTS },
      });
      await writeSubjectLines(client, await lock(NEPTUNE_FOUNTAIN), {
        depicts: { value: { via: 'depicts', subjects: [NEPTUNE, TRITON] }, sourceId: PUBLIC_ART },
      });
      await writeSubjectLines(client, await lock(SHAHEED_MINAR), {
        commemorates: { value: { via: 'lead', subjects: [LANGUAGE_MOVEMENT] }, sourceId: MONUMENTS },
      });
      const lines = await subjectLinesOf(client, [LINCOLN_MEMORIAL, NEPTUNE_FOUNTAIN, SHAHEED_MINAR]);
      expect(lines.get(LINCOLN_MEMORIAL)).toEqual({ commemorates: { value: { via: 'commemorates', subjects: [LINCOLN] }, sourceIds: [MONUMENTS] } });
      expect(lines.get(NEPTUNE_FOUNTAIN)?.depicts?.value.subjects.map((s) => [s.label, s.statement])).toEqual([
        ['Neptune', NEPTUNE.statement], ['Triton', TRITON.statement],
      ]);
      expect(lines.get(SHAHEED_MINAR)?.commemorates?.value).toEqual({ via: 'lead', subjects: [LANGUAGE_MOVEMENT] });
    });
  });

  it('keeps the form a figure is shown in, on whichever line the figure stands (#2485)', async () => {
    await inTransaction(async (client, lock) => {
      // The Lady Godiva statue in Coventry (Q17540305) shows Lady Godiva (Q106077) as an equestrian
      // (P3831); the reading names her as its dedication, read from its depicts statement.
      const godiva = { item: 'Q106077', label: 'Lady Godiva', articleUrl: null, role: 'equestrian', readFrom: 'statement' as const,
        statement: 'Q17540305$0A1B2C3D-0000-4000-8000-000000000005' };
      await writeSubjectLines(client, await lock(GODIVA_STATUE), {
        commemorates: { value: { via: 'depicts', subjects: [godiva] }, sourceId: PUBLIC_ART },
      });
      expect((await placeSubjectLines(client, GODIVA_STATUE)).commemorates?.value.subjects).toEqual([godiva]);
    });
  });

  it('refuses a subject read from a statement that names none, and one from the lead that names one', async () => {
    await inTransaction(async (client, lock) => {
      const minar = await lock(SHAHEED_MINAR);
      const unstated = await refused(client, () => writeSubjectLines(client, minar, {
        commemorates: { value: { via: 'lead', subjects: [{ ...LANGUAGE_MOVEMENT, readFrom: 'lead-reading', statement: 'Q2425991$0A1B2C3D-0000-4000-8000-000000000003' }] }, sourceId: MONUMENTS },
      }));
      // The writer drops a statement a lead reading carries, so the row is written without it.
      expect(unstated).toBeNull();
      expect((await placeSubjectLines(client, SHAHEED_MINAR)).commemorates?.value.subjects[0]).not.toHaveProperty('statement');
      const bare = await refused(client, () => client.query(
        `INSERT INTO experience_subjects (experience_id, line, ordinal, item, label, source_id, read_from)
         VALUES ($1, 'commemorates', 1, 'Q91', 'Abraham Lincoln', $2, 'statement')`, [SHAHEED_MINAR, MONUMENTS],
      ));
      expect((bare as { constraint?: string })?.constraint).toBe('experience_subjects_statement_read');
    });
  });

  it('holds what a person did at their marker, as a run or a curator says it and from the closed list (ADR-0279)', async () => {
    await inTransaction(async (client, lock) => {
      const gate = await lock(INDIA_GATE);
      const ada = { item: 'Q7259', label: 'Ada Lovelace', articleUrl: null, readFrom: 'map-tag' as const };
      for (const subject of [{ ...ada, acts: ['lived' as const, 'died' as const], near: true, fromYear: 1843, untilYear: 1852 }, { ...ada, acts: [], near: false }, ada]) {
        await writeSubjectLines(client, gate, { commemorates: { value: { via: 'map-subject', subjects: [subject] }, sourceId: MONUMENTS } });
        expect((await placeSubjectLines(client, INDIA_GATE)).commemorates?.value).toEqual({ via: 'map-subject', subjects: [subject] });
      }
      const set = (what: string) => refused(client, () => client.query(`UPDATE experience_subjects SET ${what} WHERE experience_id = $1`, [INDIA_GATE]));
      const constraintOf = (error: unknown) => (error as { constraint?: string } | null)?.constraint;
      expect(constraintOf(await set("acts = '{married}', near = false"))).toBe('experience_subjects_acts_check');
      expect(constraintOf(await set("acts = '{lived}', near = false, from_year = 1852, until_year = 1843"))).toBe('experience_subjects_years_check');
      expect(constraintOf(await set('acts = NULL, near = NULL, from_year = 1843'))).toBe('experience_subjects_years_read');
      for (const broken of ["acts = '{lived}'", "acts = '{}', near = true", "acts = '{lived}', near = false, read_from = 'category'", "acts = '{lived}', near = false, line = 'depicts'"]) {
        expect(constraintOf(await set(broken))).toBe('experience_subjects_acts_read');
      }
      // A curator's list says it too, where they do, and says no more than whom where they do not.
      const named = { item: ada.item, label: ada.label, articleUrl: null };
      for (const subject of [{ ...named, acts: ['lived' as const], near: false }, named]) {
        await writeSubjectLines(client, gate, { commemorates: { value: { via: 'curator', subjects: [subject] }, sourceId: CURATOR_SOURCE_ID } });
        expect((await placeSubjectLines(client, INDIA_GATE)).commemorates?.value).toEqual({ via: 'curator', subjects: [subject] });
      }
    });
  });

  it('refuses Garuda on both of Big Vishnu\'s lines, by the one-line index', async () => {
    await inTransaction(async (client, lock) => {
      const statue = await lock(BIG_VISHNU);
      await writeSubjectLines(client, statue, { commemorates: { value: { via: 'main-subject', subjects: [GARUDA] }, sourceId: MONUMENTS } });
      const doubled = await refused(client, () => writeSubjectLines(client, statue, {
        depicts: { value: { via: 'curator', subjects: [VISHNU, GARUDA] }, sourceId: CURATOR_SOURCE_ID },
      }));
      expect(isSubjectOnBothLines(doubled)).toBe(true);
      // Moved in one write, both lines named, Garuda stands on one.
      await writeSubjectLines(client, statue, {
        commemorates: { value: { via: 'curator', subjects: [] }, sourceId: CURATOR_SOURCE_ID },
        depicts: { value: { via: 'curator', subjects: [VISHNU, GARUDA] }, sourceId: CURATOR_SOURCE_ID },
      });
      const lines = await placeSubjectLines(client, BIG_VISHNU);
      expect(lines.commemorates).toEqual({ value: { via: 'curator', subjects: [] }, sourceIds: [] });
      expect(lines.depicts?.value.subjects.map((s) => s.label)).toEqual(['Vishnu', 'Garuda']);
      expect(lines.depicts?.sourceIds).toEqual([CURATOR_SOURCE_ID]);
    });
  });

  it('keeps a curator\'s empty line through a run that names someone, and files the reading as a conflict', async () => {
    await inTransaction(async (client, lock) => {
      const gate = await lock(INDIA_GATE);
      await writeSubjectLines(client, gate, { commemorates: { value: { via: 'curator', subjects: [] }, sourceId: CURATOR_SOURCE_ID } });
      const war = { item: 'Q361', label: 'World War I', articleUrl: null, readFrom: 'statement' as const, statement: 'Q245347$0A1B2C3D-0000-4000-8000-000000000004' };
      const decision = await writeSubjects(client, gate, { commemorates: { via: 'commemorates', subjects: [war] }, depicts: null }, {
        sourceId: MONUMENTS, held: false, claimed: ['subjects.commemorates'],
      });
      expect(decision.claimed.map((change) => change.field)).toEqual(['subjects.commemorates']);
      expect(await placeSubjectLines(client, INDIA_GATE)).toEqual({ commemorates: { value: { via: 'curator', subjects: [] }, sourceIds: [] } });
    });
  });

  it('takes off a line no reading source stands behind, through the run of another source, and keeps a curator\'s (ADR-0190)', async () => {
    await inTransaction(async (client, lock) => {
      // The Lincoln Memorial as Monuments & memorials and, for this case, Places of worship list it.
      const records = await client.query<{ source_id: number; id: number }>(
        `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission)
         SELECT $1, s.kind_id, s.id, 'Q9631001', 'admitted' FROM experience_sources s
          WHERE s.name IN ('Monuments & memorials', 'Places of worship') RETURNING source_id, id`, [LINCOLN_MEMORIAL],
      );
      const worship = records.rows.find((row) => row.source_id !== MONUMENTS)!.source_id;
      const memorial = await lock(LINCOLN_MEMORIAL);
      await writeSubjectLines(client, memorial, { commemorates: { value: { via: 'commemorates', subjects: [LINCOLN] }, sourceId: MONUMENTS } });
      const gate = { sourceId: worship, held: false, claimed: [] };
      // While Monuments & memorials admits it, the Places of worship run leaves the line alone; its own run never asks.
      expect([await nobodyStandsBehind(client, LINCOLN_MEMORIAL, worship), await nobodyStandsBehind(client, LINCOLN_MEMORIAL, MONUMENTS)])
        .toEqual([false, false]);
      await client.query(`UPDATE source_records SET admission = 'refused' WHERE experience_id = $1 AND source_id = $2`, [LINCOLN_MEMORIAL, MONUMENTS]);
      expect(await nobodyStandsBehind(client, LINCOLN_MEMORIAL, worship)).toBe(true);
      // A curator's claimed line is theirs, whoever stands.
      const claimed = await writeSubjects(client, memorial, undefined, { ...gate, claimed: ['subjects.commemorates'] });
      expect([claimed.write, claimed.claimed]).toEqual([{}, []]);
      const removal = await writeSubjects(client, memorial, undefined, gate);
      expect(removal.written.map((change) => [change.field, change.new])).toEqual([['subjects.commemorates', null]]);
      expect(await placeSubjectLines(client, LINCOLN_MEMORIAL)).toEqual({});
      expect(await nobodyStandsBehind(client, LINCOLN_MEMORIAL, worship)).toBe(false);
    });
  });

  it('keeps a held proposal asked through a pass that could not read the line, under that pass (#2690)', async () => {
    await inTransaction(async (client, lock) => {
      // Shaheed Minar, shown under Monuments & memorials, and an earlier pass's held proposal of its dedication.
      await client.query(
        `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state)
         SELECT $1, s.kind_id, s.id, 'Q9633001', 'admitted', 'verified' FROM experience_sources s WHERE s.id = $2`,
        [SHAHEED_MINAR, MONUMENTS],
      );
      const earlier = (await client.query<{ id: number }>(
        `INSERT INTO experience_sync_logs (source_id, status, completed_at) VALUES ($1, 'success', NOW()) RETURNING id`, [MONUMENTS],
      )).rows[0].id;
      const proposed = { via: 'lead', subjects: [LANGUAGE_MOVEMENT] };
      await insertChange(client, {
        syncLogId: earlier, experienceId: SHAHEED_MINAR, externalId: 'Q9633001', changeType: 'held',
        fields: [{ field: 'subjects.commemorates', old: null, new: proposed, held: true }],
      });
      await client.query('UPDATE source_records SET pending_change_sync_log_id = $2 WHERE experience_id = $1', [SHAHEED_MINAR, earlier]);
      // This pass's models could not be asked about the lead: the line stands, and the question is filed again.
      const decision = await writeSubjects(client, await lock(SHAHEED_MINAR), { commemorates: null, depicts: null, unread: ['commemorates'] }, {
        sourceId: MONUMENTS, held: true, claimed: [],
      });
      expect(decision.write).toEqual({});
      expect(decision.held.map((change) => [change.field, change.old, change.new])).toEqual([['subjects.commemorates', null, proposed]]);
      expect(await placeSubjectLines(client, SHAHEED_MINAR)).toEqual({});
    });
  });

  /** The Lincoln Memorial under Monuments & memorials, as its item's key. */
  const offered = (client: PoolClient) => client.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state)
     SELECT $1, s.kind_id, s.id, 'Q9631001', 'admitted', 'verified' FROM experience_sources s WHERE s.id = $2`,
    [LINCOLN_MEMORIAL, MONUMENTS],
  );
  /** A curator's answer on the review card about the place's line, given at the transaction's time or `earlier`. */
  const answered = (client: PoolClient, answer: 'published' | 'refused', value: unknown, earlier = '0 days') => client.query(
    `INSERT INTO experience_held_decisions (experience_id, field, answer, value, decided_at)
     VALUES ($1, 'subjects.commemorates', $2, $3::jsonb, now() - $4::interval)`,
    [LINCOLN_MEMORIAL, answer, JSON.stringify(value), earlier],
  );
  const line = { via: 'commemorates' as const, subjects: [LINCOLN] };
  const checked = { sourceId: 0, held: true, claimed: [] };

  it('writes a first line on a place a reader sees with no curator asked, and the history names the pass (#3365)', async () => {
    await inTransaction(async (client, lock) => {
      const decision = await writeSubjects(client, await lock(LINCOLN_MEMORIAL), { commemorates: line, depicts: null, dropped: [], checked: true }, { ...checked, sourceId: MONUMENTS });
      expect(decision.held).toEqual([]);
      expect((await placeSubjectLines(client, LINCOLN_MEMORIAL)).commemorates?.value).toEqual(line);
      const run = (await client.query<{ id: number }>(
        `INSERT INTO experience_sync_logs (source_id, status, completed_at) VALUES ($1, 'success', NOW()) RETURNING id`, [MONUMENTS],
      )).rows[0].id;
      const change = await insertChange(client, { syncLogId: run, experienceId: LINCOLN_MEMORIAL, externalId: 'Q9631001', fields: decision.written });
      const { rows } = await client.query('SELECT field, held, passed_as FROM experience_sync_change_fields WHERE change_id = $1', [change]);
      expect(rows).toEqual([{ field: 'subjects.commemorates', held: false, passed_as: 'first-commemorates' }]);
    });
  });

  it('takes off a subject the check dropped, and moves it to the other line in one write (#3365)', async () => {
    await inTransaction(async (client, lock) => {
      const place = await lock(LINCOLN_MEMORIAL);
      await writeSubjectLines(client, place, { commemorates: { value: line, sourceId: MONUMENTS } });
      const gate = { ...checked, sourceId: MONUMENTS };
      const decision = await writeSubjects(client, place, { commemorates: null, depicts: { via: 'depicts', subjects: [LINCOLN] }, dropped: [LINCOLN.item] }, gate);
      expect(decision.written.map((change) => change.passedTheGate)).toEqual(['commemorates-checked', 'commemorates-checked']);
      expect(Object.keys(await placeSubjectLines(client, LINCOLN_MEMORIAL))).toEqual(['depicts']);
      // And back, as a first line: the one-line index would refuse him on both.
      await writeSubjects(client, place, { commemorates: line, depicts: { via: 'depicts', subjects: [NEPTUNE] }, dropped: [], checked: true }, gate);
      expect(Object.keys(await placeSubjectLines(client, LINCOLN_MEMORIAL))).toEqual(['commemorates']);
    });
  });

  it('leaves a line a curator confirmed since it was written, and one they refused off the place (#3365)', async () => {
    const off = { commemorates: null, depicts: null, dropped: [LINCOLN.item] };
    const settled = (client: PoolClient) => settledLines(MONUMENTS, ['Q9631001', 'Q9632001'], client);
    await inTransaction(async (client, lock) => {
      await offered(client);
      const place = await lock(LINCOLN_MEMORIAL);
      await writeSubjectLines(client, place, { commemorates: { value: line, sourceId: MONUMENTS } });
      expect((await settled(client)).size).toBe(0);
      // Answered before the line was last written: about another line.
      await answered(client, 'published', line, '1 day');
      expect((await settled(client)).size).toBe(0);
      await client.query('DELETE FROM experience_held_decisions WHERE experience_id = $1', [LINCOLN_MEMORIAL]);
      await answered(client, 'published', line);
      expect([...await settled(client)]).toEqual(['Q9631001']);
      const decision = await writeSubjects(client, place, off, { ...checked, sourceId: MONUMENTS });
      expect([decision.write, decision.held.length]).toEqual([{}, 1]);
    });
    await inTransaction(async (client, lock) => {
      await answered(client, 'refused', { via: 'named-after', subjects: [LINCOLN] }, '1 day');
      const decision = await writeSubjects(client, await lock(LINCOLN_MEMORIAL), { commemorates: line, depicts: null, dropped: [], checked: true }, { ...checked, sourceId: MONUMENTS });
      expect([decision.write, decision.held.length]).toEqual([{}, 1]);
    });
    await inTransaction(async (client, lock) => {
      await offered(client);
      await writeSubjectLines(client, await lock(LINCOLN_MEMORIAL), { commemorates: { value: { via: 'curator', subjects: [] }, sourceId: CURATOR_SOURCE_ID } });
      await client.query(`UPDATE experiences SET curated_fields = ARRAY['subjects.commemorates'] WHERE id = $1`, [LINCOLN_MEMORIAL]);
      expect([...await settled(client)]).toEqual(['Q9631001']);
    });
  });

  it('keeps a model\'s answer about a line once per set of subjects, the newest revision of the article\'s (#3365)', async () => {
    const title = 'Spec 3365 Marx-Engels-Forum';
    const key = { wiki: 'enwiki', title, items: ['Q9061', 'Q34787'], model: 'spec-model' };
    const answers = (verdict: 'fits' | 'silent') => ['Q9061', 'Q34787'].map((item) => ({ item, verdict, subject: '', evidence: '' }));
    try {
      await lineAnswerStore.keep(key, { revid: 1, answers: answers('silent') });
      await lineAnswerStore.keep({ ...key, items: ['Q34787', 'Q9061'] }, { revid: 2 ** 40, answers: answers('fits') });
      await lineAnswerStore.keep({ ...key, items: ['Q9061'] }, { revid: 1, answers: answers('fits').slice(0, 1) });
      const kept = await lineAnswerStore.kept('enwiki', [title]);
      expect(kept.size).toBe(2);
      expect(kept.get(lineKey(key))).toEqual({ revid: 2 ** 40, answers: answers('fits') });
      expect((await lineAnswerStore.kept('dewiki', [title])).size).toBe(0);
    } finally {
      await pool.query('DELETE FROM workbench.subject_line_checks WHERE title = $1', [title]);
    }
  });

  it('refuses either line as a key of the place\'s metadata', async () => {
    await inTransaction(async (client) => {
      const error = await refused(client, () => client.query(
        `UPDATE experiences SET metadata = '{"commemorates": {"via": "commemorates", "subjects": []}}'::jsonb WHERE id = $1`, [LINCOLN_MEMORIAL],
      ));
      expect((error as { constraint?: string })?.constraint).toBe('experiences_metadata_holds_no_subject_line_check');
    });
  });
});
