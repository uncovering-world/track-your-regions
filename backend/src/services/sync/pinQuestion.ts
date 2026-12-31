/**
 * Whether a run asks a curator about their admission pin again (#1367).
 *
 * A pin is a curator's answer to what one run said about a membership: a
 * put-back answers a refusal ("site, not a venue: villa"), a confirmation keeps
 * one, a refusal of an arrival answers an admission. The pin remembers that
 * view (`admission_pin_verdict`, `admission_pin_code`, `admission_pin_evidence`) beside the curator's
 * own answer, which is the membership's `admission`. Each later run that
 * judges the membership compares its own view with the one the pin answered:
 *
 * - the same verdict for the same reason: the pin holds, as it always has;
 * - the curator's own verdict: the rule has come round to the answer (the
 *   Isabella Stewart Gardner Museum put back and since admitted on its own,
 *   an arrival a curator refused that the rule now refuses too), and there is
 *   nothing to ask;
 * - a refusal of a confirmed refusal, for whatever reason: the row stays out
 *   either way, so a reworded refusal asks nothing;
 * - anything else asks: a put-back refused for another reason, a confirmed
 *   refusal the rule would now admit.
 *
 * Reasons are compared by code and by the figures the code names as asked
 * (`sameQuestion`, `@tyr/shared/admission`, #2650): a guide that came or went,
 * the class or the container it was read as. A count that ticks is not a new
 * reason, and neither is a reworded rule or a bar that drifted (#2430): the
 * Aqua Claudia, put back on 2 Nov, was asked about again on 10 Nov only because
 * the bars' list in its reason grew. `not-in-run`, which gives no reason, asks nothing of a
 * pin answered over one, nor the other way about (`saysTheSame`, #3887). A pin that records no code (one answered
 * before the codes) is not asked about for its reason, only for its verdict.
 */

import { sameQuestion, saysTheSame, type AdmissionWhy } from '@tyr/shared/admission';
import type { Admission } from '@tyr/shared/lifecycle';
import { pool } from '../../db/index.js';
import { MEMBERSHIPS, admissionPinnedSql, sourcePlacesSql } from '../../db/membership.js';

/** What a run said about a membership: its verdict, and why, for a refusal. */
export interface RunView {
  verdict: Admission;
  why: AdmissionWhy | null;
}

/** A pinned membership as the run reads it. */
export interface PinnedView {
  /** The curator's answer: the membership's `admission`. */
  answer: Admission;
  /** The run's view the pin answered; null on a pin nobody recorded it for. */
  answered: RunView | null;
}

/** Whether a run's view of a pinned membership is a question for the curator. */
export function asksAgain(pin: PinnedView, now: RunView): boolean {
  // The rule agrees with the curator, or keeps out what the curator kept out.
  if (pin.answered === null || now.verdict === pin.answer) return false;
  // The run disagrees with the curator: asked unless it says what was answered.
  if (now.verdict !== pin.answered.verdict) return true;
  return now.verdict === 'refused' && pin.answered.why !== null && !saysTheSame(now.why, pin.answered.why);
}

/** A pinned membership of the source, as a run compares it with its own view (#1367). */
export interface PinnedRow {
  /** The place. */
  id: number;
  externalId: string;
  name: string;
  membershipId: number;
  answer: Admission;
  answeredVerdict: Admission | null;
  answeredWhy: AdmissionWhy | null;
  /** The question standing on the pin, waiting for a curator; null where none does. */
  question: RunView | null;
  /** The tier that admitted the row (#2178): a run that did not read a tier has no view of its pins. */
  tier?: 'world' | 'surroundings' | null;
}

/**
 * Whether the run still says the question standing on a pin (#1370): the
 * same verdict, the same reason as `saysTheSame` compares one. Such a question stays
 * even where `asksAgain` would not raise it — one a run started to ask again
 * put in the words the curator answered — while one the run has moved off
 * closes as before. A question that gave no reason closes too when the run is
 * back at the reason the curator answered over (`answeredWhy`).
 */
export function stillAsks({ question, answeredWhy }: Pick<PinnedRow, 'question' | 'answeredWhy'>, now: RunView): boolean {
  if (question === null || question.verdict !== now.verdict) return false;
  // A run that could not tell has moved off nothing.
  if (now.why?.code === 'not-in-run' || sameQuestion(now.why, question.why)) return true;
  return question.why?.code === 'not-in-run' && !sameQuestion(now.why, answeredWhy);
}

/**
 * The memberships of the source a curator pinned on `admission`, with the view
 * each pin answered. A curator's own row is left out for the reason
 * `UNPROTECTED` (`admission.ts`) gives: no run speaks about it.
 */
