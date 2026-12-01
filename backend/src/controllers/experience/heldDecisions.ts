/**
 * Which rows of a held proposal a curator has already answered, in the one place
 * that decides it.
 *
 * A gated run's proposal against a row readers can already see is kept out of the
 * columns and recorded (ADR-0025 decision 5, ADR-0037 for a field of a place or a
 * work). The card has one answer per row rather than one for the whole
 * proposal (#722), and this is the record of those answers: what was answered
 * about, and which of the two answers it was.
 *
 * Recorded **by value**, exactly as a conflict refusal is in
 * experience_conflict_decisions: the readers suppress a row only while the
 * proposal is jsonb-equal to what was answered, so a source that comes back with
 * a different value asks again. A field-level rule would be simpler and would
 * hide the one case a curator must see.
 *
 * Both verdicts, not only the refusal. Publishing the whole card clears
 * pending_change_sync_log_id, which is what takes the card away; publishing one
 * row of six leaves the pointer standing for the other five, and the run's record
 * still says the field it wrote was held. Without a row here that card would go
 * on offering a value it has already applied. The run's record is never rewritten
 * to say otherwise — what a changeset holds is what happened.
 *
 * Readers have to agree about whether one row is still open — the queue's held
 * card, the admin panel's count, the catalogue assertion comparing a danger flag
 * with its tag, and publishing. They agree by sharing these fragments rather than
 * by four spellings of one rule: the comparison is jsonb equality against a value
 * read off the proposal, and a copy of it in JavaScript would compare a
 * re-serialised object instead.
 *
 * One reader deliberately disagrees, and shares the module in order to say so
 * exactly once: `picture-with-nobody-credited` asks `heldFieldRefusedSql` /
 * `heldPartRefusedSql`, because a *published* credit may still be unwritten and
 * one click from being written. That is a different question, not a second
 * spelling of this one — see those functions.
 *
 * Each answer is keyed by what its field is of (ADR-0225 decision 3): the
 * place's own field by neither, a serial site's part by its record in the site
 * (ADR-0213 decision 4), which the entry's reference and name resolve to
 * (`itemRecordSql`), so a line the list renumbers or renames keeps its answer,
 * a museum's work by the work, which the entry's reference names, and any
 * other place's point by the point. An answer about the place's or a work's
 * fact is about the value, whichever kind's run proposed it (#1599): a no to
 * the Apollo's made date AD 120 is a no to Archaeology's AD 120 as well. The type
 * within a kind is the membership's (ADR-0125), so its answer is the proposing
 * source's (`source_id`) and answers no other kind's run. An entry that resolves
 * to nothing any longer, a line the list has since left, asks nothing: there is
 * nothing left for an answer to be about.
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from '../../db/experienceWriter.js';
import type { CheckValue } from '../../db/schema.generated.js';
import type { ContentKind } from '../../services/sync/types.js';
import { tidyLabel } from '@tyr/shared/labels';
import { tidyLabelSql } from '../../services/sync/labelFold.js';
import { answeredValueSql } from '../../services/sync/makerWrites.js';
import { MEMBERSHIPS, partRecordSql } from '../../db/membership.js';
import { CHANGE_FIELDS } from '../../db/changeFields.js';
import { recordedLocationSql } from './partRecord.js';

/** The two answers a curator can give one held row — the column's own CHECK list. */
export type HeldAnswer = CheckValue<'experience_held_decisions', 'answer'>;

/**
 * A held row, as both endpoints and the record name it: the object's own field
 * (kind null) or a field of one part.
 *
 * As the changeset names it: the record names a part and never identifies it.
 * The answer is stored under the record or the work the name resolves to.
 */
export interface HeldRowRef {
  kind: ContentKind | null;
  ref: string | null;
  name: string | null;
  field: string;
}

/**
 * The same row named twice is the same string.
 *
 * JSON rather than a joined string: a name may contain any character a curator or
 * a source can type, and a delimiter that appears inside a value is how two
 * different rows come to share a key.
 */
export function heldRowKey(row: HeldRowRef): string {
  return JSON.stringify([row.kind, row.ref, row.name, row.field]);
}

