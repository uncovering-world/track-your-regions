/**
 * What a run writes of a place's subject lines (#2650, ADR-0225 decision 11):
 * whom it commemorates and what it depicts, read by Public art's and Monuments
 * & memorials' runs alone (`SUBJECT_LINE_SOURCE_IDS`, #2144) and written as
 * rows through `db/subjectWriter.ts`. No other run reads a line; another
 * run takes one off only once no reader stands behind it (below).
 *
 * Each line is decided on its own, as one field (`SUBJECT_LINE_FIELDS`):
 *
 * - **A curator's claimed line is theirs** (`subjects.commemorates` in the
 *   place's claims): the run writes nothing over it, and a reading naming other
 *   subjects is filed as a conflict for the curator to take or leave
 *   (`accept-source`). India Gate's "nobody", a curator's empty line, is one.
 * - **A subject stands on one line** (#2421, #2436): a line the run writes
 *   beside a curator's claimed other line leaves out whoever that line lists,
 *   and is not written where that leaves it naming nobody. Big Vishnu's curator
 *   listed Vishnu under *Depicts*; a run reading Vishnu and Garuda as
 *   commemorated writes *Commemorates: Garuda*.
 * - **Under the gate**, on a place a reader sees, a reading naming other
 *   subjects than the line is held for a curator and not written; anywhere else
 *   it is written. A reading naming the same items in the same roles
 *   (`sameSubjects`) asks nothing, and refreshes a label or an article where the
 *   gate does not hold the place.
 * - **A reading that names nobody writes no line**, and takes off a line the
 *   runs wrote, through the same gate: a run's line always names someone, and
 *   only a curator's may be empty.
 * - **A line is kept while a reader stands behind it** (ADR-0190): a run of a
 *   source that reads no line sends none and leaves the place's lines alone
 *   while a Public art or Monuments & memorials membership stands on the place
 *   and admits it. Once none does, that run proposes taking off the lines the
 *   runs wrote, through the same gate, as a removal: a memorial church
 *   Monuments & memorials refused keeps no "Commemorates" line under Places of
 *   worship that no run would ever correct. A curator's claimed line stays.
 */

import type { PoolClient } from 'pg';
import {
  commemoratesOf, depictsOf, sameSubjects, subjectLineOf, SUBJECT_LINE_FIELDS, SUBJECT_LINE_SOURCE_IDS, SUBJECT_LINES,
  type Commemorates, type Depicts, type SubjectLine,
} from '@tyr/shared/commemorates';
import { jsonEquals } from '@tyr/shared/equality';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { MEMBERSHIPS, membershipAdmittedSql } from '../../db/membership.js';
import { viewStandsSql } from '../../db/sourceViews.js';
import { placeSubjectLines, writeSubjectLines, type HeldLines, type LineWrite } from '../../db/subjectWriter.js';
import type { ChangeSetResult, FieldChange } from './changeSet.js';

/** A run's reading of one place's two lines (`places/commemorates.ts`): null where no step names anyone. */
export interface SubjectReading {
  commemorates: Commemorates | null;
  depicts: Depicts | null;
}

/** What the gate needs to know of the run and the place. */
export interface SubjectGate {
  sourceId: number;
  /** The gate holds the place's rewrites for a curator (`was_held`, `experienceUpsert.ts`). */
  held: boolean;
  /** The place's claims (`experiences.curated_fields`). */
  claimed: readonly string[];
}

export interface SubjectDecision {
  /** The lines the run writes; a null value takes a line off. */
  write: Partial<Record<SubjectLine, LineWrite>>;
  /** What it filed, by bucket, as `computeChangeSet` files a field. */
  written: FieldChange[];
  held: FieldChange[];
  claimed: FieldChange[];
}

const OTHER: Readonly<Record<SubjectLine, SubjectLine>> = { commemorates: 'depicts', depicts: 'commemorates' };

/** Whether a curator's claim holds a line: claimed, and still on the place. */
const claimedLine = (stored: HeldLines, gate: SubjectGate, line: SubjectLine): boolean =>
  stored[line] !== undefined && gate.claimed.includes(SUBJECT_LINE_FIELDS[line]);

/** The reading of one line, less whoever a curator's claimed other line lists, or null where that leaves nobody. */
function readingOf(stored: HeldLines, reading: SubjectReading, gate: SubjectGate, line: SubjectLine): Commemorates | null {
  const read = reading[line];
  if (!read || !claimedLine(stored, gate, OTHER[line])) return read;
  const elsewhere = new Set(stored[OTHER[line]]!.value.subjects.map((subject) => subject.item));
  const subjects = read.subjects.filter((subject) => !elsewhere.has(subject.item));
  return subjects.length > 0 ? { ...read, subjects } : null;
}

const entry = (line: SubjectLine, old: Commemorates | null, next: Commemorates | null, buckets: Pick<FieldChange, 'curatedConflict' | 'held'>): FieldChange =>
  ({ field: SUBJECT_LINE_FIELDS[line], old, new: next, significance: 'minor', ...buckets });

