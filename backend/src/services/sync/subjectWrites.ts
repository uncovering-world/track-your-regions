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
 * - **A first line on a place that shows none, and a line the check against
 *   the article took a subject off, ask no curator** (#3365, ADR-0295 decision
 *   8, `linePass`): on a held place the first is written as
 *   `first-commemorates`, and the second as `commemorates-checked`, each named
 *   so in the history, where the run checks its lines (`SubjectReading.dropped`).
 *   A line a curator claimed, or confirmed by answering a proposal of it since
 *   it was written, is not touched, and a value a curator refused stays held
 *   (`curatorLines.ts`). A change the check did not make is held as any other,
 *   and so is a name on a line it was not asked about (`SubjectReading.checked`).
 *   *Depicts* follows in the same write as far as the change moves a subject
 *   between the two lines (`depictsBeside`), since a subject stands on one. A
 *   line of a famous person's life passes neither way (`namesALife`).
 * - **A reading that names nobody writes no line**, and takes off a line the
 *   runs wrote, through the same gate: a run's line always names someone, and
 *   only a curator's may be empty.
 * - **A line the pass could not read stands** (`SubjectReading.unread`): a
 *   lead its models could not be asked about, or read differently (#2692),
 *   says nothing new, so the place's line is neither written nor taken off:
 *   only an agreed reading changes it, an agreed "nobody" included. A typo
 *   fixed in the Soviet War Memorial's lead takes no line off the memorial.
 *   A proposal of it an earlier pass held and nobody has answered is filed
 *   again under this run, so the curator's question stays asked where the
 *   pointer moves, unless it names a subject the check dropped. A dropped
 *   subject leaves such a line too (`withoutDropped`): the Vaillancourt
 *   Fountain's sculptor goes, though no later step could be read.
 * - **What a famous person did at their marker is no question of its own**
 *   or when (`acts`, `near` and the years, ADR-0279, ADR-0280): two values that differ there alone name the
 *   same subjects, so the run refreshes them as it does a label. Where the run
 *   read no acts, article or description of a person, it writes those the line
 *   holds (`withHeldFacts`).
 * - **A line is kept while a reader stands behind it** (ADR-0190): a run of a
 *   source that reads no line sends none and leaves the place's lines alone
 *   while a Public art or Monuments & memorials membership stands on the place
 *   and admits it. Once none does, that run proposes taking off the lines the
 *   runs wrote, through the same gate, as a removal: a memorial church
 *   Monuments & memorials refused keeps no "Commemorates" line under Places of
 *   worship that no run would ever correct. A curator's claimed line stays.
 * - **Whose place it was stands against a monument's run** (ADR-0293): a place
 *   has one *Commemorates* line, and Famous people's places takes its name from
 *   it. While a source of that kind stands on the place and admits it, a run of
 *   Public art or Monuments & memorials leaves a line naming a life as it is
 *   (`withLifeStanding`), or the two would write over each other for ever.
 */

import type { PoolClient } from 'pg';
import {
  commemoratesOf, depictsOf, LIFE_SOURCE_IDS, lifeOf, namesALife, sameSubjects, subjectLineOf, SUBJECT_LINE_FIELDS, SUBJECT_LINE_SOURCE_IDS, SUBJECT_LINES,
  type CommemoratedSubject, type Commemorates, type Depicts, type SubjectLine,
} from '@tyr/shared/commemorates';
import { jsonEquals } from '@tyr/shared/equality';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { CHANGE_FIELDS } from '../../db/changeFields.js';
import { CURATOR_SOURCE_ID, MEMBERSHIPS, membershipAdmittedSql } from '../../db/membership.js';
import { viewStandsSql } from '../../db/sourceViews.js';
import { placeSubjectLines, writeSubjectLines, type HeldLines, type LineWrite } from '../../db/subjectWriter.js';
import type { ChangeSetResult, GatePass } from './changeSet.js';
import { answerHolds, lineAnswerOf, type LineAnswer } from './curatorLines.js';
import { fileChange, gateVerdict, nothingFiled, withFiled, writes, type FiledChanges } from './gate.js';

/** A run's reading of one place's two lines (`places/commemorates.ts`): null where no step names anyone. */
export interface SubjectReading {
  commemorates: Commemorates | null;
  depicts: Depicts | null;
  /**
   * The lines the pass could not read: a lead a failed fetch or a model's
   * failed call left unread, or one the two models read differently
   * (`CommemorationReadings.unread`). Of those it
   * knows nothing new, so the place's line stands: nothing is written or
   * taken off, and only a proposal an earlier pass held is filed again
   * (`openHeldLines`). The other line gives way to it as to a claimed one.
   */
  unread?: readonly SubjectLine[];
  /**
   * The items the check of *Commemorates* against the place's article dropped
   * (`places/lineCheck.ts`), none where it dropped nobody; absent where the run
   * checks no line, whose first line and corrections then wait for a curator.
   */
  dropped?: readonly string[];
  /**
   * Both models answered about the *Commemorates* line as it is read here
   * (`LineCheck.checked`). Absent where the check does not ask about it: a
   * place with no article, a line of more than ten names.
   */
  checked?: boolean;
}

/** What the gate needs to know of the run and the place. */
export interface SubjectGate {
  sourceId: number;
  /** The gate holds the place's rewrites for a curator (`was_held`, `experienceUpsert.ts`). */
  held: boolean;
  /** The place's claims (`experiences.curated_fields`). */
  claimed: readonly string[];
  /** The curator's standing answer about the place's *Commemorates* (`lineAnswerOf`), where they gave one. */
  answer?: LineAnswer | null;
}

/** What the gate filed of the lines, and what of them the run writes. */
export interface SubjectDecision extends FiledChanges {
  /** The lines the run writes; a null value takes a line off. */
  write: Partial<Record<SubjectLine, LineWrite>>;
}

const OTHER: Readonly<Record<SubjectLine, SubjectLine>> = { commemorates: 'depicts', depicts: 'commemorates' };

/** Whether a curator's claim holds a line: claimed, and still on the place. */
const claimedLine = (stored: HeldLines, gate: SubjectGate, line: SubjectLine): boolean =>
  stored[line] !== undefined && gate.claimed.includes(SUBJECT_LINE_FIELDS[line]);

/** Whether the line stands as the place holds it whatever the run read: a curator claimed it, or the pass could not read it. */
const standingLine = (stored: HeldLines, reading: SubjectReading, gate: SubjectGate, line: SubjectLine): boolean =>
  stored[line] !== undefined && (claimedLine(stored, gate, line) || Boolean(reading.unread?.includes(line)));

/** The reading of one line, less whoever the other line lists where it stands (`standingLine`), or null where that leaves nobody. */
function readingOf(stored: HeldLines, reading: SubjectReading, gate: SubjectGate, line: SubjectLine): Commemorates | null {
  const read = reading[line];
  if (!read || !standingLine(stored, reading, gate, OTHER[line])) return read;
  const elsewhere = new Set(stored[OTHER[line]]!.value.subjects.map((subject) => subject.item));
  const subjects = read.subjects.filter((subject) => !elsewhere.has(subject.item));
  return subjects.length > 0 ? { ...read, subjects } : null;
}

/** A subject with the article and the description `other` has of them where it has none itself. */
function withWhoFrom(subject: CommemoratedSubject, other: CommemoratedSubject | undefined): CommemoratedSubject {
  const description = subject.description ?? other?.description;
  return { ...subject, articleUrl: subject.articleUrl ?? other?.articleUrl ?? null, ...(description ? { description } : {}) };
}

/**
 * A reading with what the line holds of each person the run read none of: the
 * acts (ADR-0277), the article and the description (#3363). An answer that did
 * not come, or a copy of Wikidata that is not held, is not a no, and takes
 * nothing off the card. A person whose acts nobody has read keeps none.
 */
export function withHeldFacts(old: Commemorates | null, next: Commemorates | null): Commemorates | null {
  if (next === null || !namesALife(next.via)) return next;
  const held = new Map(old?.subjects.map((subject) => [subject.item, subject]));
  return {
    ...next,
    subjects: next.subjects.map((subject) => {
      const { acts, near, fromYear, untilYear } = held.get(subject.item) ?? {};
      const who = withWhoFrom(subject, held.get(subject.item));
      return subject.acts || !acts ? who : { ...who, ...lifeOf({ acts, near, fromYear, untilYear }) };
    }),
  };
}

/**
 * A curator's list at a place of a famous person's life with the article and the
 * description the run read of each person it says neither of (#3363): a list
 * saved before the run had read them. Whom it names, their order and what they
 * did there stay the curator's. Null where the run has nothing to add.
 */
function curatorListFilled(old: Commemorates | null, next: Commemorates | null): Commemorates | null {
  if (!old || next === null || !namesALife(next.via)) return null;
  const read = new Map(next.subjects.map((subject) => [subject.item, subject]));
  const filled = { ...old, subjects: old.subjects.map((subject) => withWhoFrom(subject, read.get(subject.item))) };
  return jsonEquals(old, filled) ? null : filled;
}

/** A line's change as it is filed. */
const lineChange = (line: SubjectLine, old: Commemorates | null, next: Commemorates | null) =>
  ({ field: SUBJECT_LINE_FIELDS[line], old, new: next, significance: 'minor' as const });

const itemsOf = (value: Commemorates | null | undefined): string[] => value?.subjects.map((subject) => subject.item) ?? [];

/** The value less the subjects `off` lists, or null where that leaves nobody. */
function without<T extends Commemorates>(value: T | null, off: ReadonlySet<string>): T | null {
  const subjects = value?.subjects.filter((subject) => !off.has(subject.item)) ?? [];
  return value && subjects.length > 0 ? { ...value, subjects } : null;
}

/**
 * What a held place's *Commemorates* passes the gate as, or null where a
 * curator is asked: a first line, or one every subject of which that goes was
 * dropped by the check (ADR-0295 decision 8). A name the place does not show
 * passes only on a line the check answered about, since that is what the
 * decision measured.
 */
function linePass(old: Commemorates | null, next: Commemorates | null, reading: SubjectReading, gate: SubjectGate): GatePass | null {
  if (!gate.held || !reading.dropped || namesALife(old?.via) || namesALife(next?.via)) return null;
  if (answerHolds(gate.answer ?? null, old, next)) return null;
  const shown = new Set(itemsOf(old));
  if (!reading.checked && itemsOf(next).some((item) => !shown.has(item))) return null;
  if (old === null) return 'first-commemorates';
  const kept = new Set(itemsOf(next));
  const gone = itemsOf(old).filter((item) => !kept.has(item));
  return gone.length > 0 && gone.every((item) => reading.dropped!.includes(item)) ? 'commemorates-checked' : null;
}

/** One line through the gate, filed on `decision`: `old` as the place holds it, `next` as the run reads it. */
function decideLine(
  decision: SubjectDecision, line: SubjectLine, old: Commemorates | null, next: Commemorates | null,
  gate: SubjectGate, claimed: boolean, pass: GatePass | null = null,
): void {
  if (old === null && next === null) return;
  const write = () => { decision.write[line] = { value: next, sourceId: gate.sourceId }; };
  const filled = claimed ? curatorListFilled(old, next) : null;
  if (filled) decision.write[line] = { value: filled, sourceId: CURATOR_SOURCE_ID };
  if (sameSubjects(old, next)) {
    if (!claimed && !gate.held && !jsonEquals(old, next)) write();
    return;
  }
  const verdict = gateVerdict({ claimed, held: gate.held, pass });
  fileChange(decision, verdict, lineChange(line, old, next), pass);
  if (writes(verdict)) write();
}

/**
 * A line the pass could not read, which stands as the place holds it: the
 * proposal of it the place's pointer holds (`open`) is filed again as held,
 * where the gate still holds the place, the line is neither claimed nor
 * already what it proposes, and it names nobody the check dropped. Nothing is
 * written.
 */
function standUnread(
  decision: SubjectDecision, line: SubjectLine, old: Commemorates | null, open: Commemorates | null | undefined,
  gate: SubjectGate, claimed: boolean, dropped: readonly string[] = [],
): void {
  if (open === undefined || !gate.held || claimed || sameSubjects(old, open)) return;
  if (itemsOf(open).some((item) => dropped.includes(item))) return;
  fileChange(decision, 'held', lineChange(line, old, open));
}

/**
 * The reading of a place whose *Commemorates* the pass could not read, where
 * the check dropped a subject the line holds: the line less that subject, as
 * read, since what the check said of it is known. *Depicts* leaves out whoever
 * the line keeps. Any other reading, a claimed line's and a line of a famous
 * person's life are as they were.
 */
function withoutDropped(stored: HeldLines, reading: SubjectReading, gate: SubjectGate): SubjectReading {
  const held = stored.commemorates?.value;
  const dropped = new Set(reading.dropped);
  if (!held || namesALife(held.via) || !reading.unread?.includes('commemorates') || claimedLine(stored, gate, 'commemorates')) return reading;
  if (!itemsOf(held).some((item) => dropped.has(item))) return reading;
  const kept = without(held, dropped);
  return {
    ...reading, commemorates: kept, depicts: without(reading.depicts, new Set(itemsOf(kept))),
    unread: reading.unread.filter((line) => line !== 'commemorates'),
  };
}

/**
 * *Depicts* beside a *Commemorates* the run wrote past the gate: the line the
 * place holds, less whoever *Commemorates* now names and with whoever it gave
 * up that the reading says the work shows. The Vendôme Column loses Napoleon
 * from the one line and gains him on the other. Null where that changes
 * nothing. Any other difference in the reading waits for the next run, which
 * asks a curator about it: a run files one change of a line.
 */
function depictsBeside(old: Commemorates | null, next: Commemorates | null, was: Commemorates | null, now: Commemorates | null): { value: Commemorates | null } | null {
  const named = new Set(itemsOf(now));
  const stays = without(old, named)?.subjects ?? [];
  const given = new Set(itemsOf(was).filter((item) => !named.has(item) && !itemsOf(old).includes(item)));
  const gained = next?.subjects.filter((subject) => given.has(subject.item)) ?? [];
  const subjects = [...stays, ...gained];
  const from = old ?? next;
  const value = from && subjects.length > 0 ? { via: from.via, subjects } : null;
  if (sameSubjects(old, value)) return null;
  return { value: sameSubjects(value, next) ? next : value };
}

/**
 * The gate over one place's lines: what the run writes, holds and files as a
 * conflict. `stored` is what the place holds, read under its lock, and
 * `open` the proposals its pointer holds of the lines the pass could not read
 * (`openHeldLines`). Pure.
 */
export function decideSubjects(stored: HeldLines, read: SubjectReading, gate: SubjectGate, open: ProposedLines = {}): SubjectDecision {
  const reading = withoutDropped(stored, read, gate);
  const decision: SubjectDecision = { write: {}, ...nothingFiled() };
  let passed: { pass: GatePass; was: Commemorates | null; now: Commemorates | null } | null = null;
  // *Commemorates* first: what it passes the gate with, *Depicts* follows.
  for (const line of SUBJECT_LINES) {
    const old = stored[line]?.value ?? null;
    const claimed = claimedLine(stored, gate, line);
    if (reading.unread?.includes(line)) {
      standUnread(decision, line, old, open[line], gate, claimed, reading.dropped);
      continue;
    }
    const next = withHeldFacts(old, readingOf(stored, reading, gate, line));
    const beside = line === 'depicts' && passed && !claimed ? depictsBeside(old, next, passed.was, passed.now) : null;
    if (beside && passed) {
      fileChange(decision, 'passed', lineChange(line, old, beside.value), passed.pass);
      decision.write[line] = { value: beside.value, sourceId: stored[line]?.sourceIds[0] ?? gate.sourceId };
      continue;
    }
    const pass = line === 'commemorates' ? linePass(old, next, reading, gate) : null;
    decideLine(decision, line, old, next, gate, claimed, pass);
    if (pass && decision.write[line]) passed = { pass, was: old, now: next };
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
  const { rows: [held] } = await query.query<{ line: boolean }>(
    'SELECT EXISTS (SELECT 1 FROM experience_subject_lines WHERE experience_id = $1) AS line', [placeId],
  );
  return held?.line === true && !await admittedBy(query, placeId, SUBJECT_LINE_SOURCE_IDS);
}

/** Whether a membership of one of these sources stands on the place and admits it. */
async function admittedBy(query: Pick<PoolClient, 'query'>, placeId: number, sourceIds: readonly number[]): Promise<boolean> {
  const { rows: [found] } = await query.query<{ admitted: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} m
                     WHERE m.experience_id = $1 AND m.source_id = ANY($2::int[])
                       AND ${viewStandsSql('m')} AND ${membershipAdmittedSql('m')}) AS admitted`,
    [placeId, [...sourceIds]],
  );
  return found?.admitted === true;
}

/**
 * The reading of a run of another kind, with *Commemorates* left as it stands
 * where it names a life and Famous people's places offers the place (ADR-0293).
 */
async function withLifeStanding(
  query: Pick<PoolClient, 'query'>, placeId: number, stored: HeldLines, reading: SubjectReading, sourceId: number,
): Promise<SubjectReading> {
  if (LIFE_SOURCE_IDS.includes(sourceId) || !namesALife(stored.commemorates?.value.via)) return reading;
  if (reading.unread?.includes('commemorates') || !await admittedBy(query, placeId, LIFE_SOURCE_IDS)) return reading;
  return { ...reading, unread: [...reading.unread ?? [], 'commemorates'] };
}

/**
 * The proposals of these lines that the run's own membership of the place
 * holds for a curator: the held fields of its pointer's newest record. Read
 * before this run's record is written, so the pointer is still the earlier
 * pass's. A line with none has no entry.
 */
async function openHeldLines(
  query: Pick<PoolClient, 'query'>, placeId: number, sourceId: number, lines: readonly SubjectLine[] | undefined,
): Promise<ProposedLines> {
  if (!lines?.length) return {};
  const { rows } = await query.query<{ field: string; new: unknown }>(
    `SELECT cf.field, cf.new
       FROM ${MEMBERSHIPS} m
       JOIN LATERAL (SELECT max(ch.id) AS id FROM experience_sync_changes ch
                      WHERE ch.experience_id = m.experience_id AND ch.sync_log_id = m.pending_change_sync_log_id) newest ON TRUE
       JOIN ${CHANGE_FIELDS} cf ON cf.change_id = newest.id
      WHERE m.experience_id = $1 AND m.source_id = $2 AND cf.held AND cf.field = ANY($3::text[])`,
    [placeId, sourceId, lines.map((line) => SUBJECT_LINE_FIELDS[line])],
  );
  return proposedLines(rows);
}

/** The gate with the curator's standing answer about the line, asked where a checked line may pass it. */
async function withAnswer(
  query: Pick<PoolClient, 'query'>, placeId: number, reading: SubjectReading | undefined, gate: SubjectGate,
): Promise<SubjectGate> {
  return gate.held && reading?.dropped ? { ...gate, answer: await lineAnswerOf(query, placeId) } : gate;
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
  const read = reading && await withLifeStanding(client, lock.id, stored, reading, gate.sourceId);
  const open = await openHeldLines(client, lock.id, gate.sourceId, read?.unread);
  const decision = decideSubjects(stored, read ?? readingOfNobody(stored, gate.claimed), await withAnswer(client, lock.id, read, gate), open);
  await writeSubjectLines(client, lock, decision.write);
  return decision;
}

/**
 * The change set with what the run would write and hold of a place's lines,
 * unwritten: a preview's. `placeId` is null for a place the run would create,
 * which holds no line.
 */
export async function previewSubjects(
  query: Pick<PoolClient, 'query'>, placeId: number | null, changeSet: ChangeSetResult, reading: SubjectReading | undefined, gate: SubjectGate,
): Promise<ChangeSetResult> {
  if (placeId === null) return reading ? withFiled(changeSet, decideSubjects({}, reading, gate)) : changeSet;
  if (!reading && !(await nobodyStandsBehind(query, placeId, gate.sourceId))) return changeSet;
  const stored = await placeSubjectLines(query, placeId);
  const read = reading && await withLifeStanding(query, placeId, stored, reading, gate.sourceId);
  const open = await openHeldLines(query, placeId, gate.sourceId, read?.unread);
  const answered = await withAnswer(query, placeId, read, gate);
  return withFiled(changeSet, decideSubjects(stored, read ?? readingOfNobody(stored, gate.claimed), answered, open));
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
