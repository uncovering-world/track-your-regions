import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A run's questions about offered places with nothing to see (#1770),
 * against PostgreSQL, with Wikidata, the map, Commons, the guide and Jev stood
 * in for: Eboracum, Roman York, offered by Archaeology with no witness and
 * read as not a place.
 */

vi.mock('../../jev/jevClient.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../jev/jevClient.js')>()),
  jevConfigured: () => true,
}));

import { pool } from '../../../db/index.js';
import type { SyncProgress } from '../types.js';
import { askVisitQuestions, type VisitQuestionDoors } from './visitQuestions.js';
import { askedSql } from './visitSuggestions.js';

const EBORACUM = 9770;
/** A place made a part of the fixture, as Seven Sisters holds its buildings. */
const A_PART = 9773;
let logId = 0;

const doors = (): VisitQuestionDoors => ({
  sparql: vi.fn(async () => []),
  guide: vi.fn(async () => new Set<string>()),
  osm: vi.fn(async (qids: string[]) => new Map(qids.map((qid) => [qid, []]))),
  photos: vi.fn(async () => []),
  read: vi.fn(async () => ({ reading: 'not-a-place' as const, confidence: 0.9 })),
});

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[A_PART, EBORACUM]]);
  if (logId) await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [logId]);
}

function progressOf(dryRun = false): SyncProgress {
  return {
    cancel: false, kind: 'sync', status: 'processing', statusMessage: '', progress: 0, total: 0, created: 0,
    updated: 0, unchanged: 0, missing: 0, curatedConflicts: 0, held: 0, filtered: 0, errors: 0, currentItem: '',
    logId, dryRun,
  };
}

const questions = async () => (await pool.query<{ reading: string; witnesses: string[]; answer: string | null }>(
  `SELECT q.reading, q.witnesses, q.answer FROM experience_visit_questions q
     JOIN source_records m ON m.id = q.membership_id WHERE m.experience_id = $1`, [EBORACUM],
)).rows;

