/**
 * The curator's writes to `source_records` — a place's verdict,
 * its reason, the curator's pin on it, its gate state and the held proposal's
 * pointer — under the place's lock (ADR-0077 decision 4, #1148).
 *
 * The curator's crowding pin (ADR-0180) is written here too, and by no run,
 * and so is a curator's word that a place is a part of a whole or kept out of
 * it (#2118): a record of the Curators source in the whole, under both
 * places' locks.
 *
 * The table's writers are a closed list the backend lint names
 * (`MEMBERSHIP_WRITE_RULES`), spelled or through `${MEMBERSHIPS}`: this module
 * for the curator; for the run, the upsert's own statement
 * (`services/sync/experienceUpsert.ts`, which writes the place and its
 * membership together), the admission sweep (`services/sync/admission.ts`),
 * the verified pass a new content retires (`services/sync/curationDecay.ts`)
 * and the held proposal's pointer (`services/sync/heldProposalPointer.ts`);
 * and the seed.
 *
 * Every write here takes the `LockedExperience` the answering handler holds,
 * so a membership is written only after its place's lock — the one every
 * writer of the membership takes (`db/locks.ts`) — and names the place beside
 * the membership (`experience_id = lock.id`), so one place's token cannot be
 * spent on another place's membership. The membership a write names is the
 * one the handler read in the statement after that lock
 * (`membershipToAnswerSql`), since a statement's snapshot is taken before it
 * waits and only the locked row is re-read. Whether to write, and what the
 * verdict is, stays with the handler that decided it.
 */

import { acceptPublishedRecord } from '../../db/acceptedReadings.js';
import { hasChangeFieldSql } from '../../db/changeFields.js';
import type { AdmissionWhy } from '@tyr/shared/admission';
import type { SourceMembership } from '@tyr/shared/lifecycle';
import type { PoolClient } from 'pg';
import { membershipRead, type ActMembership } from '../../db/curationLogWriter.js';
import type { LockedExperience } from '../../db/experienceWriter.js';
import {
  CURATOR_SOURCE_ID, MEMBERSHIP_CLAIMS, MEMBERSHIPS, componentRecordSql, kindRecordSql, membershipAdmittedSql, membershipVisibleSql, partRecordSql,
  partRecordUnreadSql,
} from '../../db/membership.js';
import { closeListing, reopenListing } from '../../db/listingWriter.js';
import type { SourcedDate } from '../../db/placePeriodsWriter.js';
import type { CheckValue } from '../../db/schema.generated.js';
import { refusedFieldsSql } from '../../db/refusals.js';
import { heldFieldExistsSql, heldPartExistsSql } from './waitingCounts.js';
import { claimedSql, withClaimSql, withoutClaimSql } from '../../db/claims.js';

/**
 * The view a pin answered and the question closed, as a `SET` fragment
 * (#1367): when `pinned` holds, the pin answered `verdict` for the code `code`
 * with the figures `evidence` (#2650); otherwise there is no pin and no view.
 * Every write that pins or unpins `admission` closes an open question with it.
 */
function pinViewSql(pinned: string, verdict: string, code: string, evidence: string): string {
  return `admission_pin_verdict = CASE WHEN ${pinned} THEN ${verdict} END,
          admission_pin_code = CASE WHEN ${pinned} THEN ${code} END,
          admission_pin_evidence = CASE WHEN ${pinned} THEN (${evidence})::jsonb END,
          ${CLEAR_QUESTION}`;
}

/** No open question about the pin. */
const CLEAR_QUESTION = `admission_question_verdict = NULL,
          admission_question_code = NULL,
          admission_question_evidence = NULL,
          admission_questioned_at = NULL,
          admission_question_sync_log_id = NULL`;

/** A curator's answer to a refusal, as the membership records it. */
export interface AdmissionAnswer {
  /** `override` admits the place again; `confirm` keeps it refused. */
  admitted: boolean;
  /** Whether the answer is pinned against later runs; unpinned, a confirm is marked answered instead. */
  pin: boolean;
  /** An override of a `pending` row publishes it (ADR-0025 § 4.5). */
  publishes: boolean;
  /** The membership's claimed fields after the answer. */
  curated: string[];
}

/**
 * Write the answer to a refusal on the membership: the verdict, the pin and,
 * for an override of an arrival, the publication. A confirmation keeps the
 * rule's code and figures on the row; an override admits it and clears them.
 *
 * The publication is built as a clause rather than as a `CASE` over a
 * parameter: a parameter used both as the value of a varchar column and as the
 * left side of a text comparison gives Postgres two types to deduce for one
 * placeholder, and the error is invisible to every mocked-pool test.
 */
