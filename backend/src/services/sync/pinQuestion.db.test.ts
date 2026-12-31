import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { why, type AdmissionWhy } from '@tyr/shared/admission';
import { questionPins } from './admissionStep.js';
import { writePinQuestions } from './pinQuestion.js';
import type { SyncServiceConfig } from './syncContract.js';
import type { SyncProgress } from './types.js';

/**
 * A run asks about a curator's admission pin when it disagrees with it, and
 * stops asking when it no longer does (#1367), executed against PostgreSQL:
 * the question is written beside the pin, and the row's admission never moves.
 *
 * The fixture is the Isabella Stewart Gardner Museum as the development
 * catalogue held it on 2026-10-12: put back into Art Museums over the rule's
 * "its famous works cannot be seen", and pinned. Ids are the fixture's own,
 * deleted before and after.
 */

const GARDNER = 9520;
const QID = 'Q9520001';
const ANSWERED = why('works-unseen', { works: ['The Storm on the Sea of Galilee'], unseen: ['whereabouts unknown'] });
/** A reason other than the one the curator answered, so the run asks about the pin again. */
const MUSEUM_SITE = why('site-not-venue', { classes: ['museum'] });

/** Sets the view the pin answered, as a curator's earlier answer left it. */
const pinAnswered = (answered: AdmissionWhy) => pool.query(
  'UPDATE source_records SET admission_pin_code = $2, admission_pin_evidence = $3 WHERE experience_id = $1',
  [GARDNER, answered.code, JSON.stringify(answered.evidence)],
);

let sourceId = 0;
let syncLogId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1', [GARDNER]);
  await pool.query("DELETE FROM experience_sync_logs WHERE error_details @> '[{\"fixture\": \"pin-question\"}]'");
}