/**
 * The object's fields that are a kind's rather than the place's: the type
 * within the kind is the membership's (ADR-0084, `publishTypeOnMembership`), so
 * a curator's edit settles only the proposal of the kind it was made in
 * (`heldSettledByEdit.ts`, ADR-0125).
 */
export const KIND_FIELDS: ReadonlySet<string> = new Set(['type']);

/**
 * The answer stands for the run whose proposal is read: an answer about a fact
 * of the place or a work stands for every source's run, and one about a kind's
 * type for its own source's alone (`source_id`, set only on those).
 *
 * @param syncLog SQL expression for the sync log of that run
 */
function answersThisRunSql(syncLog: string): string {
  return `(d.source_id IS NULL OR d.source_id = (SELECT l.source_id FROM experience_sync_logs l WHERE l.id = ${syncLog}))`;
}

/**
 * The answer `d` is about the place's own field the field row `cf` proposes,
 * and the value it proposes.
 *
 * COALESCE for the reason the conflict query has it: a proposal can carry no
 * value at all — a source that stops publishing a key proposes undefined, which
 * the record leaves as SQL NULL — and the answer stores a jsonb null for it.
 * Comparing against SQL NULL would answer NULL rather than true, so that class
 * of card would come back after an answer that reported success.
 */
function objectAnswerSql(experience: string, syncLog: string, cf: string): string {
  return `d.experience_id = ${experience}
         AND d.record_id IS NULL AND d.treasure_id IS NULL AND d.location_id IS NULL
         AND d.field = ${cf}.field
         AND ${answeredValueSql(`${cf}.field`, 'd.value', `${cf}.new`)}
         AND ${answersThisRunSql(syncLog)}`;
}

/**
 * Whether the curator has answered what this field row proposes for the
 * object's own field.
 *
 * @param experience SQL expression for the experience id (e.id, ch.experience_id)
 * @param syncLog SQL expression for the sync log of the run whose proposal it is
 * @param cf SQL alias of the `experience_sync_change_fields` row
 */
export function heldFieldAnsweredSql(experience: string, syncLog: string, cf = 'cf'): string {
  return `EXISTS (SELECT 1 FROM experience_held_decisions d WHERE ${objectAnswerSql(experience, syncLog, cf)})`;
}

/**
 * The same question narrowed to a **refusal**, for the one reader that needs it.
 *
 * Answered and refused are the same thing to the queue — either way the row has
 * left the card — but not to `picture-with-nobody-credited`. On a card filed
 * before ADR-0039, publishing the object's source-data row while its picture is
 * still open and different deliberately withholds the run's credit (`publishHeldFields.ts`, `creditPin`:
 * "a prior publication is deliberately not a fourth shape"), and publishing the
 * picture afterwards finishes what that call had to leave. So a *published*
 * credit may still be waiting on a curator, and reading it as settled would
 * send an admin to go and find a photographer the queue is one click from
 * naming. A refusal is the only answer after which nothing will come.
 */
export function heldFieldRefusedSql(experience: string, syncLog: string, cf = 'cf'): string {
  return `EXISTS (SELECT 1 FROM experience_held_decisions d
                   WHERE ${objectAnswerSql(experience, syncLog, cf)} AND d.answer = 'refused')`;
}

/**
 * The record of a serial site's part that a held row names, as an SQL
 * expression (ADR-0213 decision 4): the part's record in the object
 * `experience` under the row's reference, a record whose part or view carries
 * the row's name first, since a component crossing a border is listed once per
 * country under one number. NULL for a row of any other kind of part, and for
 * one no record answers: a changeset filed under a reference the line has
 * since left.
 *
 * @param ref SQL expression for the row's reference
 * @param name SQL expression for the row's name
 */
export function itemRecordSql(experience: string, kind: string, ref: string, name: string): string {
  return `(CASE WHEN ${kind} = 'locations' THEN (
      SELECT ir.id FROM ${MEMBERSHIPS} ir JOIN experiences ip ON ip.id = ir.experience_id
       WHERE ir.whole_id = ${experience} AND ${partRecordSql('ir')}
         AND lower(ir.external_id) = lower(${ref})
       ORDER BY (${tidyLabelSql('ip.name')} = ${tidyLabelSql(name)}
                 OR ${tidyLabelSql('ir.reported_name')} = ${tidyLabelSql(name)}) IS TRUE DESC, ir.id
       LIMIT 1) END)`;
}