export async function answerAdmissionOnMembership(
  client: PoolClient,
  lock: LockedExperience,
  membershipId: number,
  { admitted, pin, publishes, curated }: AdmissionAnswer,
): Promise<void> {
  const publishSet = publishes
    ? `, curation_state = 'verified', published_at = COALESCE(published_at, NOW())`
    : '';
  // A pin remembers the run's view it answered, so a later run is compared with
  // it (#1367): the refusal on the row before this write, or — on a row already
  // pinned, whose admission is a curator's and not the run's — the view the pin
  // already holds, which a curator's second answer does not change. Any answer
  // closes a question a run had asked about the pin.
  await client.query(`
      UPDATE ${MEMBERSHIPS} m
      SET admission = $2,
          admission_code = CASE WHEN $3 THEN NULL ELSE m.admission_code END,
          admission_evidence = CASE WHEN $3 THEN NULL ELSE m.admission_evidence END,
          curated_fields = $4::varchar[],
          ${pinViewSql(
            `'admission' = ANY($4::varchar[])`,
            `COALESCE(m.admission_pin_verdict, 'refused')`,
            `CASE WHEN m.admission_pin_verdict IS NULL THEN m.admission_code ELSE m.admission_pin_code END`,
            `CASE WHEN m.admission_pin_verdict IS NULL THEN m.admission_evidence ELSE m.admission_pin_evidence END`,
          )},
          updated_at = NOW()${publishSet}
      WHERE m.id = $1 AND m.experience_id = $5
    `, [
    membershipId, admitted ? 'admitted' : 'refused', admitted,
    curated, lock.id,
  ]);
  // An arrival published by its override is accepted as one its card publishes (ADR-0287).
  if (publishes) await acceptPublishedRecord(client, lock, membershipId);
}

/** The rule's verdict on a membership, written in a released pin's place. */
export interface RuleVerdict {
  admitted: boolean;
  /** Why the rule refuses it, its code and figures; null for an admission. */
  why: AdmissionWhy | null;
}

/**
 * Release an admission pin, the rule's verdict written in its place: one an
 * unread batch answer made (#1365, ADR-0096), or one a curator lets the rule
 * decide once a run asked about it (#1367). The claim on `admission` comes off
 * with the view it answered and any question. A refusal is written with the
 * rule's reason and marked answered, so a run that still refuses it does not
 * ask again, while one whose rule now admits it admits it. An admission is
 * written as a run writes one.
 */
export async function releaseAdmissionPin(
  client: PoolClient,
  lock: LockedExperience,
  membershipId: number,
  { admitted, why }: RuleVerdict,
): Promise<void> {
  const refusal = admitted ? null : why;
  const result = await client.query(`
      UPDATE ${MEMBERSHIPS} m
      SET admission = $2,
          admission_code = $3,
          admission_evidence = $5,
          curated_fields = ${withoutClaimSql('m', 'admission')},
          ${pinViewSql('false', 'NULL', 'NULL', 'NULL')},
          updated_at = NOW()
      WHERE m.id = $1 AND m.experience_id = $4
    `, [
    membershipId, admitted ? 'admitted' : 'refused', refusal?.code ?? null, lock.id,
    refusal ? JSON.stringify(refusal.evidence) : null,
  ]);
  // A membership that is not this place's any more writes nothing, and the log
  // row beside it must not say it was released.
  if (result.rowCount !== 1) throw new Error(`membership ${membershipId} was not released on place ${lock.id}`);
}

/**
 * Hand an admission pin back with no question asked (#1369): the claim comes
 * off, with the view it answered and any question, and the row stays as it
 * is until the next run of its source decides, as it decides about a row
 * nobody pinned. A put-back stays admitted — a run that refuses it asks
 * afresh, as a refusal of an admitted row always does. A kept-out row stays
 * refused and is marked answered, as a batch's confirmation marks one
 * (ADR-0067), so it is not asked about again until a run admits it, which
 * `restoreAdmission` then does. A row with no pin writes nothing, and the log
 * row beside it must not say it was handed back.
 */
export async function handBackAdmissionPin(
  client: PoolClient,
  lock: LockedExperience,
  membershipId: number,
): Promise<void> {
  const result = await client.query(`
      UPDATE ${MEMBERSHIPS} m
      SET curated_fields = ${withoutClaimSql('m', 'admission')},
          ${pinViewSql('false', 'NULL', 'NULL', 'NULL')},
          updated_at = NOW()
      WHERE m.id = $1 AND m.experience_id = $2 AND ${claimedSql('m', 'admission')}
    `, [membershipId, lock.id]);
  if (result.rowCount !== 1) throw new Error(`membership ${membershipId} holds no admission pin on place ${lock.id}`);
}

/**
 * Keep a curator's admission pin over the question a run asked (#1367): the
 * pin now answers what that run said, so a later run that says the same keeps
 * it silently, and the question is closed. Refused with 409 by the caller when
 * nothing is asked; here a row that is not pinned or not asked writes nothing,
 * and the log row beside it must not say it was kept.
 */
export async function keepAdmissionPin(
  client: PoolClient,
  lock: LockedExperience,
  membershipId: number,
): Promise<void> {
  const result = await client.query(`
      UPDATE ${MEMBERSHIPS} m
      SET admission_pin_verdict = m.admission_question_verdict,
          admission_pin_code = m.admission_question_code,
          admission_pin_evidence = m.admission_question_evidence,
          ${CLEAR_QUESTION},
          updated_at = NOW()
      WHERE m.id = $1 AND m.experience_id = $2
        AND ${claimedSql('m', 'admission')} AND m.admission_questioned_at IS NOT NULL
    `, [membershipId, lock.id]);
  if (result.rowCount !== 1) throw new Error(`membership ${membershipId} holds no asked pin on place ${lock.id}`);
}

