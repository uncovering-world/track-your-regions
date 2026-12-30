/**
 * The tables of the local Wikidata subset (ADR-0105) and how a build replaces
 * them. A build writes a `_next` copy of each table beside the live one, made
 * like it, fills the kept entities, derives the rest from them in SQL, gives
 * the copies the live tables' indexes, and swaps them in one transaction: a
 * reader sees the old subset or the new one, never half of either.
 *
 * Everything but `wikidata_entities` is derived from it, so a table a reader
 * needs that the build does not yet make is a statement here, not a new pass
 * over the dump.
 */

import { availableParallelism } from 'node:os';
import type { PoolClient, QueryResultRow } from 'pg';
import { pool } from '../../../db/index.js';
import { WORKBENCH_SCHEMA, inWorkbench } from '../../../db/workbench.js';
import { arrayItemOf } from './compactEntity.js';
import { insertRefusing, type Refusals } from './refusals.js';
import { whatTheCopyNeeds, type BuildRules, type CopyNeeds } from './buildRules.js';

/** The tables a build replaces, the entities first. */
export const SUBSET_TABLES = [
  'wikidata_entities', 'wikidata_claims', 'wikidata_labels', 'wikidata_sitelinks', 'wikidata_class_closure',
] as const;
type SubsetTable = typeof SUBSET_TABLES[number];

/** The tables derived from the entities in SQL: what a re-derive rebuilds without the dump (#1526). */
export const DERIVED_TABLES = SUBSET_TABLES.filter(table => table !== 'wikidata_entities');

const next = (table: SubsetTable) => inWorkbench(`${table}_next`);

/**
 * The properties `wikidata_claims` holds a row for: what the catalogue reads
 * today (#1434). Any other statement is in the entity, and adding a property
 * here takes effect on the next build without a new pass over the dump, once
 * `DERIVE_VERSION` (`buildRules.ts`) is raised with it: the copy rules a build
 * keeps say which derive made them, and an unraised version reads as current.
 */
export const CLAIM_PROPERTIES = [
  'P31', 'P279', 'P17', 'P18', 'P131', 'P144', 'P170', 'P179', 'P189', 'P195', 'P276', 'P361', 'P527', 'P571', 'P576',
  'P625', 'P629', 'P757', 'P793', 'P856', 'P1082', 'P1435', 'P1770', 'P381', 'P4009', 'P136',
];

/**
 * Run one long statement on a client of its own, cancelled in the database
 * when `signal` aborts: a derivation over the whole subset runs for many
 * minutes, and a cancel must not wait for it to end. A reader's statement
 * over the whole subset is run the same way (`subset/componentItems.ts`).
 */
export async function cancellable<Row extends QueryResultRow = QueryResultRow>(
  signal: AbortSignal, sql: string, params: unknown[] = [],
  /** Hears the backend the statement runs on, so its progress can be read while it runs. */
  onBackend?: (pid: number) => void,
  /**
   * Settings the statement's session runs under, as `[name, value]`: set
   * before it and reset after, so a pooled client never carries them to the
   * next statement it serves.
   */
  session: readonly (readonly [string, string])[] = [],
): Promise<Row[]> {
  signal.throwIfAborted();
  const client = await pool.connect();
  onBackend?.((client as PoolClient & { processID: number }).processID);
  let cancelling: Promise<unknown> = Promise.resolve();
  const onAbort = () => {
    cancelling = pool.query('SELECT pg_cancel_backend($1)', [(client as PoolClient & { processID: number }).processID])
      .catch(() => undefined);
  };
  signal.addEventListener('abort', onAbort, { once: true });
  let rows: Row[];
  let reset = true;
  try {
    for (const [name, value] of session) await client.query('SELECT set_config($1, $2, false)', [name, value]);
    rows = (await client.query<Row>(sql, params)).rows;
  } finally {
    signal.removeEventListener('abort', onAbort);
    // A cancel that lands after the statement ended would stop whatever runs
    // next on this backend, so an aborted client is closed, never pooled.
    await cancelling;
    // As is a client whose session settings could not be put back.
    for (const [name] of signal.aborted ? [] : session) {
      reset = reset && await client.query(
        'SELECT set_config($1, (SELECT reset_val FROM pg_settings WHERE name = $1), false)', [name],
      ).then(() => true, () => false);
    }
    client.release(signal.aborted || !reset);
  }
  signal.throwIfAborted();
  return rows;
}

