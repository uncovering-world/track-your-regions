/**
 * The writes to a place's subject lines (#2650, ADR-0225 decisions 7 and 11):
 * whom it commemorates and what it depicts (`experience_subject_lines`,
 * `experience_subjects`, `db/init/04-subjects.sql`), each a line with the step
 * that named its subjects and, on every subject, where it was read.
 *
 * The two tables' writer is this module alone, which the backend lint holds
 * (`SUBJECT_WRITE_RULES`, ADR-0069). Every write is made under the place's lock
 * and requires its `LockedExperience`, so a run writing a place and a curator
 * editing it never interleave. Whether to write (the gate, a curator's claim)
 * is the caller's: `services/sync/subjectWrites.ts` for a run, the publish of a
 * held line and a curator's accept of the source's, `curationEditController.ts`
 * for a curator's edit.
 *
 * A line is written whole. Every line a call writes is taken off first and its
 * subjects then written, so a subject moved from one line to the other in one
 * call never stands on both; one written beside a line the call leaves, which
 * lists it already, is refused by the one-line index (`SUBJECT_ON_BOTH_LINES`).
 */

import type { PoolClient } from 'pg';
import {
  commemoratesOf, CURATOR_COMMEMORATION, depictsOf, readsActs, SUBJECT_LINES,
  type CommemoratedSubject, type Commemorates, type SubjectLine,
} from '@tyr/shared/commemorates';
import type { LockedExperience } from './experienceWriter.js';
import { CURATOR_SOURCE_ID } from './membership.js';

/** The unique index a subject on both lines breaks (`db/init/04-subjects.sql`). */
export const SUBJECT_ON_BOTH_LINES = 'experience_subjects_one_line';

/** A line as a place holds it: its value, and the sources whose runs read its subjects. */
export interface HeldLine {
  value: Commemorates;
  sourceIds: number[];
}

/** The lines a place holds, by line; a line never written is absent. */
export type HeldLines = Partial<Record<SubjectLine, HeldLine>>;

/** A line to write, with the source whose run read it or the curator's, or null to take it off. */
export interface LineWrite {
  value: Commemorates | null;
  sourceId: number;
}

/** One subject as its row, numbered within its line. */
function rowOf(line: SubjectLine, subject: CommemoratedSubject, ordinal: number, sourceId: number): Record<string, unknown> {
  const byCurator = sourceId === CURATOR_SOURCE_ID;
  if (!byCurator && subject.readFrom === undefined) {
    throw new RangeError(`subjectWriter: a run's subject ${subject.item} names where it was read`);
  }
  const readFrom = byCurator ? 'curator' : subject.readFrom;
  // What they did there and when, at a place of their life: null until a run reads it or a curator says it.
  const acts = byCurator || readsActs(subject.readFrom) ? subject.acts ?? null : null;
  return {
    line, ordinal, item: subject.item, label: subject.label, article_url: subject.articleUrl,
    description: subject.description ?? null, role: subject.role ?? null,
    source_id: sourceId, read_from: readFrom, statement: readFrom === 'statement' ? subject.statement ?? null : null,
    acts, near: acts === null ? null : acts.length > 0 && subject.near === true,
    from_year: acts === null ? null : subject.fromYear ?? null, until_year: acts === null ? null : subject.untilYear ?? null,
  };
}

/**
 * Write the place's lines the call names, each whole: a line's subjects in its
 * order, a curator's under the curator's source, and an empty list as the line
 * with no subjects. A null value takes the line off.
 */