/** The codes of a curator's own refusal: kept out, no longer listed by its source, nothing to see (#2650). */
export type CuratorRefusalCode = 'curator' | 'no-longer-listed' | 'nothing-to-see';

/**
 * A curator's refusal of an arrival on the membership: the verdict, its code
 * and the pin. The pin answered an admission (#1367). The curator's own words
 * and reason code are the log's (`arrival_refused`, `kept_out`), so the
 * membership names only whose refusal it is, never a rule's.
 */
export async function refuseOnMembership(
  client: PoolClient,
  lock: LockedExperience,
  membershipId: number,
  code: CuratorRefusalCode,
  curated: string[],
): Promise<void> {
  await client.query(`
      UPDATE ${MEMBERSHIPS} m
      SET admission = 'refused',
          admission_code = $2,
          admission_evidence = NULL,
          curated_fields = $3::varchar[],
          ${pinViewSql(`'admission' = ANY($3::varchar[])`, `'admitted'`, 'NULL', 'NULL')},
          updated_at = NOW()
      WHERE m.id = $1 AND m.experience_id = $4
    `, [membershipId, code, curated, lock.id]);
}

/** What a curator answers about a serial site's parts nobody has read, or turned down. */
export type PartRecordAnswer = 'publish' | 'refuse' | 'restore';

/**
 * A curator's answer about a serial site's parts, written on each part's
 * record in its site (ADR-0213): published, turned down, or taken back. The
 * records are the ones `records` selects (a `SELECT` of record ids, its
 * parameters from `$2` on), of the place `lock` holds: its own record in a
 * whole or a record in it. Only a record the answer is open on is written: an
 * unread one for a publish or a refusal, a turned down one for a take-back.
 * Answers the records it changed.
 */
export async function answerPartRecords(
  client: PoolClient,
  lock: LockedExperience,
  answer: PartRecordAnswer,
  records: { sql: string; params: unknown[] },
): Promise<number[]> {
  const write = {
    publish: {
      set: "curation_state = 'verified', published_at = COALESCE(rec.published_at, NOW())",
      open: partRecordUnreadSql('rec'),
    },
    refuse: {
      set: "admission = 'refused', admission_code = 'curator', admission_evidence = NULL",
      open: partRecordUnreadSql('rec'),
    },
    restore: {
      set: "admission = 'admitted', admission_code = NULL, admission_evidence = NULL",
      open: `NOT ${membershipAdmittedSql('rec')}`,
    },
  }[answer];
  const answered = await client.query<{ id: number }>(
    `UPDATE ${MEMBERSHIPS} rec SET ${write.set}, updated_at = NOW()
      WHERE ${partRecordSql('rec')} AND (rec.whole_id = $1 OR rec.experience_id = $1) AND ${write.open}
        AND rec.id IN (${records.sql})
      RETURNING rec.id`,
    [lock.id, ...records.params],
  );
  return answered.rows.map((row) => row.id);
}

/** A curator's answer to a crowded city: kept in the list, kept in the shadow (ADR-0180). */
export type CrowdingPin = CheckValue<'source_records', 'crowding_pin'>;

/**
 * A curator's crowding pin on the membership (ADR-0180, #2282), or none, which
 * hands the place back to the rule. No run writes the column, so nothing else
 * marks it claimed. The recount around the place follows the write as it
 * commits (`crowding_follows_membership_change`), so no caller asks for one.
 * Whether the membership may take a pin, a place holding works or a type its
 * kind exempts never does, is the caller's to decide under the same lock.
 * Answers the pin it replaced, for the log row beside it.
 */
export async function setCrowdingPin(
  client: PoolClient,
  lock: LockedExperience,
  membershipId: number,
  pin: CrowdingPin | null,
): Promise<{ before: CrowdingPin | null }> {
  const result = await client.query<{ before: CrowdingPin | null }>(
    `WITH old AS (SELECT id, crowding_pin FROM ${MEMBERSHIPS} WHERE id = $1 AND experience_id = $3)
     UPDATE ${MEMBERSHIPS} m SET crowding_pin = $2, updated_at = NOW()
       FROM old WHERE m.id = old.id
     RETURNING old.crowding_pin AS before`,
    [membershipId, pin, lock.id],
  );
  if (result.rows.length !== 1) throw new Error(`membership ${membershipId} is not on place ${lock.id}`);
  return { before: result.rows[0].before };
}

/**
 * The publication on the membership, from the assignments the publish built
 * (`publicationAssignments` in `publishHeldFields.ts`): `verified`, the first
 * publication's date, and the held pointer cleared once nothing is left open.
 */
export async function publishMembership(
  client: PoolClient,
  lock: LockedExperience,
  membershipId: number,
  assignments: readonly string[],
): Promise<void> {
  await client.query(
    `UPDATE ${MEMBERSHIPS}
         SET ${[...assignments, 'updated_at = NOW()'].join(',\n             ')}
         WHERE id = $1 AND experience_id = $2`,
    [membershipId, lock.id],
  );
}