/** The work a held row of a museum's works names, by the item its reference is: NULL for any other kind. */
function itemWorkSql(kind: string, ref: string): string {
  return `(CASE WHEN ${kind} = 'treasures' THEN (SELECT iw.id FROM treasures iw WHERE iw.external_id = ${ref}) END)`;
}

/**
 * The point a held row of any other place's points names, where no record of
 * the site gives it: the point the card opens and publishing writes
 * (`recordedLocationSql`), by its reference and its name, and only where that
 * rule can tell it from a sibling. Maman's casts share the reference Q180887,
 * so the name the run saw is what says which cast.
 */
function itemLocationSql(experience: string, kind: string, ref: string, name: string, record: string): string {
  return `(CASE WHEN ${kind} = 'locations' AND ${record} IS NULL THEN (
      SELECT pt.id FROM (${recordedLocationSql({ experienceId: experience, ref, name })}) AS pt WHERE pt.identified) END)`;
}

/**
 * What a part's answer is keyed by: its record for a serial site's part, the
 * work for a museum's, the point for any other place's point.
 */
function partKeySql(experience: string, kind: string, item: string): { record: string; work: string; location: string } {
  const ref = `(${item}->'item'->>'ref')`;
  const name = `(${item}->'item'->>'name')`;
  const record = itemRecordSql(experience, kind, ref, name);
  return { record, work: itemWorkSql(kind, ref), location: itemLocationSql(experience, kind, ref, name, record) };
}

/** The answer `d` is about the part the contents entry `item` names, and the value its field `entry` proposes. */
function partAnswerSql(experience: string, kind: string, item: string, entry: string, syncLog: string): string {
  const key = partKeySql(experience, kind, item);
  return `d.experience_id = ${experience}
         AND (d.record_id = ${key.record} OR d.treasure_id = ${key.work} OR d.location_id = ${key.location})
         AND d.field = ${entry}->>'field'
         AND d.value = COALESCE(${entry}->'new', 'null'::jsonb)
         AND ${answersThisRunSql(syncLog)}`;
}

/**
 * The part the entry names resolves to nothing an answer could be about: no
 * record of the site's for a point, no work for a museum's work. Such an entry
 * is not asked, and Catalogue Checks lists it (`held-part-with-nothing-to-answer`)
 * rather than letting the proposal drop out of sight.
 */
export function partGoneSql(experience: string, kind: string, item: string): string {
  const key = partKeySql(experience, kind, item);
  return `(${key.record} IS NULL AND ${key.work} IS NULL AND ${key.location} IS NULL)`;
}

/**
 * The same question for a field of one of the object's parts. A part the
 * entry no longer resolves to is not asked about.
 *
 * @param experience SQL expression for the experience id
 * @param kind SQL expression for the contents kind the part was filed under
 * @param syncLog SQL expression for the sync log of the run whose proposal it is
 * @param item SQL alias of the jsonb contents entry (it carries item.ref, item.name)
 * @param entry SQL alias of the jsonb field element inside it
 */
export function heldPartAnsweredSql(experience: string, kind: string, syncLog: string, item = 'c', entry = 'f'): string {
  return `(${partGoneSql(experience, kind, item)} OR EXISTS (
      SELECT 1 FROM experience_held_decisions d WHERE ${partAnswerSql(experience, kind, item, entry, syncLog)}))`;
}

/** A part's row narrowed to a refusal, for the reason `heldFieldRefusedSql` gives. */
export function heldPartRefusedSql(experience: string, kind: string, syncLog: string, item = 'c', entry = 'f'): string {
  return `(${partGoneSql(experience, kind, item)} OR EXISTS (
      SELECT 1 FROM experience_held_decisions d
       WHERE ${partAnswerSql(experience, kind, item, entry, syncLog)} AND d.answer = 'refused'))`;
}

/**
 * Which answer stands against this field row, or against this field of a part.
 *
 * The verdict and not merely the fact of one, because the two are different
 * instructions to a writer: publishing a row means the column already holds the
 * run's value, refusing it means the column must never come to hold it. The
 * credit rule reads this to tell those apart on a card answered one row at a
 * time (#722).
 */
function answerOfSql(where: string): string {
  return `(SELECT d.answer FROM experience_held_decisions d WHERE ${where} LIMIT 1)`;
}