/**
 * The build's own record of pass 2 (#1493), beside the `_next` copies and as
 * unlogged as they are, so a database crash that empties them empties it too:
 * which build the copies are for (`RESUME_TABLE`, its key), and every piece of
 * the dump whose rows are written (`PIECES_TABLE`), with what the build keeps
 * of it in memory — its lines, its rows written, its terms spooled and where
 * the spool ended, the items its kept entities name (the labels ring) and the
 * rows Postgres refused. A piece's record is written in the transaction that
 * writes its rows, so a piece is either wholly done or not done at all.
 */
const RESUME_TABLE = inWorkbench('wikidata_build_resume_next');
/** How many piece transactions may be open at once: each holds a client of the pool the API shares (`db/index.ts`). */
export const PIECES_IN_FLIGHT = 6;
const PIECES_TABLE = inWorkbench('wikidata_build_pieces_next');

/** Empty `_next` copies of every table, made like the live ones but with no index yet: they load faster without. */
export async function createNextTables(resumeKey: string, spoolPath: string): Promise<void> {
  for (const table of SUBSET_TABLES) {
    await pool.query(`DROP TABLE IF EXISTS ${next(table)}`);
    await pool.query(
      `CREATE UNLOGGED TABLE ${next(table)} (LIKE ${table} INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING COMPRESSION INCLUDING STORAGE)`,
    );
  }
  await pool.query(`ALTER TABLE ${next('wikidata_entities')} SET (toast_tuple_target = 128)`);
  await pool.query(`DROP TABLE IF EXISTS ${RESUME_TABLE}, ${PIECES_TABLE}`);
  await pool.query(`CREATE UNLOGGED TABLE ${RESUME_TABLE} (key text NOT NULL, spool text NOT NULL)`);
  await pool.query(`INSERT INTO ${RESUME_TABLE} (key, spool) VALUES ($1, $2)`, [resumeKey, spoolPath]);
  await pool.query(
    `CREATE UNLOGGED TABLE ${PIECES_TABLE} (
       piece integer PRIMARY KEY, lines integer NOT NULL, written integer NOT NULL, spooled integer NOT NULL,
       spool_end bigint NOT NULL, ring bytea NOT NULL, refused jsonb NOT NULL)`,
  );
}

/** What a piece of pass 2 leaves behind once its rows are written. */
export interface PieceRecord {
  piece: number;
  lines: number;
  spooled: number;
  /** The spool's size once this piece's terms were appended to it. */
  spoolEnd: number;
  ring: Uint32Array;
}

/** A refused row, for the build's notes. */
export interface RefusedRow { id: string; reason: string }

/**
 * Write a piece's rows and its record in one transaction; answers how many
 * rows were written. A batch Postgres refuses for its data is written again
 * row by row inside the transaction, each attempt behind a savepoint, and the
 * rows still refused are left out, counted in `refusals` and kept in the
 * piece's record.
 */