/**
 * Take the held proposal's card away: the pointer is what the card is keyed
 * on, so the caller clears it only once no row of the proposal is left open.
 */
export async function clearHeldPointer(
  client: PoolClient,
  lock: LockedExperience,
  membershipId: number,
): Promise<void> {
  await client.query(
    `UPDATE ${MEMBERSHIPS} SET pending_change_sync_log_id = NULL, updated_at = NOW()
          WHERE id = $1 AND experience_id = $2`,
    [membershipId, lock.id],
  );
}

/**
 * Take away every proposal of the place an answer left with nothing open (#1599).
 *
 * A curator's answer to a held row is recorded by value for the source that
 * proposed it (`recordHeldAnswers`), so a membership whose every held row is
 * answered leaves the queue while its pointer still names the run. Cleared
 * here, under the lock the answer took, only where the proposal held a row the
 * gate kept out and none of those rows is open: a pointer whose rows a curator
 * claimed instead keeps its own question, and another source's proposal of the
 * same value is still that source's to be answered (ADR-0225).
 */
export async function clearAnsweredHeldPointers(client: PoolClient, lock: LockedExperience): Promise<void> {
  // Asked first and written only where there is one, so the common answer —
  // one kind, its own pointer already cleared or still asking — writes nothing.
  const answered = await client.query<{ id: number }>(
    `SELECT m.id FROM ${MEMBERSHIPS} m
      WHERE m.experience_id = $1
        AND m.pending_change_sync_log_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM experience_sync_changes ch
           WHERE ch.experience_id = m.experience_id
             AND ch.sync_log_id = m.pending_change_sync_log_id
             -- The run's newest record of the place, the one its card and the decline read.
             AND ch.id = (SELECT max(c2.id) FROM experience_sync_changes c2
                           WHERE c2.experience_id = m.experience_id AND c2.sync_log_id = m.pending_change_sync_log_id)
             AND (${hasChangeFieldSql('ch', 'cf.held')}
               OR EXISTS (SELECT 1 FROM (VALUES ('locations'), ('treasures')) AS k(kind)
                           CROSS JOIN LATERAL jsonb_array_elements(
                             COALESCE(ch.contents -> k.kind -> 'changed', '[]'::jsonb)) AS c
                           CROSS JOIN LATERAL jsonb_array_elements(c -> 'fields') AS f
                           WHERE (f->>'held')::boolean))
             AND NOT (${heldFieldExistsSql('ch')} OR ${heldPartExistsSql('ch')}))`,
    [lock.id],
  );
  const ids = (answered.rows ?? []).map(row => row.id);
  if (ids.length === 0) return;
  await client.query(
    `UPDATE ${MEMBERSHIPS} SET pending_change_sync_log_id = NULL, updated_at = NOW()
      WHERE id = ANY($1::int[]) AND experience_id = $2`,
    [ids, lock.id],
  );
}

/**
 * Ask again, on the place a separation took the records to, what a curator
 * refused of their values for the original (ADR-0344). The refusal closed the
 * card by clearing the pointer, so each record is pointed again at its source's
 * newest proposal of a value it still reports, on a place readers see. The
 * original's own answer stays with it, and answers nothing here.
 */
export async function askRefusedAgain(
  client: PoolClient, original: LockedExperience, separated: LockedExperience, membershipIds: readonly number[],
): Promise<void> {
  await client.query(
    `UPDATE ${MEMBERSHIPS} rec SET pending_change_sync_log_id = asked.sync_log_id, updated_at = NOW()
       FROM (SELECT DISTINCT ON (m.id) m.id, ch.sync_log_id
               FROM ${MEMBERSHIPS} m
               JOIN experience_sources s ON s.id = m.source_id AND s.requires_curation
              CROSS JOIN LATERAL (SELECT ${refusedFieldsSql('m', '$1::int')} AS fields) refused
               JOIN experience_sync_changes ch ON ch.experience_id = m.experience_id
               JOIN experience_sync_logs run ON run.id = ch.sync_log_id AND run.source_id = m.source_id
              WHERE m.experience_id = $2 AND m.id = ANY($3::int[]) AND m.pending_change_sync_log_id IS NULL
                AND ${membershipVisibleSql('m')}
                AND ${hasChangeFieldSql('ch', 'cf.held AND cf.field = ANY (refused.fields)')}
                AND ${heldFieldExistsSql('ch')}
              ORDER BY m.id, ch.id DESC) asked
      WHERE rec.id = asked.id AND rec.experience_id = $2`,
    [original.id, separated.id, [...membershipIds]],
  );
}

/** Who answered a listing, and the day it ended where they gave one. */
export interface ListingAnswerBy {
  curatorId: number;
  /** The day the listing ended, with a former: Wikidata's or the curator's own; null where it is not known. */
  listingEnd?: SourcedDate | null;
  /** Whether the answer also clears the records' `missing_since`: it answers the flag the run raised. */
  clearFlag: boolean;
}