export async function writeSubjectLines(
  client: PoolClient, lock: LockedExperience, lines: Partial<Record<SubjectLine, LineWrite>>,
): Promise<void> {
  const named = SUBJECT_LINES.filter((line) => lines[line] !== undefined);
  if (named.length === 0) return;
  await client.query('DELETE FROM experience_subject_lines WHERE experience_id = $1 AND line = ANY($2::text[])', [lock.id, named]);
  const written = named.flatMap((line) => {
    const write = lines[line]!;
    return write.value ? [{ line, write: write as LineWrite & { value: Commemorates } }] : [];
  });
  if (written.length === 0) return;
  await client.query(
    `INSERT INTO experience_subject_lines (experience_id, line, via)
     SELECT $1, l.line, l.via FROM jsonb_to_recordset($2::jsonb) AS l(line text, via text)`,
    [lock.id, JSON.stringify(written.map(({ line, write }) => ({ line, via: write.value.via })))],
  );
  const rows = written.flatMap(({ line, write }) => write.value.subjects.map((subject, index) => rowOf(line, subject, index, write.sourceId)));
  if (rows.length === 0) return;
  await client.query(
    `INSERT INTO experience_subjects (experience_id, line, ordinal, item, label, article_url, description, role, source_id, read_from, statement, acts, near,
                                      from_year, until_year)
     SELECT $1, s.line, s.ordinal, s.item, s.label, s.article_url, s.description, s.role, s.source_id, s.read_from, s.statement, s.acts, s.near,
            s.from_year, s.until_year
       FROM jsonb_to_recordset($2::jsonb)
            AS s(line text, ordinal smallint, item text, label text, article_url text, description text, role text,
                 source_id integer, read_from text, statement text, acts text[], near boolean,
                 from_year smallint, until_year smallint)`,
    [lock.id, JSON.stringify(rows)],
  );
}

interface LineRow {
  line: SubjectLine;
  via: string;
  subjects: Array<{
    item: string; label: string; article_url: string | null; description: string | null; role: string | null;
    source_id: number; read_from: string; statement: string | null; acts: string[] | null; near: boolean | null;
    from_year: number | null; until_year: number | null;
  }>;
}

/** A line's row back as its value, read key by key (`commemoratesOf`, `depictsOf`). */
function heldOf(row: LineRow): HeldLine | null {
  const value = {
    via: row.via,
    subjects: row.subjects.map((s) => ({
      item: s.item, label: s.label, articleUrl: s.article_url, ...(s.description ? { description: s.description } : {}), ...(s.role ? { role: s.role } : {}),
      ...(s.read_from === 'curator' ? {} : { readFrom: s.read_from }), ...(s.statement ? { statement: s.statement } : {}),
      ...(s.acts ? { acts: s.acts, near: s.near, fromYear: s.from_year, untilYear: s.until_year } : {}),
    })),
  };
  const read = row.line === 'commemorates' ? commemoratesOf(value) : depictsOf(value);
  // A run's line names someone; only a curator's may be empty (`CURATOR_COMMEMORATION`).
  if (!read && row.via !== CURATOR_COMMEMORATION) return null;
  return { value: read ?? { via: CURATOR_COMMEMORATION, subjects: [] }, sourceIds: [...new Set(row.subjects.map((s) => s.source_id))] };
}

/**
 * The lines each place holds, read on the caller's connection: under the
 * place's lock where the caller writes after it.
 */
export async function subjectLinesOf(client: Pick<PoolClient, 'query'>, placeIds: readonly number[]): Promise<Map<number, HeldLines>> {
  const out = new Map<number, HeldLines>();
  if (placeIds.length === 0) return out;
  const result = await client.query<LineRow & { experience_id: number }>(
    `SELECT l.experience_id, l.line, l.via,
            COALESCE(jsonb_agg(jsonb_build_object(
              'item', s.item, 'label', s.label, 'article_url', s.article_url, 'description', s.description, 'role', s.role,
              'source_id', s.source_id, 'read_from', s.read_from, 'statement', s.statement,
              'acts', s.acts, 'near', s.near, 'from_year', s.from_year, 'until_year', s.until_year) ORDER BY s.ordinal)
              FILTER (WHERE s.item IS NOT NULL), '[]'::jsonb) AS subjects
       FROM experience_subject_lines l
       LEFT JOIN experience_subjects s ON s.experience_id = l.experience_id AND s.line = l.line
      WHERE l.experience_id = ANY($1::int[])
      GROUP BY l.experience_id, l.line, l.via`,
    [placeIds],
  );
  for (const row of result.rows) {
    const held = heldOf(row);
    if (held) out.set(row.experience_id, { ...out.get(row.experience_id), [row.line]: held });
  }
  return out;
}

/** The lines one place holds. */
export async function placeSubjectLines(client: Pick<PoolClient, 'query'>, placeId: number): Promise<HeldLines> {
  return (await subjectLinesOf(client, [placeId])).get(placeId) ?? {};
}

/** Whether an error is the one-line index refusing a subject listed on both lines. */
export function isSubjectOnBothLines(error: unknown): boolean {
  const e = error as { code?: unknown; constraint?: unknown } | null;
  return e?.code === '23505' && e.constraint === SUBJECT_ON_BOTH_LINES;
}
