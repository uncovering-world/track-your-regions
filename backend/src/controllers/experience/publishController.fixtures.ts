/**
 * What every test of publishing drives the endpoint with.
 *
 * Every test of `POST /:id/publish` — the `publishController*.test.ts` files on
 * the object, its contents and its held fields, `publishHeldParts.test.ts` on
 * the held fields of its *parts* (ADR-0037), and the `publishHeldFields.*`
 * files on the two columns a changeset entry cannot assign — needs the same
 * fake transaction: a client whose statements are recorded, whose locked read
 * answers with the row every decision rests on, and whose part reads answer
 * with the rows the record resolves to. One client rather than one per file,
 * so the files cannot come to describe different servers.
 *
 * The mocks themselves stay in each test file: `vi.mock` is hoisted per file,
 * and what this module imports from `../../db/index.js` is whatever that file
 * mocked it as.
 */

import { vi } from 'vitest';
import { pool } from '../../db/index.js';
import {
  assignRegionsForExperiences, worldViewsWithGeometry,
} from '../../services/sync/regionAssignmentService.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { experienceCurationRoutes } from '../../routes/experienceRoutes.js';

export const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
export const mockedConnect = pool.connect as unknown as ReturnType<typeof vi.fn>;
export const mockedPlace = assignRegionsForExperiences as unknown as ReturnType<typeof vi.fn>;
export const mockedWorldViews = worldViewsWithGeometry as unknown as ReturnType<typeof vi.fn>;

/**
 * What every case of the `publishController*.test.ts` files starts from: no
 * statement recorded, and placement that succeeds — three regions, over the two
 * world views that carry geometry. A file calling this mocks
 * `regionAssignmentService.js` as well as the pool; the other users of this
 * module mock placement too but reset only the pool.
 */
export function resetPublishMocks(): void {
  mockedQuery.mockReset();
  mockedConnect.mockReset();
  mockedPlace.mockReset();
  mockedPlace.mockResolvedValue(3);
  mockedWorldViews.mockReset();
  mockedWorldViews.mockResolvedValue([1, 4]);
}

export function makeRes() {
  return { json: vi.fn(), status: vi.fn().mockReturnThis() };
}

export const CURATOR = { id: 7, role: 'curator' as const };
export const ADMIN = { id: 1, role: 'admin' as const };

/**
 * One field a gated run proposed, as its field row reads (`changeFieldsSql`).
 *
 * `held` is stated on every fixture that stands for a gate-held field, because
 * that is what the writer now keys on (#519): a fixture leaving it out describes a
 * field the run applied, and this endpoint has nothing to do with those.
 */
export interface Proposed {
  field: string; old?: unknown; new?: unknown; curatedConflict?: boolean; held?: boolean;
}

/**
 * What the changeset's contents record holds for one part (ADR-0037): the
 * entry as the run stored it, `held` said on each field that the gate refused.
 */
export interface ProposedPart {
  item: { name: string | null; ref: string | null };
  fields: Proposed[];
}

export interface ClientOptions {
  /** What the `FOR UPDATE` re-read returns; `null` is the row that vanished before the lock. */
  row?: Record<string, unknown> | null;
  /** The unread rows the answering membership's section drew (#1290): two parts' records and a work unless set. */
  reached?: { parts: number[]; works: number[] };
  proposal?: Proposed[];
  /** The contents record on the same changeset row, keyed by kind. */
  contents?: { locations?: { changed: ProposedPart[] }; treasures?: { changed: ProposedPart[] } };
  /**
   * The stored rows the record's parts resolve to, locked for the write. `null`
   * is a part the record names that no offered row answers to any more; a
   * place with `identified: false` is one the rule found two rows for and
   * could not tell apart (#833).
   */
  parts?: { location?: Record<string, unknown> | null; treasure?: Record<string, unknown> | null };
  /** The part writer writes no part: a curator's choice of the part's item keeps a held picture, subtitle or article out. */
  partKeptOut?: boolean;
  /**
   * Held rows a curator has already answered (#722), as `answeredHeldRows`
   * returns them: the object's own field carries three nulls, a part's the kind
   * and the record's pair.
   *
   * Absent is the ordinary case — a proposal nobody has answered yet — which is
   * what every test written before per-row answers describes.
   */
  answered?: Array<{
    kind: string | null; ref: string | null; name: string | null; field: string;
    /** Which answer stands — the credit rule reads it, so a test can drive either. */
    answer?: 'published' | 'refused';
  }>;
  rowCounts?: Record<string, number>;
}

export interface Recorded {
  sql: string;
  params: unknown[];
}