/**
 * Every held row of one proposal that already carries an answer, with it.
 *
 * Read once per call, inside the caller's transaction, and matched in TypeScript
 * by name alone — the value comparison stays in SQL, where jsonb equality lives.
 * Both endpoints filter their work by this set, so an answered row is never
 * written again by the object-level button and never counted as something the
 * call left open.
 *
 * Both levels in one statement, and the object's arm carries a NULL kind so the
 * two sides of the UNION have one shape. A part the entry no longer resolves to
 * reads as refused: nothing is written to it, and nothing will come.
 */
export async function answeredHeldRows(
  client: PoolClient, experienceId: number, syncLogId: number,
): Promise<Map<string, HeldAnswer>> {
  const result = await client.query(
    `SELECT NULL::text AS kind, NULL::text AS ref, NULL::text AS name, cf.field,
            ${answerOfSql(objectAnswerSql('ch.experience_id', 'ch.sync_log_id', 'cf'))} AS answer
       FROM experience_sync_changes ch
       JOIN ${CHANGE_FIELDS} cf ON cf.change_id = ch.id AND cf.held
      WHERE ch.experience_id = $1 AND ch.sync_log_id = $2
        AND ${heldFieldAnsweredSql('ch.experience_id', 'ch.sync_log_id')}
      UNION ALL
     SELECT k.kind, c->'item'->>'ref', c->'item'->>'name', f->>'field',
            COALESCE(${answerOfSql(partAnswerSql('ch.experience_id', 'k.kind', 'c', 'f', 'ch.sync_log_id'))},
                     'refused') AS answer
       FROM experience_sync_changes ch
       CROSS JOIN (VALUES ('locations'), ('treasures')) AS k(kind)
       CROSS JOIN LATERAL jsonb_array_elements(
         COALESCE(ch.contents -> k.kind -> 'changed', '[]'::jsonb)) AS c
       CROSS JOIN LATERAL jsonb_array_elements(c -> 'fields') AS f
      WHERE ch.experience_id = $1 AND ch.sync_log_id = $2
        AND (f->>'held')::boolean
        AND ${heldPartAnsweredSql('ch.experience_id', 'k.kind', 'ch.sync_log_id')}`,
    [experienceId, syncLogId],
  );
  return new Map(result.rows.map(row => [
    heldRowKey({
      kind: row.kind as ContentKind | null,
      ref: row.ref as string | null,
      name: row.name as string | null,
      field: row.field as string,
    }),
    row.answer as HeldAnswer,
  ]));
}

/** Whether a field's value is a name: the object's, a language of its local names, a work's makers, a part's. */
function namesAName(field: string): boolean {
  return field === 'name' || field === 'artists' || field.startsWith('nameLocal.');
}

/**
 * A recorded value as the catalogue stores a name: a string tidied, a list's
 * strings tidied, anything else as it is. Shared with the claimed field's
 * refusal (`recordConflictRefusals`), which is matched by value the same way.
 */
export function tidyNameValue(field: string, value: unknown): unknown {
  if (!namesAName(field)) return value;
  if (typeof value === 'string') return tidyLabel(value);
  if (Array.isArray(value)) return value.map(item => (typeof item === 'string' ? tidyLabel(item) : item));
  return value;
}

/**
 * Record what a curator answered, replacing any standing answer about the same
 * row.
 *
 * One row per place, part (its record, work or point), field and, for a kind's
 * type, proposing source: this is the standing answer, not a history. Who answered what and when is the curation
 * log's, written in the same transaction by every caller.
 *
 * Replaced rather than kept because the newer answer is the one that holds: a
 * curator who refuses a value and later publishes the same one has changed their
 * mind, and two rows would leave the readers asking which.
 *
 * The value is the caller's to supply and the caller reads it off the locked
 * proposal — never off the request. A client naming what it answers could
 * disagree with what the source is actually proposing, and the readers compare by
 * equality, so an answer about a value nobody proposed would silence nothing
 * while looking like one. With no run's proposal (`syncLogId` null) nothing was
 * written from one, and there is nothing to record.
 */