/**
 * A curator's word on whether a record's source still lists it (ADR-0020,
 * ADR-0217 decision 4), on records of the place the lock holds: its
 * memberships, or its parts' records in it. Written as the records' listings
 * (`listingWriter.ts`), from which the schema derives `source_membership`, in
 * every kind: `former` ends the open listing on the day the curator chose
 * (Liverpool, 21 July 2021), or writes one ended listing whose start is not
 * known on a record with none; `present`, a false alarm on a record judged
 * former, opens it again. A record named that the place does not hold is left
 * alone.
 */
export async function answerListings(
  client: PoolClient,
  lock: LockedExperience,
  recordIds: readonly number[],
  answer: SourceMembership,
  by: ListingAnswerBy,
): Promise<void> {
  const held = await client.query<{ id: number }>(
    `SELECT id FROM ${MEMBERSHIPS} WHERE id = ANY($1::int[]) AND (experience_id = $2 OR whole_id = $2) ORDER BY id`,
    [recordIds, lock.id],
  );
  const ids = held.rows.map((row) => row.id);
  for (const id of ids) {
    if (answer === 'former') await closeListing(client, lock, id, by.listingEnd ?? null, by.curatorId);
    else await reopenListing(client, lock, id, by.curatorId);
  }
  if (by.clearFlag) await clearMissingFlags(client, lock, ids);
}

/**
 * Clear the flag a run raised on the place's records (`missing_since`): a
 * curator's answer to "the source no longer lists it", whichever it is, closes
 * the question on every record it was asked of. Records of another place than
 * the one the lock holds are left as they are.
 */
async function clearMissingFlags(
  client: PoolClient, lock: LockedExperience, recordIds: readonly number[],
): Promise<void> {
  if (recordIds.length === 0) return;
  await client.query(
    `UPDATE ${MEMBERSHIPS} SET missing_since = NULL, updated_at = NOW()
      WHERE id = ANY($1::int[]) AND (experience_id = $2 OR whole_id = $2) AND missing_since IS NOT NULL`,
    [recordIds, lock.id],
  );
}

/** A record's source and the id that source knows the place by. */
export interface RecordKey {
  sourceId: number;
  externalId: string;
}

/**
 * Give a place's record to another source of the same kind (ADR-0293 decision
 * 6): the plaque on Freud's house in Vienna becomes the house, and the record
 * goes from the marker's object to the house's item with its state, its pins and
 * the place's visits. What the old source's last run proposed or asked goes,
 * since that source no longer reads the record. A record that is not this
 * place's any more is not moved, and that throws.
 */
export async function giveRecordToSource(client: PoolClient, lock: LockedExperience, from: RecordKey, to: RecordKey): Promise<void> {
  const result = await client.query(`
      UPDATE ${MEMBERSHIPS}
      SET source_id = $4,
          external_id = $5,
          pending_change_sync_log_id = NULL,
          ${CLEAR_QUESTION},
          updated_at = NOW()
      WHERE experience_id = $1 AND source_id = $2 AND external_id = $3
    `, [lock.id, from.sourceId, from.externalId, to.sourceId, to.externalId]);
  if (result.rowCount !== 1) throw new Error(`${from.externalId} is no record of place ${lock.id}`);
}

/**
 * Take a record off what a reader sees because another place of its kind is the
 * same place now (ADR-0293 decision 6), with the reason the sweep gives a record
 * its run no longer selects. One a curator pinned keeps the curator's word. Answers
 * the membership taken off, for the caller's log, or undefined where none was offered.
 */
export async function standDownRecord(client: PoolClient, lock: LockedExperience, key: RecordKey): Promise<ActMembership | undefined> {
  const { rows } = await client.query(`
      UPDATE ${MEMBERSHIPS} m
      SET admission = 'refused', admission_code = 'not-in-run', admission_evidence = '{}'::jsonb, updated_at = NOW()
      WHERE m.experience_id = $1 AND m.source_id = $2 AND m.external_id = $3 AND m.admission = 'admitted' AND NOT ${claimedSql('m', 'admission')}
      RETURNING m.id AS membership_id, m.kind_id
    `, [lock.id, key.sourceId, key.externalId]);
  return membershipRead(rows[0]);
}

/**
 * Move memberships from one place to another (ADR-0086): every membership of
 * `from` on a merge, or the ones a merge moved, named, on its undo. The place's
 * own listing follows through `derive_place_listing()`, which recomputes both
 * places. The ids moved are the merge's record of them.
 */
export async function moveMemberships(
  client: PoolClient,
  from: LockedExperience,
  to: LockedExperience,
  only?: number[],
): Promise<number[]> {
  const result = await client.query<{ id: number }>(
    `UPDATE ${MEMBERSHIPS} SET experience_id = $2, updated_at = NOW()
      WHERE experience_id = $1 AND ($3::int[] IS NULL OR id = ANY($3::int[]))
      RETURNING id`,
    [from.id, to.id, only ?? null],
  );
  return result.rows.map(row => row.id);
}

/**
 * Move the site's record of its own list line (ADR-0200) from `from` to `to`,
 * as a record of `to` in itself: on a separation of the site's World Heritage
 * membership, whose run writes it, so the line's item and a curator's claim on
 * it go where the list's site goes. A merge back folds it as any record in the
 * folded place (`moveWholeRecords`). Answers the ids moved.
 */