/** Every column the locked read carries in production, so a guard cannot be deleted unnoticed. */
function lockedRow(opts: ClientOptions) {
  if (opts.row === null) return [];
  return [{
    // `admission` is here for the reason the others are: a mock missing it
    // would let the refused-row guard be deleted without a test noticing.
    // The membership the click answers (#822): its id is what the publication
    // is written against, and a mock without one describes a place no kind
    // holds, which the endpoint refuses.
    membership_id: 77,
    curation_state: 'pending',
    curated_fields: [],
    metadata: null,
    // Read for the same reason `metadata` is: a run records one language at a
    // time (#728), so publishing one merges it onto the stored map.
    name_local: null,
    // Read for the credit rule (#722): the run's credit belongs to the run's
    // picture, so writing it means knowing whether that picture is the stored one.
    image_url: null,
    admission: 'admitted',
    pending_change_sync_log_id: null,
    ...(opts.row ?? {}),
  }];
}

/**
 * The object's lock, in a statement of its own (`db/locks.ts`) — the id to
 * hold, or nothing for the row that vanished — and the read after it, which
 * answers with the row every decision rests on. `null` for any other statement.
 */
function lockedStatement(sql: string, opts: ClientOptions): { rows: unknown[] } | null {
  if (sql.includes('FOR NO KEY UPDATE')) return { rows: opts.row === null ? [] : [{ id: 5 }] };
  if (sql.includes('m.id AS membership_id')) return { rows: lockedRow(opts) };
  return null;
}

/** The changeset row the pointer names, or none. */
function proposalRow(opts: ClientOptions) {
  if (opts.proposal === undefined && opts.contents === undefined) return [];
  return [{ changed_fields: opts.proposal ?? [], contents: opts.contents ?? null }];
}

/**
 * The part rows, resolved and locked by `publishHeldParts.ts` — a line by its
 * part's record in the site, a work by its row — or null for any other
 * statement.
 *
 * A place comes back `identified` unless the test says otherwise — the rule's
 * answer for a row the record's name (or the curator's claim on it) picks out
 * (#833) — but only where the statement actually selects the column: a mock
 * answering a column production never asked for would keep the tests green
 * while production read `undefined` and called every place ambiguous.
 */
function partStatement(sql: string, opts: ClientOptions): { rows: unknown[] } | null {
  if (sql.includes('JOIN source_records rec ON rec.id = pick.id') && sql.includes('FOR UPDATE OF rec')) {
    const identified = sql.includes('pick.identified') ? { identified: true } : {};
    return { rows: opts.parts?.location ? [{ ...identified, ...opts.parts.location }] : [] };
  }
  if (sql.includes('FROM treasures t') && sql.includes('FOR UPDATE')) {
    return { rows: opts.parts?.treasure ? [opts.parts.treasure] : [] };
  }
  // A held line's view written on its record, which answers its part (`writeHeldLineFields`), and
  // the part written by the part writer, which answers the parts it wrote (`writePartPlaceFields`).
  if (/RETURNING (rec\.experience_id|e\.id) AS part_id/.test(sql)) {
    return { rows: opts.parts?.location && !(opts.partKeptOut && sql.includes('RETURNING e.id')) ? [{ part_id: 600 }] : [] };
  }
  return null;
}

/** The reads of the publish that answer by what they are asked, or null for another statement. */
function readStatement(sql: string, opts: ClientOptions, params: unknown[]): { rows: unknown[] } | null {
  // The rows the answering membership's section drew, read before the publish
  // writes (#1290, contentsReached): two parts' records and a work unless a test says.
  if (sql.includes(') AS parts,') && sql.includes('array_agg(DISTINCT et.treasure_id)')) {
    // Named ids come back as named, as the database's filter would hand them back.
    const reached = opts.reached ?? { parts: [21, 22], works: [31] };
    return { rows: [{
      parts: (params[2] as number[] | null) ?? reached.parts,
      works: (params[3] as number[] | null) ?? reached.works,
    }] };
  }
  if (sql.includes('experience_sync_changes') && sql.includes('AS changed_fields, contents FROM')) {
    return { rows: proposalRow(opts) };
  }
  // The record or work a held part's answer is keyed by (`recordHeldAnswers`,
  // ADR-0225 decision 3): a place's part resolves to a record, a museum's work to
  // a treasure, whatever name the changeset gave it.
  if (sql.includes('AS record,') && sql.includes('AS work')) {
    const kind = params[1];
    return { rows: [{ record: kind === 'locations' ? 901 : null, work: kind === 'treasures' ? 902 : null }] };
  }
  return null;
}