export async function recordHeldAnswers(
  client: PoolClient,
  experienceId: number,
  userId: number,
  answer: HeldAnswer,
  rows: ReadonlyArray<{ row: HeldRowRef; value: unknown }>,
  syncLogId: number | null,
): Promise<void> {
  if (syncLogId === null) return;
  for (const { row, value } of rows) {
    // A part is answered by its record or its work (ADR-0225 decision 3),
    // resolved from the name the changeset gives it, tidied as the catalogue
    // stores a name (`tidyLabel`, #835). One it no longer resolves to is asked
    // about by no reader, so there is nothing to record.
    const name = row.name === null ? null : tidyLabel(row.name);
    const record = itemRecordSql('$1::int', '$2::text', '$3::text', '$4::text');
    const key = row.kind === null ? null : (await client.query<{ record: number | null; work: number | null; location: number | null }>(
      `SELECT ${record} AS record, ${itemWorkSql('$2::text', '$3::text')} AS work,
              ${itemLocationSql('$1::int', '$2::text', '$3::text', '$4::text', record)} AS location`,
      [experienceId, row.kind, row.ref, name],
    )).rows[0];
    if (key !== null && (key === undefined || (key.record === null && key.work === null && key.location === null))) continue;
    await client.query(
      `INSERT INTO experience_held_decisions
              (experience_id, record_id, treasure_id, location_id, field, answer, value, decided_by, source_id)
       VALUES ($1, $2, $3, $9, $4, $5, $6::jsonb, $7,
               CASE WHEN $10::boolean THEN (SELECT source_id FROM experience_sync_logs WHERE id = $8) END)
       ON CONFLICT ON CONSTRAINT experience_held_decisions_key
       DO UPDATE SET answer = EXCLUDED.answer,
                     value = EXCLUDED.value,
                     decided_by = EXCLUDED.decided_by,
                     decided_at = NOW()`,
      [experienceId, key?.record ?? null, key?.work ?? null, row.field, answer,
        JSON.stringify(tidyNameValue(row.field, value ?? null)), userId, syncLogId, key?.location ?? null,
        row.kind === null && KIND_FIELDS.has(row.field)],
    );
  }
}

/**
 * Move a place's answers to held fields to another place on a merge, or the
 * ones a merge moved back on its undo (ADR-0086 decision 4): an answer goes
 * with the proposals it answers. An answer keyed by a part's record in the
 * place it leaves is keyed by the receiving place's record of the same part
 * from the same source, where that place holds one: a merge leaves the folded
 * site's record of a part the survivor already records where it is
 * (`moveWholeRecords`), and the proposals moved with the answer are read
 * against the survivor's record. The same rule takes it back on the undo.
 * Where the receiving place already holds an answer to the same field, of
 * that record or the same named part, its own stands and the moving one stays
 * where it is.
 */
export async function moveHeldDecisions(
  client: PoolClient,
  from: LockedExperience,
  to: LockedExperience,
  only?: number[],
): Promise<number[]> {
  const result = await client.query<{ id: number }>(
    `WITH moving AS (
       SELECT f.id, COALESCE(
                (SELECT tr.id FROM ${MEMBERSHIPS} fr
                   JOIN ${MEMBERSHIPS} tr ON tr.whole_id = $2 AND tr.experience_id = fr.experience_id
                                         AND tr.source_id = fr.source_id
                  WHERE fr.id = f.record_id AND fr.whole_id IS DISTINCT FROM $2
                  ORDER BY tr.id LIMIT 1),
                f.record_id) AS record_id
         FROM experience_held_decisions f
        WHERE f.experience_id = $1 AND ($3::int[] IS NULL OR f.id = ANY($3::int[])))
     UPDATE experience_held_decisions f SET experience_id = $2, record_id = m.record_id
       FROM moving m
      WHERE f.id = m.id
        AND NOT EXISTS (
          SELECT 1 FROM experience_held_decisions s
           WHERE s.experience_id = $2 AND s.field = f.field AND s.source_id IS NOT DISTINCT FROM f.source_id
             AND s.record_id IS NOT DISTINCT FROM m.record_id
             AND s.treasure_id IS NOT DISTINCT FROM f.treasure_id
             AND s.location_id IS NOT DISTINCT FROM f.location_id)
      RETURNING f.id`,
    [from.id, to.id, only ?? null],
  );
  return result.rows.map(row => row.id);
}