export async function moveSiteLineRecord(
  client: PoolClient,
  from: LockedExperience,
  to: LockedExperience,
): Promise<number[]> {
  const result = await client.query<{ id: number }>(
    `UPDATE ${MEMBERSHIPS} rec SET experience_id = $2, whole_id = $2, updated_at = NOW()
      WHERE rec.experience_id = $1 AND rec.whole_id = $1 AND ${componentRecordSql('rec')}
        AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} held
                         WHERE held.source_id = rec.source_id AND held.whole_id = $2 AND held.experience_id = $2)
      RETURNING rec.id`,
    [from.id, to.id],
  );
  return result.rows.map(row => row.id);
}

/**
 * Move the records whose whole is `from` into the whole `to` (ADR-0198): on a
 * merge, every record in the folded place as a whole; on its undo, the ones
 * the merge moved, named. A serial object is never folded (ADR-0203,
 * narrowed by ADR-0218 decision 13), so what a merge moves is the folded
 * site's record of itself or the parts' records of a folded area or line,
 * which the merge refuses where they leave the survivor a serial object; an
 * undo also moves back the parts' records of a merge made before ADR-0203. A
 * record the survivor's whole already holds of the same source for the same
 * place stays, since a source has one record of a place in a whole. A record
 * of the folded place in itself, which
 * `moveMemberships` has made a record of `to` in `from`, becomes a record of
 * `to` in itself, which claims no part (`refresh_part_relation`); left behind,
 * it would make the survivor a part of the place folded into it. The relation
 * follows each record (`parts_follow_records()`). The ids moved are the
 * merge's record of them, and the undo moves them back after its own
 * memberships, so the place is again recorded in itself.
 */
export async function moveWholeRecords(
  client: PoolClient,
  from: LockedExperience,
  to: LockedExperience,
  only?: number[],
): Promise<number[]> {
  const result = await client.query<{ id: number }>(
    `UPDATE ${MEMBERSHIPS} rec SET whole_id = $2, updated_at = NOW()
      WHERE rec.whole_id = $1 AND ($3::int[] IS NULL OR rec.id = ANY($3::int[]))
        AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} held
                         WHERE held.source_id = rec.source_id AND held.whole_id = $2
                           AND held.experience_id = rec.experience_id)
      RETURNING rec.id`,
    [from.id, to.id, only ?? null],
  );
  return result.rows.map(row => row.id);
}

/**
 * A curator's word on `part` in `whole` (#2118), as a record of the Curators
 * source in the whole beside the sources' records of the pair: `admitted`
 * makes the place a part, `refused` keeps it out while a source still names
 * it. The relation follows the record (`parts_follow_records()`), and a
 * curator's record decides the pair alone (ADR-0198 decision 5), so no run
 * undoes it.
 *
 * One record per curator source, whole and place
 * (`source_records_one_per_whole`): a second word on the pair rewrites the
 * first, keeping its id and key. A new record's key is a curator's own,
 * `curator-<curator>-<record id>`, from the one `nextval` the id takes, so no
 * source listing can name it and two writes never share one. Read and published at
 * once: a person's word waits for no one. Under both places' object locks,
 * taken in the place order (`lockTwoExperiences`), and the region keys the relation's
 * refresh reaches (`lock_place_regions`), so the order stays objects, keys,
 * rows (`db/locks.ts`). Answers the record's id.
 */
export async function setCuratorPartRecord(
  client: PoolClient,
  whole: LockedExperience,
  part: LockedExperience,
  admission: 'admitted' | 'refused',
  curatorId: number,
): Promise<number> {
  const written = await client.query<{ id: number }>(
    `INSERT INTO ${MEMBERSHIPS} AS rec (
       id, experience_id, whole_id, source_id, external_id,
       admission, curated_fields, curation_state, published_at
     )
     SELECT n::int, $2, $1, ${CURATOR_SOURCE_ID}, 'curator-' || $3::int || '-' || n,
            $4::text, ARRAY['admission']::varchar[], 'verified', NOW()
       FROM nextval(pg_get_serial_sequence('${MEMBERSHIPS}', 'id')) AS n
     ON CONFLICT (source_id, whole_id, experience_id) DO UPDATE
        SET admission = EXCLUDED.admission, updated_at = NOW()
     RETURNING rec.id`,
    [whole.id, part.id, curatorId, admission],
  );
  return written.rows[0].id;
}

/**
 * Withdraw a curator's word on `part` in `whole` (#2118): what the sources'
 * records of the pair say stands again — a place no source names leaves the
 * whole, and one a source names is a part again. Under the same locks as
 * `setCuratorPartRecord`. Answers the id withdrawn, or null where there was
 * none.
 */
export async function withdrawCuratorPartRecord(
  client: PoolClient,
  whole: LockedExperience,
  part: LockedExperience,
): Promise<number | null> {
  const withdrawn = await client.query<{ id: number }>(
    `DELETE FROM ${MEMBERSHIPS}
      WHERE source_id = ${CURATOR_SOURCE_ID} AND whole_id = $1 AND experience_id = $2
      RETURNING id`,
    [whole.id, part.id],
  );
  return withdrawn.rows[0]?.id ?? null;
}