/**
 * What the fake transaction answers each statement with, decided by the
 * statement's text. Fragments must not be prefixes of one another: the first
 * match wins.
 */
function answer(sql: string, opts: ClientOptions, params: unknown[]): { rows: unknown[]; rowCount?: number } {
  const read = readStatement(sql, opts, params);
  if (read) return read;
  // Which rows of that proposal already carry an answer. Read off the same
  // table, which is why this arm sits above nothing and is keyed on the
  // decisions table rather than on the changeset (#722).
  if (sql.includes('experience_held_decisions') && sql.includes('SELECT NULL::text AS kind')) {
    // `answer` defaults to the refusal, which is the verdict a rule can act
    // on: a published row means the column already holds the value, so a test
    // that omits it is describing the case with something to decide.
    return { rows: (opts.answered ?? []).map(row => ({ answer: 'refused', ...row })) };
  }
  const part = partStatement(sql, opts);
  if (part) return part;
  const locked = lockedStatement(sql, opts);
  if (locked) return locked;
  const counted = Object.entries(opts.rowCounts ?? {}).find(([fragment]) => sql.includes(fragment));
  const rowCount = counted ? counted[1] : 0;
  // The parts' records a publish answers come back by id (`answerPartRecords`).
  if (PART_RECORDS_ANSWER.test(sql)) return { rows: Array.from({ length: rowCount }, (_, i) => ({ id: 21 + i })), rowCount };
  return { rows: [], rowCount };
}

/**
 * Captures what the transaction ran, so assertions can read the statements.
 *
 * `row` is what the read after the lock returns — the state every decision here
 * rests on, read under the lock rather than before it. `null` is the row that
 * vanished between the handler's existence check and the lock.
 */
export function makeClient(opts: ClientOptions = {}) {
  const queries: Recorded[] = [];
  return {
    queries,
    client: {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params: params ?? [] });
        return answer(sql, opts, params ?? []);
      }),
      release: vi.fn(),
    },
  };
}

/** The one statement containing `fragment`, or a failure naming what went wrong. */
export function only(queries: Recorded[], fragment: string): Recorded {
  const found = queries.filter(q => q.sql.includes(fragment));
  if (found.length === 0) throw new Error(`no statement contained ${fragment}`);
  if (found.length > 1) throw new Error(`${found.length} statements contained ${fragment}`);
  return found[0];
}

/** A statement that writes the place's membership, and nothing before it. */
const MEMBERSHIP_WRITE = /^\s*UPDATE\s+source_records\b(?!\s+rec\b)/;

/** The statement that answers a place's parts' records in its whole (`answerPartRecords`, ADR-0213). */
export const PART_RECORDS_ANSWER = /^\s*UPDATE\s+source_records\s+rec\s+SET/;

/**
 * The one statement that writes the place's membership. The contents'
 * statement writes a serial site's parts' records in their whole too
 * (ADR-0213), under its own alias, so it is no membership write.
 */
export function membershipWrite(queries: Recorded[]): Recorded {
  const found = queries.filter(q => MEMBERSHIP_WRITE.test(q.sql));
  if (found.length !== 1) throw new Error(`${found.length} statements wrote the membership`);
  return found[0];
}

export function none(queries: Recorded[], fragment: string): boolean {
  return !queries.some(q => q.sql.includes(fragment));
}

/**
 * Did the transaction write anything at all?
 *
 * Asked on how each statement *starts*, not on whether 'UPDATE' appears in it:
 * the locked read is `SELECT … FOR UPDATE`, so a substring test is true of every
 * refusal and would pass over any write this endpoint made.
 */
export function noWrites(queries: Recorded[]): boolean {
  return !queries.some(q => /^\s*(UPDATE|INSERT)/.test(q.sql));
}

/**
 * The handler's one pre-lock read every caller makes: the row exists.
 *
 * `resolveExperienceScope` short-circuits on `role === 'admin'` without a
 * query at all, which is what every test using the default `publish()` caller
 * gets — so this queues exactly one answer. A curator-scoped test queues the
 * scope-resolution read itself, right after calling this, because that one
 * only runs for a non-admin caller.
 */
export function grantScope(sourceId = 2) {
  mockedQuery.mockResolvedValueOnce({ rows: [{ id: 5, source_id: sourceId }] });
}

export async function publish(
  body: unknown,
  client: { query: unknown; release: unknown },
  user: { id: number; role: 'admin' | 'curator' } = ADMIN,
) {
  const res = makeRes();
  mockedConnect.mockResolvedValue(client);
  await answerRoute(routeAt(experienceCurationRoutes, '/:id/publish', 'post'), { user, params: { id: '5' }, body } as never, res as never);
  return res;
}