export async function commitPiece(
  record: PieceRecord, rows: EntityRow[], refusals: Pick<Refusals, 'refuse'>,
): Promise<number> {
  const client = await pool.connect();
  let healthy = true;
  try {
    await client.query('BEGIN');
    const refused: RefusedRow[] = [];
    const own = { refuse: (id: string, error: unknown) => { refused.push({ id, reason: (error as Error).message }); refusals.refuse(id, error); } };
    const behindSavepoint = async (batch: EntityRow[]) => {
      await client.query('SAVEPOINT row_batch');
      try {
        await insertEntitiesOn(client, batch);
        await client.query('RELEASE SAVEPOINT row_batch');
      } catch (error) {
        await client.query('ROLLBACK TO SAVEPOINT row_batch');
        throw error;
      }
    };
    let written = 0;
    for (let at = 0; at < rows.length; at += ENTITY_BATCH) {
      written += await insertRefusing(rows.slice(at, at + ENTITY_BATCH), row => row.id, behindSavepoint, own);
    }
    await client.query(
      `INSERT INTO ${PIECES_TABLE} (piece, lines, written, spooled, spool_end, ring, refused) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [record.piece, record.lines, written, record.spooled, record.spoolEnd,
        Buffer.from(record.ring.buffer, record.ring.byteOffset, record.ring.byteLength), JSON.stringify(refused)],
    );
    await client.query('COMMIT');
    return written;
  } catch (error) {
    healthy = false;
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release(!healthy);
  }
}

/** The spool an earlier build left beside its copies, whatever it was built from: removed when a build starts afresh. */
export async function earlierSpool(): Promise<string | null> {
  const present = await pool.query<{ ok: boolean }>('SELECT to_regclass($1) IS NOT NULL AS ok', [RESUME_TABLE]);
  if (!present.rows[0]?.ok) return null;
  const row = await pool.query<{ spool: string }>(`SELECT spool FROM ${RESUME_TABLE}`);
  return row.rows[0]?.spool ?? null;
}

/** What the entities copy holds on disk now: what a build picking up after it does not write again. */
export async function entitiesCopySize(): Promise<number> {
  const result = await pool.query<{ size: string | null }>('SELECT pg_total_relation_size(to_regclass($1)) AS size', [next('wikidata_entities')]);
  return Number(result.rows[0]?.size ?? 0);
}

/** What the copies of every subset table take on disk, indexes included: what a build wrote (#1527). */
export async function nextTablesSize(): Promise<number> {
  const result = await pool.query<{ size: string | null }>(
    'SELECT sum(pg_total_relation_size(to_regclass(t))) AS size FROM unnest($1::text[]) AS t',
    [SUBSET_TABLES.map(next)],
  );
  return Number(result.rows[0]?.size ?? 0);
}

/** What the live derived tables take on disk, indexes included: what a re-derive writes again (#1526). */
export async function derivedTablesSize(): Promise<number> {
  const result = await pool.query<{ size: string | null }>(
    'SELECT sum(pg_total_relation_size(to_regclass(t))) AS size FROM unnest($1::text[]) AS t',
    [DERIVED_TABLES],
  );
  return Number(result.rows[0]?.size ?? 0);
}

/** What an earlier build of the same file and scope left to pick up after (#1493). */
export interface ResumeState {
  pieces: Map<number, { lines: number; written: number; spooled: number; ring: Uint32Array; refused: RefusedRow[] }>;
  /** Where the spool's last written piece ended: what of the spool is kept. */
  spoolEnd: number;
}

/**
 * The pieces an earlier build wrote, when its `_next` copies are there and
 * are for `resumeKey` (the same file and scope); else null, and the build
 * starts afresh.
 */
export async function resumableBuild(resumeKey: string): Promise<ResumeState | null> {
  const present = await pool.query<{ ok: boolean }>(
    `SELECT to_regclass($1) IS NOT NULL AND to_regclass($2) IS NOT NULL AND to_regclass($3) IS NOT NULL AS ok`,
    [RESUME_TABLE, PIECES_TABLE, next('wikidata_entities')],
  );
  if (!present.rows[0]?.ok) return null;
  const key = await pool.query<{ key: string }>(`SELECT key FROM ${RESUME_TABLE}`);
  if (key.rows.length !== 1 || key.rows[0].key !== resumeKey) return null;
  const rows = await pool.query<{ piece: number; lines: number; written: number; spooled: number; spool_end: string; ring: Buffer; refused: RefusedRow[] }>(
    `SELECT piece, lines, written, spooled, spool_end, ring, refused FROM ${PIECES_TABLE}`,
  );
  const state: ResumeState = { pieces: new Map(), spoolEnd: 0 };
  for (const row of rows.rows) {
    const ring = new Uint32Array(row.ring.byteLength / 4);
    new Uint8Array(ring.buffer).set(row.ring);
    state.pieces.set(row.piece, { lines: row.lines, written: row.written, spooled: row.spooled, ring, refused: row.refused });
    state.spoolEnd = Math.max(state.spoolEnd, Number(row.spool_end));
  }
  return state;
}

/**
 * Before a build picks up after its pass 2, undo what came after the pass:
 * the tables derived from the entities are made empty again and the
 * entities copy loses any index it was given, so the steps after the pass
 * run once, on the whole.
 */
export async function resetAfterPassTwo(): Promise<void> {
  await createDerivedNextTables();
  const client = await pool.connect();
  try {
    for (const index of await indexesOf(client, 'wikidata_entities')) {
      await client.query(index.constraint
        ? `ALTER TABLE ${next('wikidata_entities')} DROP CONSTRAINT IF EXISTS ${index.name}_next`
        : `DROP INDEX IF EXISTS ${index.name}_next`);
    }
  } finally {
    client.release();
  }
}

/** Empty `_next` copies of the derived tables alone, with no index yet. */
export async function createDerivedNextTables(): Promise<void> {
  for (const table of DERIVED_TABLES) {
    await pool.query(`DROP TABLE IF EXISTS ${next(table)}`);
    await pool.query(
      `CREATE UNLOGGED TABLE ${next(table)} (LIKE ${table} INCLUDING DEFAULTS INCLUDING CONSTRAINTS INCLUDING COMPRESSION INCLUDING STORAGE)`,
    );
  }
}

/** Drop the derived tables' `_next` copies, leaving an entities copy and its record for the build that may pick up after it. */
export async function dropDerivedNextTables(): Promise<void> {
  for (const table of DERIVED_TABLES) await pool.query(`DROP TABLE IF EXISTS ${next(table)}`);
}

export async function dropNextTables(): Promise<void> {
  for (const table of SUBSET_TABLES) await pool.query(`DROP TABLE IF EXISTS ${next(table)}`);
  await pool.query(`DROP TABLE IF EXISTS ${RESUME_TABLE}, ${PIECES_TABLE}`);
}

/**
 * A kept entity to insert: its compact JSON, or that JSON already quoted as an
 * element of a Postgres array literal (`arrayItemOf`), as a worker thread
 * makes it (#1479) — so the thread that inserts does not escape every quote
 * of every entity, and the row crosses threads once, not twice.
 */
export type EntityRow = { id: string; sitelinkCount: number } & ({ entity: string } | { arrayItem: string });

/** Rows per insert statement: a few megabytes of JSON. */
const ENTITY_BATCH = 2000;

async function insertEntitiesOn(client: PoolClient, rows: EntityRow[]): Promise<void> {
  if (rows.length === 0) return;
  await client.query(
    `INSERT INTO ${next('wikidata_entities')} (id, sitelink_count, entity)
     SELECT * FROM unnest($1::text[], $2::int[], $3::jsonb[])`,
    [rows.map(r => r.id), rows.map(r => r.sitelinkCount), `{${rows.map(r => ('arrayItem' in r ? r.arrayItem : arrayItemOf(r.entity))).join(',')}}`],
  );
}

export interface LabelRow {
  id: string;
  language: string;
  label: string | null;
  description: string | null;
}

export async function insertLabels(rows: LabelRow[]): Promise<void> {
  if (rows.length === 0) return;
  await pool.query(
    `INSERT INTO ${next('wikidata_labels')} (id, language, label, description)
     SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[])`,
    [rows.map(r => r.id), rows.map(r => r.language), rows.map(r => r.label), rows.map(r => r.description)],
  );
}

/**
 * How many disjoint statements a derivation runs at once, each on a client
 * and a core of its own: as one statement, deriving the claims of a full
 * build's entities took the better part of an hour (22 s for 192 MB of
 * entities, #1479). A part is the entities whose id hashes to it, so the
 * parts never overlap and together are the whole. At most four: each holds a
 * client of the pool the API shares (`db/index.ts`) for minutes, and the
 * cores counted are the backend's, not the database's.
 */
const DERIVE_PARTS = Math.min(4, Math.max(1, availableParallelism()));

/**
 * Run the statement `sql(at)` makes once per part, all at once; `at` is the
 * condition that picks a part's entities, over the two parameters after
 * `params`. A part that fails cancels the others and is the error thrown, so
 * no statement is left inserting into a table the failed build drops.
 */
/** What a long step says while it runs: which of its statements, how far (#1519). */
export type StepReport = (detail: string) => void;

async function inParts(
  signal: AbortSignal, parts: number, params: unknown[], sql: (at: string) => string, onPartDone?: (done: number) => void,
): Promise<void> {
  // An abort that came before this would never reach `follow` below.
  signal.throwIfAborted();
  // bigint: abs() of the one int hashtext() can answer with no positive twin would overflow.
  const at = `abs(hashtext(e.id)::bigint) % $${params.length + 1} = $${params.length + 2}`;
  const local = new AbortController();
  const follow = () => local.abort(signal.reason);
  signal.addEventListener('abort', follow, { once: true });
  let first: unknown = null;
  let done = 0;
  try {
    const settled = await Promise.allSettled(Array.from({ length: parts }, (_, part) =>
      cancellable(local.signal, sql(at), [...params, parts, part]).then(rows => {
        done += 1;
        onPartDone?.(done);
        return rows;
      }, (error: unknown) => {
        first ??= error;
        local.abort(error);
        throw error;
      })));
    if (settled.some(outcome => outcome.status === 'rejected')) throw first;
  } finally {
    signal.removeEventListener('abort', follow);
  }
  signal.throwIfAborted();
}

/**
 * The claims, the kept entities' labels and the sitelinks, derived from the
 * entities. An item value is told from a string by its property's datatype,
 * which the kept property entities carry, and from an unknown or no value
 * (`{"somevalue": true}`, `{"novalue": true}`) by being a string: those stay
 * in `value`, so `value_item` only ever holds an id.
 *
 * Which of the claimed properties take an item is read once, before the
 * parts start, and handed to each as a list (#1523). Joining the entities
 * table for it instead had every part hash all of the table, which has no
 * index yet: 24 million rows and tens of gigabytes of temporary files on a
 * full build, to find a few dozen property entities.
 */
export async function deriveFromEntities(
  signal: AbortSignal,
  parts = DERIVE_PARTS,
  /** The entities copy a build wrote, or the live table a re-derive reads (#1526). */
  entities: string = next('wikidata_entities'),
  report?: StepReport,
): Promise<void> {
  // The parts of a statement run at once, so what is said is how many have ended.
  const say = (what: string) => (done: number) => report?.(`${what}, ${done} of ${parts} parts done`);
  const itemProperties = (await cancellable<{ id: string }>(
    signal,
    `SELECT id FROM ${entities}
      WHERE id = ANY($1::text[]) AND entity->>'datatype' = 'wikibase-item'`,
    [CLAIM_PROPERTIES],
  )).map(row => row.id);
  say('claims')(0);
  await inParts(signal, parts, [CLAIM_PROPERTIES, itemProperties], at =>
    `INSERT INTO ${next('wikidata_claims')} (subject, property, statement_id, rank, value_item, value, qualifiers)
     SELECT e.id, c.property, s->>'id',
            CASE s->>'rank' WHEN 'preferred' THEN 1 WHEN 'deprecated' THEN -1 ELSE 0 END,
            CASE WHEN c.property = ANY($2::text[]) AND jsonb_typeof(s->'value') = 'string' THEN s->>'value' END,
            CASE WHEN c.property = ANY($2::text[]) AND jsonb_typeof(s->'value') = 'string' THEN NULL ELSE s->'value' END,
            s->'qualifiers'
       FROM ${entities} e
      CROSS JOIN LATERAL jsonb_each(e.entity->'claims') AS c(property, statements)
      CROSS JOIN LATERAL jsonb_array_elements(c.statements) AS s
      WHERE e.id LIKE 'Q%' AND c.property = ANY($1::text[]) AND ${at}`, say('claims'));
  // The languages of either term object. `->` and `||` bind alike and from
  // the left, so each object is bracketed before the merge, or it reads as
  // `(labels || entity)->'descriptions'`: the description languages alone.
  say('labels')(0);
  await inParts(signal, parts, [], at =>
    `INSERT INTO ${next('wikidata_labels')} (id, language, label, description)
     SELECT e.id, k.language, e.entity->'labels'->>k.language, e.entity->'descriptions'->>k.language
       FROM ${entities} e
      CROSS JOIN LATERAL jsonb_object_keys((e.entity->'labels') || (e.entity->'descriptions')) AS k(language)
      WHERE ${at}`, say('labels'));
  say('sitelinks')(0);
  await inParts(signal, parts, [], at =>
    `INSERT INTO ${next('wikidata_sitelinks')} (id, site, title)
     SELECT e.id, l.site, l.title
       FROM ${entities} e
      CROSS JOIN LATERAL jsonb_each_text(e.entity->'sitelinks') AS l(site, title)
      WHERE ${at}`, say('sitelinks'));
}

/** What the class tree walk's session may use: sort and hash memory enough for its edges' hash in one batch. */
export const CLASS_WALK_SESSION: readonly (readonly [string, string])[] = [['work_mem', '512MB']];

/**
 * For every class a kept item is an instance of, the class and every class
 * above it through subclass of, by each class's best statements as
 * `wdt:P279*` follows them: its preferred ones where it has any, its normal
 * ones otherwise, never a deprecated one. An unknown or no value is ranked
 * with the rest, as `wdt:` and `subsetClassTree` (`kit.ts`) rank it, so a class
 * whose preferred parent is unknown climbs no further. Every reader of the
 * closure answers as a live twin (`docs/tech/dumps.md` § The class closure
 * follows the best statements, #2854).
 *
 * The subclass edges are read once, before the walk (`edges`, materialized):
 * joined to the claims table directly, every step of the recursion hashed a
 * fresh scan of all of it, some 31 million claims, to find the 5.2 million
 * edges, once per level of the tree. Read once, the walk took 30 s on the
 * subset of 2026-10-05 where it had taken about five minutes (#1520), and
 * gave the same 4,583,879 rows.
 *
 * The edges' hash, some 320 MB for the 5.2 million edges of the subset of
 * 2026-10-19, is reused from one level to the next only when it fits in one
 * batch. Under the server's default 4 MB of `work_mem` it was cut into 64
 * batches and built again at each of the walk's 26 levels; with
 * `CLASS_WALK_SESSION` it is built once: the walk over the live tables took
 * 8 s against 26 s.
 */
export async function deriveClassClosure(signal: AbortSignal): Promise<void> {
  await cancellable(
    signal,
    `INSERT INTO ${next('wikidata_class_closure')} (class, ancestor)
     WITH RECURSIVE edges AS MATERIALIZED (
       SELECT subject, value_item FROM (
         SELECT subject, value_item, rank, max(rank) OVER (PARTITION BY subject) AS best
           FROM ${next('wikidata_claims')}
          WHERE property = 'P279' AND rank >= 0
       ) statements
        WHERE rank = best AND value_item IS NOT NULL
     ),
     up(class, ancestor) AS (
       SELECT DISTINCT value_item, value_item FROM ${next('wikidata_claims')}
        WHERE property = 'P31' AND value_item IS NOT NULL
       UNION
       SELECT up.class, e.value_item FROM up JOIN edges e ON e.subject = up.ancestor
     )
     SELECT class, ancestor FROM up`,
    [], undefined, CLASS_WALK_SESSION,
  );
}

export interface IndexDefinition {
  name: string;
  constraint: 'p' | 'u' | null;
  definition: string;
}

/**
 * The live table's indexes and key constraints, as statements on its `_next` copy; English Wikipedia's structure
 * tables copy theirs the same way (`wikipedia/structureTables.ts`). A table is the workbench's unless `schema` names
 * another: the Wikivoyage articles a curator reads are serving, and swapped in with the usage (`wikivoyage/usageTables.ts`).
 */
export async function indexesOf(client: PoolClient, table: string, schema: string = WORKBENCH_SCHEMA): Promise<IndexDefinition[]> {
  const result = await client.query<{ name: string; constraint: 'p' | 'u' | null; index_def: string; constraint_def: string | null }>(
    `SELECT i.relname AS name, con.contype AS constraint, pg_get_indexdef(i.oid) AS index_def,
            pg_get_constraintdef(con.oid) AS constraint_def
       FROM pg_index x
       JOIN pg_class i ON i.oid = x.indexrelid
       JOIN pg_class t ON t.oid = x.indrelid
       JOIN pg_namespace n ON n.oid = t.relnamespace
       LEFT JOIN pg_constraint con ON con.conindid = i.oid AND con.contype IN ('p', 'u')
      WHERE n.nspname = $2 AND t.relname = $1`,
    [table, schema],
  );
  return result.rows.map(row => ({
    name: row.name,
    constraint: row.constraint,
    definition: row.constraint ? row.constraint_def! : row.index_def,
  }));
}

/** How often a running index's progress is read back, for the step's report. */
const INDEX_PROGRESS_EVERY_MS = 5_000;

/** What `pg_stat_progress_create_index` says of the index the backend `pid` is building, in words. */
async function indexProgress(pid: number): Promise<string | null> {
  const { rows: [row] } = await pool.query<{ phase: string; blocks_done: string; blocks_total: string; tuples_done: string; tuples_total: string }>(
    'SELECT phase, blocks_done, blocks_total, tuples_done, tuples_total FROM pg_stat_progress_create_index WHERE pid = $1',
    [pid],
  );
  if (!row) return null;
  const share = (done: string, total: string) => (Number(total) > 0 ? `, ${Math.floor((Number(done) / Number(total)) * 100)} %` : '');
  return `${row.phase}${share(row.blocks_done, row.blocks_total) || share(row.tuples_done, row.tuples_total)}`;
}

/**
 * How many index statements run at once, each on a client of its own, so the
 * indexes of a build share the machine instead of queueing on one core
 * (#1520). Four keeps the clients held from the pool the API shares
 * (`db/index.ts`) as few as deriving holds.
 */
export const INDEX_LANES = 4;

/**
 * What each index statement's session may use: sort memory, and the parallel
 * workers Postgres may give one index build. Four lanes of two workers stay
 * within the eight worker processes a default server allows, and four
 * gigabytes of sort memory within the database's share of the box.
 */
export const INDEX_SESSION: readonly (readonly [string, string])[] = [
  ['maintenance_work_mem', '1GB'],
  ['max_parallel_maintenance_workers', '2'],
];

interface IndexStatement { table: SubsetTable; name: string; constraint: boolean; sql: string }

/** Run `tasks` at most `lanes` at a time; the first to fail stops the rest from starting, and is the error thrown. */
async function inLanes(lanes: number, tasks: readonly (() => Promise<void>)[]): Promise<void> {
  let at = 0;
  let failed: unknown = null;
  const lane = async () => {
    while (failed === null && at < tasks.length) {
      const task = tasks[at++];
      try {
        await task();
      } catch (error) {
        failed ??= error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(lanes, tasks.length) }, lane));
  if (failed !== null) throw failed;
}

/**
 * Give each `_next` copy the indexes its live table has, under the live names
 * with `_next` appended, `INDEX_LANES` statements at a time. A table's key
 * constraint is built before its other indexes, since adding a constraint
 * locks the table against every other statement on it, while two plain index
 * builds on one table do not wait for each other.
 */
export async function indexNextTables(signal: AbortSignal, only: readonly SubsetTable[] = SUBSET_TABLES, report?: StepReport): Promise<void> {
  const statements: IndexStatement[] = [];
  const client = await pool.connect();
  try {
    for (const table of only) {
      for (const index of await indexesOf(client, table)) {
        statements.push({
          table,
          name: index.name,
          constraint: index.constraint !== null,
          sql: index.constraint
            ? `ALTER TABLE ${next(table)} ADD CONSTRAINT ${index.name}_next ${index.definition}`
            : index.definition
              .replace(`INDEX ${index.name} ON`, `INDEX ${index.name}_next ON`)
              .replace(`ON ${inWorkbench(table)} `, `ON ${next(table)} `),
        });
      }
    }
  } finally {
    client.release();
  }

  // A statement that fails cancels the others, so no index keeps building on a copy the failed build drops.
  signal.throwIfAborted();
  const local = new AbortController();
  const follow = () => local.abort(signal.reason);
  signal.addEventListener('abort', follow, { once: true });
  const building = new Map<string, number | null>();
  let built = 0;
  const named = (name: string, phases: Map<string, string>) => (phases.has(name) ? `${name} (${phases.get(name)})` : name);
  const say = (phases: Map<string, string> = new Map()) => {
    const running = [...building.keys()].map(name => named(name, phases)).join(', ');
    const progress = `${built} of ${statements.length} indexes built`;
    report?.(running ? `${progress}; building ${running}` : progress);
  };
  // Each running index's own phase, read while it builds: one statement can take minutes on the entities copy.
  const poll = report ? setInterval(() => {
    const running = [...building].filter((entry): entry is [string, number] => entry[1] !== null);
    Promise.all(running.map(async ([name, pid]) => [name, await indexProgress(pid)] as const)).then(read => {
      const phases = new Map(read.filter((entry): entry is readonly [string, string] => entry[1] !== null));
      if (building.size > 0) say(phases);
    }).catch(() => undefined);
  }, INDEX_PROGRESS_EVERY_MS) : null;

  const run = async (statement: IndexStatement) => {
    building.set(statement.name, null);
    say();
    try {
      await cancellable(local.signal, statement.sql, [], pid => { building.set(statement.name, pid); }, INDEX_SESSION);
      built += 1;
    } catch (error) {
      local.abort(error);
      throw error;
    } finally {
      building.delete(statement.name);
    }
    say();
  };
  // One task per table for its constraints, which must stand before the
  // table's other indexes start, then one task per plain index.
  const constraintsDone = new Map<SubsetTable, Promise<void>>();
  const tasks: (() => Promise<void>)[] = [];
  for (const table of only) {
    const constraints = statements.filter(s => s.table === table && s.constraint);
    let release!: () => void;
    let fail!: (error: unknown) => void;
    constraintsDone.set(table, new Promise<void>((resolve, reject) => { release = resolve; fail = reject; }));
    // A rejection nobody waits for yet must not end the process.
    constraintsDone.get(table)!.catch(() => undefined);
    tasks.push(async () => {
      try {
        for (const statement of constraints) await run(statement);
        release();
      } catch (error) {
        fail(error);
        throw error;
      }
    });
  }
  for (const statement of statements.filter(s => !s.constraint)) {
    tasks.push(async () => {
      await constraintsDone.get(statement.table);
      await run(statement);
    });
  }
  try {
    await inLanes(INDEX_LANES, tasks);
    // A copy holds no statistics until it is analyzed, so the class tree walk
    // and every reader after the swap would plan blind until autovacuum came
    // round to it (#1520): on the class tree, 2 min instead of 26 s.
    const copies = only.length === 1 ? 'the copy' : `the ${only.length} copies`;
    report?.(`${built} of ${statements.length} indexes built; analyzing ${copies}`);
    // A failed analyze cancels the others, as a failed index does.
    await inLanes(INDEX_LANES, only.map(table => async () => {
      try {
        await cancellable(local.signal, `ANALYZE ${next(table)}`);
      } catch (error) {
        local.abort(error);
        throw error;
      }
    }));
  } finally {
    signal.removeEventListener('abort', follow);
    if (poll) clearInterval(poll);
  }
  signal.throwIfAborted();
}

/**
 * Replace the live tables with their `_next` copies and record the build, in
 * one transaction. A re-derive swaps the derived tables alone (#1526), and
 * leaves the record a cut build keeps for the next build of its file.
 */
export async function swapIn(
  buildId: number, dumpDate: string, counts: Record<string, number>, rules: BuildRules, only: readonly SubsetTable[] = SUBSET_TABLES,
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const table of only) {
      const indexes = await indexesOf(client, table);
      await client.query(`DROP TABLE ${inWorkbench(table)}`);
      await client.query(`ALTER TABLE ${next(table)} RENAME TO ${table}`);
      for (const index of indexes) await client.query(`ALTER INDEX ${inWorkbench(index.name + '_next')} RENAME TO ${index.name}`);
    }
    if (only.includes('wikidata_entities')) await client.query(`DROP TABLE IF EXISTS ${RESUME_TABLE}, ${PIECES_TABLE}`);
    await client.query(
      'INSERT INTO wikidata_subset_builds (build_id, dump_date, counts, rules) VALUES ($1, $2, $3, $4)',
      [buildId, dumpDate, JSON.stringify(counts), JSON.stringify(rules)],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * The labels of the ring, the entities the kept items name without keeping
 * them, carried from the live table into its `_next` copy: they come from the
 * dump's terms (`labelTheRing`), which a re-derive does not read (#1526). A
 * live label whose id is a kept entity is derived again from that entity.
 */
export async function carryRingLabels(signal: AbortSignal): Promise<void> {
  await cancellable(
    signal,
    `INSERT INTO ${next('wikidata_labels')} (id, language, label, description)
     SELECT l.id, l.language, l.label, l.description FROM wikidata_labels l
      WHERE NOT EXISTS (SELECT 1 FROM wikidata_entities e WHERE e.id = l.id)`,
  );
}

/**
 * Whether the entities table holds any row, as SQL, for a statement that reads
 * the subset and must not read an emptied one as answered (`entitiesAreHeld`).
 */
export const ENTITIES_HELD_SQL = 'EXISTS (SELECT 1 FROM wikidata_entities)';

/**
 * Whether the entities table holds any row. It is unlogged (ADR-0105 decision
 * 5): a crash of the database empties it while the logged record of the build
 * still says a subset is in place.
 */
export async function entitiesAreHeld(): Promise<boolean> {
  const result = await pool.query<{ held: boolean }>(`SELECT ${ENTITIES_HELD_SQL} AS held`);
  return Boolean(result.rows[0]?.held);
}

/**
 * The subset a reader reads, or null where none is held: none built, or one a
 * database crash emptied while its record stands (`entitiesAreHeld`). A reader
 * that read empty tables as answered would clear what it reads them for.
 */
export async function heldSubset(): Promise<{ dumpDate: string } | null> {
  const subset = await latestSubset();
  return subset && await entitiesAreHeld() ? subset : null;
}

/** The counts and rules the subset now in place was recorded with, or null where none is. */
export async function latestSubsetCounts(): Promise<{ dumpDate: string; counts: Record<string, number>; rules: BuildRules | null } | null> {
  const result = await pool.query<{ dump_date: string; counts: Record<string, number>; rules: BuildRules | null }>(
    `SELECT to_char(dump_date, 'YYYY-MM-DD') AS dump_date, counts, rules FROM wikidata_subset_builds
      ORDER BY swapped_at DESC LIMIT 1`,
  );
  const row = result.rows[0];
  return row ? { dumpDate: row.dump_date, counts: row.counts, rules: row.rules } : null;
}

/** The subset build now in place, if any, with what it needs to match the code (#1583). */
export async function latestSubset(): Promise<{ dumpDate: string; swappedAt: Date; needs: CopyNeeds } | null> {
  const result = await pool.query<{ dump_date: string; swapped_at: Date; rules: BuildRules | null }>(
    `SELECT to_char(dump_date, 'YYYY-MM-DD') AS dump_date, swapped_at, rules FROM wikidata_subset_builds
      ORDER BY swapped_at DESC LIMIT 1`,
  );
  const row = result.rows[0];
  return row ? { dumpDate: row.dump_date, swappedAt: row.swapped_at, needs: whatTheCopyNeeds(row.rules) } : null;
}