/** One line through the gate, filed on `decision`: `old` as the place holds it, `next` as the run reads it. */
function decideLine(
  decision: SubjectDecision, line: SubjectLine, old: Commemorates | null, next: Commemorates | null, gate: SubjectGate, claimed: boolean,
): void {
  if (claimed) {
    if (!sameSubjects(old, next)) decision.claimed.push(entry(line, old, next, { curatedConflict: true, held: false }));
    return;
  }
  if (old === null && next === null) return;
  if (sameSubjects(old, next)) {
    if (!gate.held && !jsonEquals(old, next)) decision.write[line] = { value: next, sourceId: gate.sourceId };
    return;
  }
  if (gate.held) {
    decision.held.push(entry(line, old, next, { curatedConflict: false, held: true }));
    return;
  }
  decision.write[line] = { value: next, sourceId: gate.sourceId };
  decision.written.push(entry(line, old, next, { curatedConflict: false, held: false }));
}

/**
 * The gate over one place's lines: what the run writes, holds and files as a
 * conflict. `stored` is what the place holds, read under its lock. Pure.
 */
export function decideSubjects(stored: HeldLines, reading: SubjectReading, gate: SubjectGate): SubjectDecision {
  const decision: SubjectDecision = { write: {}, written: [], held: [], claimed: [] };
  for (const line of SUBJECT_LINES) {
    decideLine(decision, line, stored[line]?.value ?? null, readingOf(stored, reading, gate, line), gate, claimedLine(stored, gate, line));
  }
  return decision;
}

/**
 * Whether a run of `sourceId` proposes taking off the place's lines (ADR-0190):
 * it reads no line, the place holds one, and no reading source's membership
 * stands on the place and admits it. A refused membership stays listed, so
 * standing alone is not enough: a reader that refused the place stands behind
 * nothing it read.
 */