beforeEach(async () => {
  await clear();
  sourceId = (await pool.query<{ id: number }>("SELECT id FROM experience_sources WHERE name = 'Art Museums'")).rows[0].id;
  syncLogId = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, completed_at, error_details)
     VALUES ($1, 'success', NOW(), '[{"fixture": "pin-question"}]') RETURNING id`,
    [sourceId],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Isabella Stewart Gardner Museum (fixture)', ST_SetSRID(ST_MakePoint(-71.0989, 42.3382), 4326))`,
    [GARDNER],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curated_fields,
       admission_pin_verdict, admission_pin_code, admission_pin_evidence)
     SELECT $1, s.kind_id, s.id, $2, 'admitted', '{admission}', 'refused', $3, $5 FROM experience_sources s WHERE s.id = $4`,
    [GARDNER, QID, ANSWERED.code, sourceId, JSON.stringify(ANSWERED.evidence)],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const config = { sourceId: 0, recomputesMembership: true, logPrefix: '[fixture]' } as unknown as SyncServiceConfig<unknown>;
const run = (refusals: { externalId: string; why: AdmissionWhy }[], admitted: string[]) => questionPins(
  { ...config, sourceId },
  { logId: syncLogId, dryRun: false } as SyncProgress,
  refusals, admitted, { swept: false, skipReason: null, reasons: new Map() },
);

async function membership() {
  return (await pool.query<{
    admission: string; admission_question_verdict: string | null; admission_question_why: AdmissionWhy | null;
    admission_questioned_at: Date | null; admission_question_sync_log_id: number | null;
  }>(
    `SELECT admission, admission_question_verdict,
            CASE WHEN admission_question_code IS NOT NULL
                 THEN jsonb_build_object('code', admission_question_code, 'evidence', admission_question_evidence) END
              AS admission_question_why,
            admission_questioned_at,
            admission_question_sync_log_id
       FROM source_records WHERE experience_id = $1`,
    [GARDNER],
  )).rows[0];
}

describe("a run's question about a curator's admission pin (#1367)", () => {
  it('asks when the rule refuses the put-back for another reason, and leaves the admission alone', async () => {
    await run([{ externalId: QID, why: MUSEUM_SITE }], []);

    expect(await membership()).toMatchObject({
      admission: 'admitted', admission_question_verdict: 'refused',
      admission_question_why: MUSEUM_SITE, admission_question_sync_log_id: syncLogId,
    });
  });

  it('keeps the date a question was first asked while runs ask the same', async () => {
    await run([{ externalId: QID, why: MUSEUM_SITE }], []);
    const first = (await membership()).admission_questioned_at;
    await run([{ externalId: QID, why: MUSEUM_SITE }], []);

    expect((await membership()).admission_questioned_at).toEqual(first);
  });

  it('asks nothing while the rule refuses for the reason the pin answered, a count aside', async () => {
    await run([{ externalId: QID, why: ANSWERED }], []);
    expect((await membership()).admission_question_verdict).toBeNull();

    // The Warsaw Uprising Monument's pin, answered at 17 Wikipedia editions; the run reads 19.
    await pinAnswered(why('below-line', { sitelinks: 17 }));
    await run([{ externalId: QID, why: why('below-line', { sitelinks: 19 }) }], []);
    expect((await membership()).admission_question_verdict).toBeNull();
  });

  it("asks nothing when only a count or a signal read as last read changed (#2430)", async () => {
    // Aqua Claudia's pin, and the figures run 18:38 on 10 Nov read, the readers as last read.
    const signals = { guide: false, atlas: false, heritage: false };
    await pinAnswered(why('below-world-bars', { editions: 24, readers: 46234, ...signals }));
    await run([{ externalId: QID, why: why('below-world-bars', { editions: 24, readers: 45185, readersAsLastRead: true, ...signals }) }], []);

    expect((await membership()).admission_question_verdict).toBeNull();
  });

  it('closes the question once the rule admits what the curator put back', async () => {
    await run([{ externalId: QID, why: MUSEUM_SITE }], []);
    await run([], [QID]);

    expect(await membership()).toMatchObject({ admission_question_verdict: null, admission_questioned_at: null });
  });

  it('keeps the date while the question stands and only a count in it ticks', async () => {
    await run([{ externalId: QID, why: why('painting-share', { paintings: 0, sculptures: 2 }) }], []);
    const first = (await membership()).admission_questioned_at;
    await run([{ externalId: QID, why: why('painting-share', { paintings: 0, sculptures: 3 }) }], []);

    expect(await membership()).toMatchObject({
      admission_questioned_at: first,
      admission_question_why: why('painting-share', { paintings: 0, sculptures: 3 }),
    });
  });

  it('asks nothing of a pin a curator answered after the run read it', async () => {
    const membershipId = (await pool.query<{ id: number }>(
      'SELECT id FROM source_records WHERE experience_id = $1', [GARDNER],
    )).rows[0].id;
    // The curator kept the pin over another reason in between: the view the run read is not the pin's any more.
    await pinAnswered(MUSEUM_SITE);
    await writePinQuestions([{
      membershipId, verdict: 'refused', why: MUSEUM_SITE,
      read: { answer: 'admitted', answeredVerdict: 'refused', answeredWhy: ANSWERED, question: null },
    }], [], syncLogId, false);

    expect((await membership()).admission_question_verdict).toBeNull();
  });

  it('keeps a question the run said nothing about this time', async () => {
    await run([{ externalId: QID, why: MUSEUM_SITE }], []);
    await run([], []);

    expect((await membership()).admission_question_verdict).toBe('refused');
  });

  it('asks nothing about a row whose pin was handed back while the run ran', async () => {
    await pool.query("UPDATE source_records SET curated_fields = '{}' WHERE experience_id = $1", [GARDNER]);
    await run([{ externalId: QID, why: MUSEUM_SITE }], []);

    expect((await membership()).admission_question_verdict).toBeNull();
  });
});

describe("a run started to ask again about the source's pins (#1370)", () => {
  const runWith = async (refusals: { externalId: string; why: AdmissionWhy }[], admitted: string[], askAll: boolean) => {
    const progress = { logId: syncLogId, dryRun: false } as SyncProgress;
    await questionPins({ ...config, sourceId }, progress, refusals, admitted, { swept: false, skipReason: null, reasons: new Map() }, [], askAll);
    return progress.pins;
  };

  it('asks about a pin it disagrees with in the very words the curator answered', async () => {
    expect(await runWith([{ externalId: QID, why: ANSWERED }], [], true)).toEqual({ asked: 1, waiting: 0, agreed: 0, standing: 0 });
    expect(await membership()).toMatchObject({
      admission: 'admitted', admission_question_verdict: 'refused', admission_question_why: ANSWERED,
    });
  });

  it('leaves such a pin standing on an ordinary run, and counts it', async () => {
    expect(await runWith([{ externalId: QID, why: ANSWERED }], [], false)).toEqual({ asked: 0, waiting: 0, agreed: 0, standing: 1 });
    expect((await membership()).admission_question_verdict).toBeNull();
  });

  it('keeps the question it raised through the ordinary runs after it, until a curator answers', async () => {
    await runWith([{ externalId: QID, why: ANSWERED }], [], true);
    const raised = await membership();
    // Still asked, and counted as such: nothing new reaches the curator.
    expect(await runWith([{ externalId: QID, why: ANSWERED }], [], false)).toEqual({ asked: 0, waiting: 1, agreed: 0, standing: 0 });
    expect(await membership()).toMatchObject({
      admission_question_verdict: 'refused', admission_question_why: ANSWERED, admission_questioned_at: raised.admission_questioned_at,
    });
    // Once the rule comes round to the curator, the question closes as any does.
    expect(await runWith([], [QID], false)).toEqual({ asked: 0, waiting: 0, agreed: 1, standing: 0 });
    expect((await membership()).admission_question_verdict).toBeNull();
  });

  it('keeps it, and its reason, through a run that could not tell (#3887)', async () => {
    const refused = (reason: AdmissionWhy, askAll = false) => runWith([{ externalId: QID, why: reason }], [], askAll);
    await refused(ANSWERED, true);
    for (const said of [why('not-in-run'), ANSWERED]) {
      expect(await refused(said)).toEqual({ asked: 0, waiting: 1, agreed: 0, standing: 0 });
      expect((await membership()).admission_question_why).toEqual(ANSWERED);
    }
  });

  it('closes a question an ordinary run raised once a run says the answered words again', async () => {
    // Reason A answered; a run refuses for B and asks; the next refuses for A again.
    await runWith([{ externalId: QID, why: MUSEUM_SITE }], [], false);
    expect((await membership()).admission_question_why).toEqual(MUSEUM_SITE);
    expect(await runWith([{ externalId: QID, why: ANSWERED }], [], false)).toEqual({ asked: 0, waiting: 0, agreed: 0, standing: 1 });
    expect((await membership()).admission_question_verdict).toBeNull();
  });

  it('asks nothing about a pin it agrees with, and counts it', async () => {
    expect(await runWith([], [QID], true)).toEqual({ asked: 0, waiting: 0, agreed: 1, standing: 0 });
    expect((await membership()).admission_question_verdict).toBeNull();
  });
});

describe('a question stands only on a pinned row', () => {
  it('is refused by the schema on a row nobody pinned', async () => {
    await pool.query("UPDATE source_records SET curated_fields = '{}' WHERE experience_id = $1", [GARDNER]);
    await expect(pool.query(
      `UPDATE source_records
          SET admission_question_verdict = 'refused', admission_questioned_at = NOW() WHERE experience_id = $1`,
      [GARDNER],
    )).rejects.toThrow(/source_records_question_check/);
  });
});