export async function pinnedRows(sourceId: number): Promise<PinnedRow[]> {
  const result = await pool.query<{
    id: number; external_id: string; name: string; membership_id: number; admission: Admission;
    admission_pin_verdict: Admission | null; admission_pin_code: AdmissionWhy['code'] | null; admission_pin_evidence: AdmissionWhy['evidence'] | null;
    admission_question_verdict: Admission | null; admission_question_code: AdmissionWhy['code'] | null;
    admission_question_evidence: AdmissionWhy['evidence'] | null; tier: 'world' | 'surroundings' | null;
  }>(
    `SELECT e.id, m.external_id, e.name, m.id AS membership_id, m.admission,
            m.admission_pin_verdict, m.admission_pin_code, m.admission_pin_evidence,
            m.admission_question_verdict, m.admission_question_code, m.admission_question_evidence, m.tier
       FROM ${sourcePlacesSql('e', 'm')}
      WHERE m.source_id = $1 AND e.is_manual = FALSE AND ${admissionPinnedSql('m')}`,
    [sourceId],
  );
  return result.rows.map((row) => ({
    id: row.id, externalId: row.external_id, name: row.name, membershipId: row.membership_id,
    answer: row.admission, answeredVerdict: row.admission_pin_verdict,
    answeredWhy: whyOf(row.admission_pin_code, row.admission_pin_evidence),
    question: row.admission_question_verdict === null
      ? null : { verdict: row.admission_question_verdict, why: whyOf(row.admission_question_code, row.admission_question_evidence) },
    tier: row.tier,
  }));
}

/** A code and its figures as two columns hold them; no code is no reason. */
function whyOf(code: AdmissionWhy['code'] | null, evidence: AdmissionWhy['evidence'] | null): AdmissionWhy | null {
  return code === null ? null : { code, evidence: evidence ?? {} };
}

/** A run's question about a pin: the membership, the pin as the run read it, and what the run now says of it. */
export interface PinQuestion {
  membershipId: number;
  verdict: Admission;
  why: AdmissionWhy | null;
  read: Pick<PinnedRow, 'answer' | 'answeredVerdict' | 'answeredWhy' | 'question'>;
}

/**
 * The reason a question is kept in: a run that could not tell leaves the one standing, so a
 * question an admin had asked in the answered words is still known for that when the reason returns.
 */
function questionWhy({ verdict, why, read }: PinQuestion): AdmissionWhy | null {
  return why?.code === 'not-in-run' && stillAsks(read, { verdict, why }) ? read.question?.why ?? why : why;
}

/**
 * Ask about the pins this run disagrees with, and close the questions on the
 * pins it no longer disagrees with (#1367). The row's admission is left as the
 * curator left it; what the run says is written beside it, for the review
 * queue. A question the run asks again keeps the date it was first asked when
 * it is the question standing (`stillAsks`). A question is written only where
 * the pin is still the one the run read — the curator's answer and the view it
 * answered — so a pin released or answered while the run ran is not asked
 * about with a question computed against the old one.
 *
 * A preview writes nothing.
 */
export async function writePinQuestions(
  asked: PinQuestion[],
  settled: number[],
  syncLogId: number,
  dryRun: boolean,
): Promise<void> {
  if (dryRun) return;
  if (asked.length > 0) {
    const reasons = asked.map(questionWhy);
    await pool.query(
      `UPDATE ${MEMBERSHIPS} m
          SET admission_questioned_at = CASE WHEN v.standing THEN m.admission_questioned_at ELSE NOW() END,
              admission_question_verdict = v.verdict,
              admission_question_code = v.code,
              admission_question_evidence = v.evidence,
              admission_question_sync_log_id = $4,
              updated_at = NOW()
         FROM (SELECT UNNEST($1::int[]) AS id, UNNEST($2::text[]) AS verdict, UNNEST($3::text[]) AS code,
                      UNNEST($9::jsonb[]) AS evidence, UNNEST($10::boolean[]) AS standing,
                      UNNEST($5::text[]) AS answer, UNNEST($6::text[]) AS pin_verdict, UNNEST($7::text[]) AS pin_code,
                      UNNEST($8::jsonb[]) AS pin_evidence) v
        WHERE m.id = v.id AND ${admissionPinnedSql('m')}
          AND m.admission = v.answer
          AND m.admission_pin_verdict IS NOT DISTINCT FROM v.pin_verdict
          AND m.admission_pin_code IS NOT DISTINCT FROM v.pin_code
          AND m.admission_pin_evidence IS NOT DISTINCT FROM v.pin_evidence`,
      [
        asked.map((q) => q.membershipId), asked.map((q) => q.verdict), reasons.map((reason) => reason?.code ?? null), syncLogId,
        asked.map((q) => q.read.answer), asked.map((q) => q.read.answeredVerdict), asked.map((q) => q.read.answeredWhy?.code ?? null),
        asked.map((q) => (q.read.answeredWhy ? JSON.stringify(q.read.answeredWhy.evidence) : null)),
        reasons.map((reason) => (reason ? JSON.stringify(reason.evidence) : null)),
        asked.map((q) => stillAsks(q.read, q)),
      ],
    );
  }
  if (settled.length > 0) {
    await pool.query(
      `UPDATE ${MEMBERSHIPS} m
          SET admission_question_verdict = NULL, admission_question_code = NULL, admission_question_evidence = NULL,
              admission_questioned_at = NULL, admission_question_sync_log_id = NULL,
              updated_at = NOW()
        WHERE m.id = ANY($1::int[]) AND m.admission_questioned_at IS NOT NULL`,
      [settled],
    );
  }
}