/**
 * Move the list line `from` holds in `whole` to `to` (#2527): the record of
 * World Heritage components, with its reference, its ordinal, its gate and
 * the list's view of the line, becomes `to`'s, under the three places' locks.
 * Thessaloniki's line "Rotunda", held by the Arch of Galerius and Rotunda,
 * moved to the Rotunda. Answers the record and its reference, or null where
 * `from` holds no line of `whole`.
 */
export async function movePartLineRecord(
  client: PoolClient,
  whole: LockedExperience,
  from: LockedExperience,
  to: LockedExperience,
): Promise<{ id: number; reference: string } | null> {
  const moved = await client.query<{ id: number; external_id: string }>(
    `UPDATE ${MEMBERSHIPS} rec SET experience_id = $3, updated_at = NOW()
      WHERE rec.whole_id = $1 AND rec.experience_id = $2 AND ${componentRecordSql('rec')}
      RETURNING rec.id, rec.external_id`,
    [whole.id, from.id, to.id],
  );
  const row = moved.rows[0];
  return row ? { id: row.id, reference: row.external_id } : null;
}

/**
 * Whether the membership `sourceId` brought to the place claims its type — the
 * claim a proposal of that source's run meets (ADR-0084: the type within a
 * kind is the membership's, and so is a curator's pin on it).
 */
export async function typeClaimedBy(
  client: PoolClient,
  lock: LockedExperience,
  sourceId: number,
): Promise<boolean> {
  const result = await client.query(
    `SELECT ${claimedSql('m', 'type')} AS claimed FROM ${MEMBERSHIPS} m WHERE m.experience_id = $1 AND m.source_id = $2`,
    [lock.id, sourceId],
  );
  return Boolean(result.rows[0]?.claimed);
}

/**
 * The claims the membership `sourceId` brought to the place holds of
 * `MEMBERSHIP_CLAIMS`: what a proposal of that source's run meets beside the
 * place's own claims, as `claimsFacingSql` reads them in a query. The type
 * within a kind is the membership's (ADR-0084), and so is a corrected World
 * Heritage fact (#2648).
 */
export async function membershipClaimsBy(
  client: PoolClient,
  lock: LockedExperience,
  sourceId: number,
): Promise<string[]> {
  const result = await client.query<{ claims: string[] }>(
    `SELECT COALESCE(array_agg(c.claim), '{}') AS claims
       FROM ${MEMBERSHIPS} m
       CROSS JOIN LATERAL unnest(m.curated_fields) c(claim)
      WHERE m.experience_id = $1 AND m.source_id = $2 AND c.claim = ANY($3::text[])`,
    [lock.id, sourceId, MEMBERSHIP_CLAIMS],
  );
  return result.rows[0]?.claims ?? [];
}

/**
 * A curator's claims on the facts one record holds, added where a curator
 * corrects them (Seville's criteria, #2648) or released where they take the
 * source's value back, so the next run writes it again. The record is named
 * beside its place, so one place's lock is not spent on another's record.
 */
export async function setRecordClaims(
  client: PoolClient,
  lock: LockedExperience,
  recordId: number,
  claims: readonly string[],
  change: 'add' | 'release',
): Promise<void> {
  if (claims.length === 0) return;
  const next = change === 'add'
    ? 'm.curated_fields || ARRAY(SELECT c FROM unnest($3::varchar[]) c WHERE c <> ALL(m.curated_fields))'
    : 'ARRAY(SELECT c FROM unnest(m.curated_fields) c WHERE c <> ALL($3::varchar[]))';
  await client.query(
    `UPDATE ${MEMBERSHIPS} m SET curated_fields = ${next}, updated_at = NOW()
      WHERE m.id = $2 AND m.experience_id = $1`,
    [lock.id, recordId, claims],
  );
}

/**
 * The type within the kind, written on the membership `sourceId` brought, with
 * what becomes of a curator's claim on it: `add` for a curator's own edit,
 * `release` for taking the source's value, `keep` otherwise. Answers the type it
 * replaced and the membership it wrote, with its kind, for the audit row, and
 * `undefined` where the place has no such membership.
 */
export async function setTypeOnSourceMembership(
  client: PoolClient,
  lock: LockedExperience,
  sourceId: number,
  type: unknown,
  claim: 'add' | 'release' | 'keep',
): Promise<{ old: unknown; membership: { id: number; kindId: number } } | undefined> {
  const claims = {
    add: withClaimSql('m', 'type'),
    release: withoutClaimSql('m', 'type'),
    keep: 'm.curated_fields',
  }[claim];
  const result = await client.query(
    `WITH old AS (
       SELECT id, type FROM ${MEMBERSHIPS} WHERE experience_id = $1 AND source_id = $2
     )
     UPDATE ${MEMBERSHIPS} m
        SET type = $3, curated_fields = ${claims}, updated_at = NOW()
       FROM old
      WHERE m.id = old.id
     RETURNING old.type AS old_type, m.id, m.kind_id`,
    [lock.id, sourceId, type],
  );
  const [row] = result.rows;
  return row === undefined ? undefined : { old: row.old_type, membership: { id: row.id, kindId: row.kind_id } };
}