export async function nobodyStandsBehind(query: Pick<PoolClient, 'query'>, placeId: number, sourceId: number): Promise<boolean> {
  if (SUBJECT_LINE_SOURCE_IDS.includes(sourceId)) return false;
  const result = await query.query<{ orphaned: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM experience_subject_lines WHERE experience_id = $1)
        AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} m
                         WHERE m.experience_id = $1 AND m.source_id = ANY($2::int[])
                           AND ${viewStandsSql('m')} AND ${membershipAdmittedSql('m')}) AS orphaned`,
    [placeId, [...SUBJECT_LINE_SOURCE_IDS]],
  );
  return result.rows[0]?.orphaned === true;
}

/** The reading of a run no reader stands behind: nobody, except on a line a curator claimed, which is theirs. Pure. */
export function readingOfNobody(stored: HeldLines, claimed: readonly string[]): SubjectReading {
  const kept = (line: SubjectLine) => (claimed.includes(SUBJECT_LINE_FIELDS[line]) ? stored[line]?.value ?? null : null);
  return { commemorates: kept('commemorates'), depicts: depictsOf(kept('depicts')) };
}

/**
 * Write what the gate lets through of a place's lines, under the place's lock:
 * the run's reading, or, where it sends none (`nobodyStandsBehind`), nobody.
 * Answers the decision, whose changes the caller files on the run's change set.
 */
export async function writeSubjects(
  client: PoolClient, lock: LockedExperience, reading: SubjectReading | undefined, gate: SubjectGate,
): Promise<SubjectDecision> {
  const stored = await placeSubjectLines(client, lock.id);
  const decision = decideSubjects(stored, reading ?? readingOfNobody(stored, gate.claimed), gate);
  await writeSubjectLines(client, lock, decision.write);
  return decision;
}

/** The run's change set with what it wrote, held and was refused of a place's lines. */
export function withSubjectChanges(changeSet: ChangeSetResult, decision: SubjectDecision | undefined): ChangeSetResult {
  if (!decision || (decision.written.length === 0 && decision.held.length === 0 && decision.claimed.length === 0)) return changeSet;
  return {
    ...changeSet,
    changedFields: [...changeSet.changedFields, ...decision.written],
    heldFields: [...changeSet.heldFields, ...decision.held],
    curatedConflicts: [...changeSet.curatedConflicts, ...decision.claimed],
    // Only what was written makes a row updated, as in `computeChangeSet`: a held row stays unchanged.
    changeType: changeSet.changeType === 'unchanged' && decision.written.length > 0 ? 'updated' : changeSet.changeType,
    significance: changeSet.significance ?? 'minor',
  };
}

/**
 * The change set with what the run would write and hold of a place's lines,
 * unwritten: a preview's. `placeId` is null for a place the run would create,
 * which holds no line.
 */
export async function previewSubjects(
  query: Pick<PoolClient, 'query'>, placeId: number | null, changeSet: ChangeSetResult, reading: SubjectReading | undefined, gate: SubjectGate,
): Promise<ChangeSetResult> {
  if (placeId === null) return reading ? withSubjectChanges(changeSet, decideSubjects({}, reading, gate)) : changeSet;
  if (!reading && !(await nobodyStandsBehind(query, placeId, gate.sourceId))) return changeSet;
  const stored = await placeSubjectLines(query, placeId);
  return withSubjectChanges(changeSet, decideSubjects(stored, reading ?? readingOfNobody(stored, gate.claimed), gate));
}

/** Whether a change record's field is one of the subject lines (`SUBJECT_LINE_FIELDS`). */
export const isSubjectLineField = (field: string): boolean => subjectLineOf(field) !== null;

/** A run's proposed value of a line, as its change record holds it. */
const proposedLine = (line: SubjectLine, value: unknown): Commemorates | null =>
  (line === 'commemorates' ? commemoratesOf(value) : depictsOf(value));

/** A proposed line's value as a change record names it, by line. */
export type ProposedLines = Partial<Record<SubjectLine, Commemorates | null>>;

/** The proposed lines among a change record's fields. */
export function proposedLines(fields: ReadonlyArray<{ field: string; new?: unknown }>): ProposedLines {
  const out: ProposedLines = {};
  for (const { field, new: value } of fields) {
    const line = subjectLineOf(field);
    if (line) out[line] = proposedLine(line, value);
  }
  return out;
}

/**
 * The writes of the lines a curator took from a run, as that run would have
 * written them (`sourceId`): the publish of a held line and the accept of the
 * source's against a claim. A subject stands on one line (#2421): where one
 * line is taken and not the other, it leaves out whoever the other lists, and
 * a line left naming nobody is taken off. The other line is read as the place
 * holds it, or as the same proposal still offers it where that change is open
 * (`open`, #2476), so publishing two lines one at a time leaves what publishing
 * them together does: the line the proposal moves a subject off gives it up
 * now, since the one-line index lets no subject stand on both. Pure.
 */
export function takenLineWrites(
  stored: HeldLines, sourceId: number, taken: ProposedLines, open: ProposedLines = {},
): Partial<Record<SubjectLine, LineWrite>> {
  const lines = SUBJECT_LINES.filter((line) => line in taken);
  const write: Partial<Record<SubjectLine, LineWrite>> = {};
  for (const line of lines) write[line] = { value: taken[line] ?? null, sourceId };
  if (lines.length !== 1) return write;
  const [line] = lines;
  const other = OTHER[line];
  const kept = other in open ? open[other] ?? null : stored[other]?.value ?? null;
  const elsewhere = new Set(kept?.subjects.map((subject) => subject.item) ?? []);
  const value = taken[line] ?? null;
  const subjects = value?.subjects.filter((subject) => !elsewhere.has(subject.item)) ?? [];
  write[line] = { value: value && subjects.length > 0 ? { ...value, subjects } : null, sourceId };
  const moved = new Set(subjects.map((subject) => subject.item));
  const held = stored[other];
  if (other in open && held && held.value.subjects.some((subject) => moved.has(subject.item))) {
    const left = held.value.subjects.filter((subject) => !moved.has(subject.item));
    write[other] = { value: left.length > 0 ? { ...held.value, subjects: left } : null, sourceId: held.sourceIds[0] ?? sourceId };
  }
  return write;
}

/** Write the lines a curator took from a run (`takenLineWrites`), under the place's lock. Answers what was written. */
export async function writeTakenLines(
  client: PoolClient, lock: LockedExperience, sourceId: number, taken: ProposedLines, open: ProposedLines = {},
): Promise<Partial<Record<SubjectLine, LineWrite>>> {
  if (Object.keys(taken).length === 0) return {};
  const write = takenLineWrites(await placeSubjectLines(client, lock.id), sourceId, taken, open);
  await writeSubjectLines(client, lock, write);
  return write;
}

/** The held lines a publish takes (`publishHeldFields.ts`), and the other line as its proposal still offers it. */
export interface PublishedLines {
  taken: ProposedLines;
  open: ProposedLines;
}

/**
 * A line a write reached beyond those taken, as it was written: the other
 * line, giving up what the taken one moved (#2476). Its own held change stays
 * open, so it is no source's value the curator took; the trail names it apart.
 */
export interface ReconciledLine {
  field: string;
  written: Commemorates | null;
}

/** The lines a write reached beyond those taken (`ReconciledLine`), or none, for the trail to leave out. */
export function otherLinesWritten(write: Partial<Record<SubjectLine, LineWrite>>, taken: ProposedLines): ReconciledLine[] | undefined {
  const lines = SUBJECT_LINES.filter((line) => write[line] !== undefined && !(line in taken))
    .map((line) => ({ field: SUBJECT_LINE_FIELDS[line], written: write[line]!.value }));
  return lines.length > 0 ? lines : undefined;
}

/**
 * The held lines a curator published, written as the run of the membership
 * being published would have. Answers the other line where the write reached
 * it, for the publish's trail.
 */
export async function publishSubjects(
  client: PoolClient, lock: LockedExperience, sourceId: number, lines: PublishedLines | undefined,
): Promise<ReconciledLine[] | undefined> {
  if (!lines) return undefined;
  return otherLinesWritten(await writeTakenLines(client, lock, sourceId, lines.taken, lines.open), lines.taken);
}