beforeEach(async () => {
  await clear();
  logId = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status) SELECT id, 'success' FROM experience_sources
      WHERE name = 'Archaeology' RETURNING id`,
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Eboracum', ST_SetSRID(ST_MakePoint(-1.0803, 53.9623), 4326))`,
    [EBORACUM],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, 'Q9770001', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Archaeology'`,
    [EBORACUM],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a run asks a curator about an offered place with nothing to see (#1770)', () => {
  it('raises one question, with the witnesses and the reading, and never asks again', async () => {
    const progress = progressOf();
    await askVisitQuestions(5, progress, { doors: doors() });

    expect(await questions()).toEqual([{ reading: 'not-a-place', witnesses: [], answer: null }]);
    expect(progress.visitQuestions?.asked).toBe(1);

    const again = doors();
    await askVisitQuestions(5, progressOf(), { doors: again });
    expect(again.read).not.toHaveBeenCalled();
    expect(await questions()).toHaveLength(1);
  });

  it('stops on a Cancel without cancelling the run, and asks what it read by then', async () => {
    const progress = progressOf();
    const cancelling = doors();
    cancelling.read = vi.fn(async () => {
      progress.cancel = true;
      return { reading: 'not-a-place' as const, confidence: 0.9 };
    });

    await askVisitQuestions(5, progress, { doors: cancelling });

    expect(progress.cancel).toBe(false);
    expect(progress.askingVisitQuestions).toBe(false);
    expect(progress.visitQuestions).toEqual({ read: 1, short: 1, asked: 1, stopped: true });
    expect(await questions()).toHaveLength(1);
  });

  it('says a Cancel during the witnesses stopped the asking before any place was read, and throws nothing', async () => {
    const progress = progressOf();
    const cancelling = doors();
    cancelling.osm = vi.fn(async () => {
      progress.cancel = true;
      throw new Error('Sync cancelled');
    });

    await askVisitQuestions(5, progress, { doors: cancelling });

    expect(progress.cancel).toBe(false);
    expect(progress.visitQuestions).toEqual({ read: 0, short: 0, asked: 0, stopped: true });
    expect(await questions()).toEqual([]);
  });

  it('writes no question on a preview, and says what it would ask', async () => {
    const progress = progressOf(true);
    await askVisitQuestions(5, progress, { doors: doors() });

    expect(await questions()).toEqual([]);
    expect(progress.visitQuestions).toEqual({ read: 1, short: 1, asked: 1 });
  });

  it('asks nothing of a place whose admission a curator pinned, nor of World Heritage', async () => {
    await pool.query(
      `UPDATE source_records SET curated_fields = '{admission}',
              admission_pin_verdict = 'admitted' WHERE experience_id = $1`,
      [EBORACUM],
    );
    const pinned = doors();
    await askVisitQuestions(5, progressOf(), { doors: pinned });
    expect(pinned.read).not.toHaveBeenCalled();

    const heritage = doors();
    await askVisitQuestions(1, progressOf(), { doors: heritage });
    expect(heritage.sparql).not.toHaveBeenCalled();
    expect(await questions()).toEqual([]);
  });

  it('reads no place already gone in its kind: its end is the answer (#3085)', async () => {
    await pool.query(
      `INSERT INTO place_periods (experience_id, says, ordinal, ended, source_id, decided_at) VALUES ($1, 'stood', 1, true, 11, NOW())`,
      [EBORACUM],
    );
    const gone = doors();
    await askVisitQuestions(5, progressOf(), { doors: gone });
    expect(gone.read).not.toHaveBeenCalled();
    expect(await questions()).toEqual([]);
  });

  it('asks a place Jev reads as gone, and counts it apart in the closing line (#3085)', async () => {
    const asked = doors();
    asked.read = vi.fn(async () => ({ reading: 'gone' as const, confidence: 0.94 }));
    const progress = progressOf();
    await askVisitQuestions(5, progress, { doors: asked });

    expect(await questions()).toEqual([{ reading: 'gone', witnesses: [], answer: null }]);
    expect(progress.visitQuestions).toMatchObject({ asked: 1, gone: 1 });
  });

  it('asks no other kind once a curator said the place still stands, until a reading of another question (#3085)', async () => {
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, 'Q9770001', 'auto', NOW() FROM experience_sources s WHERE s.name = 'Monuments & memorials'`,
      [EBORACUM],
    );
    // Jev's gone, recorded for the place as it stands, as a run's read records it.
    await pool.query(
      `INSERT INTO experience_visit_suggestions (experience_id, asked, reading, confidence, probabilities, model)
       SELECT e.id, ${askedSql('e')}, 'gone', 0.94, '{}', 'fixture' FROM experiences e WHERE e.id = $1`,
      [EBORACUM],
    );
    await askVisitQuestions(5, progressOf(), { doors: doors() });
    expect(await questions()).toEqual([{ reading: 'gone', witnesses: [], answer: null }]);
    await pool.query(
      `UPDATE experience_visit_questions SET answer = 'stands', answered_at = NOW()
        WHERE membership_id IN (SELECT id FROM source_records WHERE experience_id = $1)`,
      [EBORACUM],
    );

    const monuments = doors();
    await askVisitQuestions(6, progressOf(), { doors: monuments });
    expect(monuments.sparql).not.toHaveBeenCalled();
    expect(await questions()).toEqual([{ reading: 'gone', witnesses: [], answer: 'stands' }]);

    // The reading was of an older question: the place is read again, and asked.
    await pool.query(
      `UPDATE experience_visit_suggestions SET asked = jsonb_set(asked, '{question}', '"an-older-question"')
        WHERE experience_id = $1`,
      [EBORACUM],
    );
    const reread = doors();
    reread.read = vi.fn(async () => ({ reading: 'gone' as const, confidence: 0.94 }));
    await askVisitQuestions(6, progressOf(), { doors: reread });
    expect(reread.read).toHaveBeenCalledTimes(1);
    expect((await questions()).map((q) => q.answer)).toEqual(expect.arrayContaining(['stands', null]));
  });

  it('raises no question on a place Jev reads as a group, and the series check asks it as one (#3308)', async () => {
    const group = doors();
    group.read = vi.fn(async () => ({ reading: 'group' as const, confidence: 0.99 }));
    const progress = progressOf();
    await askVisitQuestions(5, progress, { doors: group });

    expect(group.read).toHaveBeenCalledTimes(1);
    expect(await questions()).toEqual([]);
    expect(progress.visitQuestions).toMatchObject({ read: 1, short: 1, asked: 0 });
  });

  it('reads no place that holds a part: what a visitor finds is asked of its parts (#3308)', async () => {
    await pool.query(
      "INSERT INTO experiences (id, name, location) VALUES ($1, 'A part of it (fixture)', ST_SetSRID(ST_MakePoint(-1.08, 53.96), 4326))",
      [A_PART],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curated_fields, curation_state, published_at)
       VALUES ($1, $2, 11, 'curator-9770-9773', 'admitted', ARRAY['admission']::varchar[], 'verified', NOW())`,
      [A_PART, EBORACUM],
    );
    const whole = doors();
    await askVisitQuestions(5, progressOf(), { doors: whole });
    expect(whole.read).not.toHaveBeenCalled();
    expect(await questions()).toEqual([]);
  });

  it('asks nothing of a place another kind offers that is also on the World Heritage list (#1926)', async () => {
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, '9770', 'verified', NOW() FROM experience_sources s WHERE s.id = 1`,
      [EBORACUM],
    );
    const asked = doors();
    await askVisitQuestions(5, progressOf(), { doors: asked });
    expect(asked.read).not.toHaveBeenCalled();
    expect(await questions()).toEqual([]);
  });
});