/**
 * A source's conflicting type a curator took (`accept-source`), written on the
 * proposing source's membership with the curator's claim on it released;
 * nothing where the accepted fields hold no type.
 */
export async function acceptTypeOnSourceMembership(
  client: PoolClient,
  lock: LockedExperience,
  sourceId: number,
  accepted: { new: unknown } | undefined,
): Promise<void> {
  if (accepted) await setTypeOnSourceMembership(client, lock, sourceId, accepted.new, 'release');
}

/**
 * A held proposal's type, published onto the membership being published
 * (`publishController.ts`): the run whose proposal it was is that membership's
 * source, since the pointer the card answers is the membership's.
 */
export async function publishTypeOnMembership(
  client: PoolClient,
  lock: LockedExperience,
  membershipId: number,
  held: { value: unknown } | undefined,
): Promise<void> {
  if (!held) return;
  const type = held.value;
  await client.query(
    `UPDATE ${MEMBERSHIPS} SET type = $3, updated_at = NOW() WHERE id = $2 AND experience_id = $1`,
    [lock.id, membershipId, type],
  );
}

/**
 * The membership of a place a curator created by hand, in the kind of the
 * source the curator chose (ADR-0045 decision 4, #822): `verified` and
 * published from the moment it exists, since a person's judgement does not
 * depend on the source's gate. Under the token the manual create's own insert
 * hands back (`insertCuratedExperience`). Its id within the source is the
 * create's `curator-<id>-<ts>` key (`externalId`), which no source listing can ever name,
 * and it carries the type within the kind the curator gave (ADR-0084).
 * Answers the membership and its kind, which the create's log entry names.
 */
export async function insertManualMembership(
  client: PoolClient,
  lock: LockedExperience,
  sourceId: number,
  externalId: string,
  type: string | null,
): Promise<{ id: number; kindId: number }> {
  const inserted = await client.query<{ id: number; kind_id: number }>(`
    INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, type, curation_state, published_at)
    VALUES (
      $1, (SELECT kind_id FROM experience_sources WHERE id = $2), $2, $3,
      $4, 'verified', NOW()
    )
    RETURNING id, kind_id
  `, [lock.id, sourceId, externalId, type]);
  return { id: inserted.rows[0].id, kindId: inserted.rows[0].kind_id };
}

/**
 * A place put into a kind no run offers it in, by a curator from its card
 * (#2035): Haus Schwarzenberg in Berlin is street art no run of Public art
 * finds, filed under no English Wikipedia category and no genre. Admitted, `verified` and
 * published at once, as a manual create's membership is, and pinned on its
 * admission and, where one was given, its type, so a later run's admission
 * sweep leaves it and a run that does list it keeps the curator's type. The pin carries no verdict: no
 * rule answered the place, so a run has nothing to ask again about it.
 *
 * Its id within the source is a Wikidata item the place already carries on
 * another membership, so a run of the kind's source that later lists the item
 * writes this membership rather than a second one. A place with none takes
 * another of its records' keys where that key fits the source's scheme or is
 * a curator's, and otherwise a curator's key of its own
 * (`curator-<curator>-<ms>`, as a manual create's is): a record's key may be
 * another source's id, a World Heritage number or a part's reference, which
 * the record's scheme refuses (ADR-0198).
 * Another place of the source holding that item is the unique violation the
 * handler answers.
 */
export async function insertCuratorKindMembership(
  client: PoolClient,
  lock: LockedExperience,
  sourceId: number,
  type: string | null,
  curatorId: number,
): Promise<number> {
  const inserted = await client.query<{ id: number }>(`
    INSERT INTO ${MEMBERSHIPS} (
      experience_id, kind_id, source_id, external_id, type, admission, curated_fields, curation_state, published_at
    )
    VALUES (
      $1, (SELECT kind_id FROM experience_sources WHERE id = $2), $2,
      COALESCE(
        (SELECT other.external_id FROM ${MEMBERSHIPS} other
          WHERE other.experience_id = $1 AND other.external_id ~ '^Q[0-9]+$'
          ORDER BY other.id LIMIT 1),
        (SELECT other.external_id FROM ${MEMBERSHIPS} other
          WHERE other.experience_id = $1 AND ${kindRecordSql('other')}
            AND (source_id_fits_scheme((SELECT s.id_scheme FROM experience_sources s WHERE s.id = $2), other.external_id)
                 OR source_id_fits_scheme('curator', other.external_id))
          ORDER BY other.id LIMIT 1),
        $4::text
      ),
      $3::text, 'admitted',
      -- A type is claimed only where one was given, so a run may still file one.
      CASE WHEN $3::text IS NULL THEN ARRAY['admission'] ELSE ARRAY['admission', 'type'] END::varchar[],
      'verified', NOW()
    )
    RETURNING id
  `, [lock.id, sourceId, type, `curator-${curatorId}-${Date.now()}`]);
  return inserted.rows[0].id;
}
