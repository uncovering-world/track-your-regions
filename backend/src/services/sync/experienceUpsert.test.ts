/**
 * Tests for the provenance-aware experience upsert.
 *
 * The upsert has to answer two questions: what the row looked like before,
 * and what it looks like now. Since #822 it answers them under a lock it takes
 * first, in one transaction per object, and writes the place's membership in
 * the run's kind beside the place. These tests pin the shape of that answer,
 * the order of the statements, and the promise that a dry run writes nothing.
 *
 * A mocked pool only pins the SQL's text; it never runs the query, so it cannot
 * prove the metadata merge actually behaves as claimed. That proof is at the
 * database level instead -- a live sync run, and the statement run against real
 * rows inside BEGIN...ROLLBACK -- documented in the commit that introduced the
 * per-key guard below, not in these regexes.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn(), connect: vi.fn() },
  rollbackQuietly: vi.fn(async () => undefined),
}));

import { pool, rollbackQuietly } from '../../db/index.js';
import { membershipAdmittedSql, placeOfferedSql, placeVisibleSql } from '../../db/membership.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from './experienceUpsert.js';
import { SYNC_OWNED_METADATA_KEYS } from './changeSet.js';

/** The hold and the refused writer as the snapshot read selects them (#2391). */
const GATE = '(SELECT requires_curation FROM experience_sources WHERE id = $1)';
const OWN_REFUSED = `COALESCE(NOT ${membershipAdmittedSql('sm')}, false)`;
// The hold, and whether a reader sees the place now whatever the source, which the lifetime gate asks (#2649).
const HOLD_SELECT = `(${GATE} AND (${placeOfferedSql('e')} OR (${OWN_REFUSED} AND ${placeVisibleSql('e')}))) AS was_held, ${placeOfferedSql('e')} AS seen,`
  + ` (${GATE} AND ${OWN_REFUSED}) AS refused_writer`;

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const mockedConnect = pool.connect as unknown as ReturnType<typeof vi.fn>;
const mockedRollback = rollbackQuietly as unknown as ReturnType<typeof vi.fn>;

const PARAMS: ExperienceUpsertParams = {
  sourceId: 1,
  externalId: '156',
  name: 'Serengeti National Park',
  nameLocal: { en: 'Serengeti National Park' },
  subtitle: null,
  description: 'Vast plains.',
  type: 'natural',
  tags: ['natural'],
  lon: 34.8333,
  lat: -2.3333,
  countryCodes: ['TZ'],
  countryNames: ['Tanzania'],
  imageUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/Serengeti.jpg',
  metadata: { unescoUrl: 'https://whc.unesco.org/en/list/156' },
};

/** The run's record's kind facts, which its membership stores: UNESCO sends none (#2648). */
const FACTS = JSON.stringify({});

/** The row the read after the lock returns: the place as it stood, and the hold decided on it. */
function storedRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 501,
    curated_fields: [],
    missing_since: null,
    source_membership: 'present',
    name: PARAMS.name,
    name_local: PARAMS.nameLocal,
    subtitle: PARAMS.subtitle,
    description: PARAMS.description,
    type: PARAMS.type,
    tags: PARAMS.tags,
    lon: PARAMS.lon,
    lat: PARAMS.lat,
    country_codes: PARAMS.countryCodes,
    country_names: PARAMS.countryNames,
    image_url: PARAMS.imageUrl,
    metadata: PARAMS.metadata,
    // The read's own answer to "would the gate hold this write?", which is
    // what the statement is then told. Stated rather than left undefined, so a
    // fixture is never describing a run whose gate nobody had decided.
    was_held: false,
    ...overrides,
  };
}

/** The upsert's row: the place as written, and the membership's pointer. */
function writtenRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 501,
    inserted: false,
    curated_fields: [],
    name: PARAMS.name,
    name_local: PARAMS.nameLocal,
    subtitle: PARAMS.subtitle,
    description: PARAMS.description,
    type: PARAMS.type,
    tags: PARAMS.tags,
    lon: PARAMS.lon,
    lat: PARAMS.lat,
    country_codes: PARAMS.countryCodes,
    country_names: PARAMS.countryNames,
    image_url: PARAMS.imageUrl,
    metadata: PARAMS.metadata,
    membership_id: 70,
    // Returned so an unchanged row with nothing held costs no further
    // statement; a test that omitted it would exercise the wrong branch.
    pending_change_sync_log_id: null,
    ...overrides,
  };
}

const client = { query: vi.fn(), release: vi.fn() };

/**
 * What the connection answers, by statement: the locked read with the stored
 * row (or none), the upsert with the written row, everything else with nothing.
 */
function given(stored: Record<string, unknown> | null, written: Record<string, unknown> = writtenRow()) {
  client.query.mockImplementation(async (sql: string) => {
    if (/INSERT INTO experiences/.test(sql)) return { rows: [written] };
    // The membership names the place the run's source knows by its id, before
    // the lock and again after it (`lockSourcedExperience`, ADR-0084), under
    // the run's own key (no redirect followed, #1895).
    if (/SELECT m\.experience_id AS id, m\.external_id AS "from" FROM source_records m/.test(sql)) {
      return { rows: stored ? [{ id: stored.id, from: PARAMS.externalId }] : [] };
    }
    // The lock, in a statement of its own, answers with the id or nothing;
    // the read after it answers with the row (`db/locks.ts`).
    if (/FOR NO KEY UPDATE/.test(sql)) return { rows: stored ? [{ id: stored.id }] : [] };
    if (/AS was_held/.test(sql)) return { rows: stored ? [stored] : [] };
    return { rows: [] };
  });
}

/** Every statement the connection ran, in order. */
/** A statement with its whitespace folded, for matching a clause across lines. */
const collapse = (sql: string): string => sql.replace(/\s+/g, ' ');

function sentSql(): string[] {
  return client.query.mock.calls.map(call => String(call[0]));
}

function callMatching(pattern: RegExp): [string, unknown[]] {
  const call = client.query.mock.calls.find(c => pattern.test(String(c[0])));
  if (!call) throw new Error(`no statement matching ${pattern}`);
  return [String(call[0]), call[1] as unknown[]];
}

const lockedRead = () => callMatching(/FOR NO KEY UPDATE/);
const snapshotRead = () => callMatching(/AS was_held/);
const upsert = () => callMatching(/INSERT INTO experiences/);

/**
 * Everything the experiences `ON CONFLICT DO UPDATE SET` list contains, as
 * text: from the first `DO UPDATE SET` to the `RETURNING` that ends it. Its
 * own helper because two rules read the same slice and only one of them can
 * afford to parse it: `assignmentsOf` recognises an assignment by how a line
 * starts, so a column assigned mid-line is invisible to it — see the rules
 * about columns this statement must NOT assign.
 */
function setListOf(sql: string): string {
  const afterConflict = sql.slice(sql.indexOf('DO UPDATE SET'));
  return afterConflict.slice(0, afterConflict.indexOf('RETURNING'));
}

/** The membership CTE's own `DO UPDATE SET` list, the second in the statement. */
function membershipSetListOf(sql: string): string {
  const first = sql.indexOf('DO UPDATE SET');
  const second = sql.indexOf('DO UPDATE SET', first + 1);
  const afterConflict = sql.slice(second);
  return afterConflict.slice(0, afterConflict.indexOf('RETURNING'));
}

/**
 * Every `column = expression` the experiences set list assigns, by column.
 *
 * Read as assignments rather than matched as text, so a column is judged by
 * what the statement does to it: an assignment is found however it is written,
 * a comment that merely names a column is not one, and `RETURNING` and the
 * outer `SELECT` — which may legitimately name any of these columns — are
 * outside the slice entirely.
 */
function assignmentsOf(sql: string): Map<string, string> {
  return assignmentsIn(setListOf(sql));
}

/** The same, over any set list — the membership's included. */
function assignmentsIn(setList: string): Map<string, string> {
  const assignments = new Map<string, string>();
  let column: string | null = null;
  let expression: string[] = [];
  const flush = () => {
    if (column) assignments.set(column, expression.join('\n').trim());
  };

  for (const line of setList.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.startsWith('--')) continue;
    // A digit is part of a column name — `area_km2` is one — and a pattern of
    // letters alone did not merely miss it: the line was swallowed into the
    // expression of the assignment above, so the column read as unassigned
    // while its neighbour's arm read as longer than it is.
    const starts = /^([a-z_][a-z0-9_]*) = (.*)$/.exec(trimmed);
    if (starts) {
      flush();
      [, column] = starts;
      expression = [starts[2]];
    } else if (column) {
      expression.push(trimmed);
    }
  }
  flush();
  return assignments;
}

/** The membership CTE, from its INSERT to its RETURNING. */
function membershipCteOf(sql: string): string {
  const start = sql.indexOf('INSERT INTO source_records');
  return sql.slice(start, sql.indexOf('RETURNING', start));
}

beforeEach(() => {
  mockedQuery.mockReset();
  // What a preview reads after its row: no other source's view of the place.
  mockedQuery.mockResolvedValue({ rows: [] });
  mockedConnect.mockReset();
  mockedRollback.mockReset();
  client.query.mockReset();
  client.release.mockReset();
  mockedConnect.mockResolvedValue(client);
  given(storedRow());
});

describe('upsertExperienceRecord', () => {
  it('reports a created row when the insert did not conflict', async () => {
    given(null, writtenRow({ inserted: true }));

    const result = await upsertExperienceRecord(PARAMS);

    expect(result.experienceId).toBe(501);
    expect(result.changeSet.changeType).toBe('created');
    expect(result.nameSnapshot).toBe('Serengeti National Park');
  });

  it('reports unchanged when the stored row already matched', async () => {
    const result = await upsertExperienceRecord(PARAMS);

    expect(result.changeSet.changeType).toBe('unchanged');
    expect(result.changeSet.changedFields).toEqual([]);
  });

  it('tidies every name before the diff and the write, so a run reports no rename it only tidied', async () => {
    // What a label service passes through (#835): the stored row is tidy —
    // migration 047 made it so — and the source goes on offering the runs.
    const tidy = { en: 'St. John on Patmos', ar: 'يوحنا في بطمس' };
    given(
      storedRow({ name: 'St. John on Patmos', name_local: tidy, metadata: { ...PARAMS.metadata, creators: ['Ivan Shishkin'] } }),
      writtenRow({ name: 'St. John on Patmos' }),
    );

    const result = await upsertExperienceRecord({
      ...PARAMS,
      name: ' St. John  on Patmos ',
      nameLocal: { en: 'St. John  on Patmos', ar: 'يوحنا\u00a0في بطمس' },
      metadata: { ...PARAMS.metadata, creators: ['Ivan  Shishkin'] },
    });

    expect(result.changeSet.changeType).toBe('unchanged');
    expect(result.nameSnapshot).toBe('St. John on Patmos');
    const [, params] = upsert();
    expect(params).toContain('St. John on Patmos');
    expect(params).toContain(JSON.stringify(tidy));
    const bound = params.filter((p): p is string => typeof p === 'string');
    expect(bound.some(p => p.includes('"Ivan Shishkin"'))).toBe(true);
    expect(bound.filter(p => /\s\s|\u00a0/.test(p))).toEqual([]);
  });

  it('reports the fields that differ from the stored row', async () => {
    given(storedRow({ description: 'An older summary.' }));

    const result = await upsertExperienceRecord(PARAMS);

    expect(result.changeSet.changeType).toBe('updated');
    expect(result.changeSet.changedFields.map(f => f.field)).toEqual(['description']);
  });

  it('surfaces a curated field as a conflict, using the stored curated_fields', async () => {
    given(
      storedRow({ curated_fields: ['description'], description: 'Curator wording.' }),
      writtenRow({ curated_fields: ['description'], description: 'Curator wording.' }),
    );

    const result = await upsertExperienceRecord(PARAMS);

    expect(result.changeSet.changeType).toBe('unchanged');
    expect(result.changeSet.curatedConflicts.map(f => f.field)).toEqual(['description']);
  });

  it('stamps provenance on the written row', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 9 });

    const [sql, params] = upsert();
    expect(sql).toContain('last_seen_sync_log_id');
    expect(sql).toContain('first_seen_sync_log_id');
    expect(params).toContain(9);
  });

  it('clears a stale missing flag when the source produces the row again', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 9 });

    expect(upsert()[0]).toContain('missing_since = NULL');
  });

  it('labels the change with the stored name, not a rejected proposal', async () => {
    given(
      storedRow({ curated_fields: ['name'], name: 'Curator wording for Serengeti' }),
      writtenRow({ curated_fields: ['name'], name: 'Curator wording for Serengeti' }),
    );

    const result = await upsertExperienceRecord(PARAMS, { syncLogId: 9 });

    // The source proposed PARAMS.name and was refused; labelling the row with
    // the refused name would name an experience the curator has never seen
    expect(result.nameSnapshot).toBe('Curator wording for Serengeti');
  });

  it('reports that a row had been missing, so the run can call it a return', async () => {
    given(storedRow({ missing_since: '2026-07-01T00:00:00Z' }));

    const result = await upsertExperienceRecord(PARAMS, { syncLogId: 9 });

    expect(result.returnedFromMissing).toBe(true);
  });

  it('reports no return for a row that was never missing', async () => {
    const result = await upsertExperienceRecord(PARAMS, { syncLogId: 9 });

    expect(result.returnedFromMissing).toBe(false);
  });

  it('reports no return for a row it has just created', async () => {
    given(null, writtenRow({ inserted: true }));

    const result = await upsertExperienceRecord(PARAMS, { syncLogId: 9 });

    expect(result.returnedFromMissing).toBe(false);
  });

  it('reports a return for a row a curator had already called former', async () => {
    // The verdict is what cleared `missing_since`, so the flag alone would
    // miss the one event that contradicts it — and nothing else would say so
    given(storedRow({ missing_since: null, source_membership: 'former' }));

    const result = await upsertExperienceRecord(PARAMS, { syncLogId: 9 });

    expect(result.returnedFromMissing).toBe(true);
  });

  it('puts a former row back to present, since the source now lists it', async () => {
    given(storedRow({ source_membership: 'former' }), writtenRow({ membership_id: 77, membership_former: true }));

    const result = await upsertExperienceRecord(PARAMS, { syncLogId: 9 });

    expect(result.returnedFromMissing).toBe(true);
    const [sql] = upsert();
    // Back to present through its listing, which opens where its source had
    // dropped it; the schema derives the column, so the run never writes it
    // (ADR-0217 decision 4, #2649).
    expect(membershipSetListOf(sql)).not.toContain('source_membership');
    const [reopen, params] = callMatching(/UPDATE record_listings/);
    expect(reopen).toContain("l.ending = 'dropped'");
    expect(params).toEqual([[77], 501]);
    // Existence is deliberately untouched: a listing says nothing about
    // whether the thing still stands. Asserting the absence of one particular
    // assignment would pass on any other — reject the column outright.
    // Split rather than matched: `\s*` beside `\n` is a backtracking hazard
    // the linter rejects, and the assignment list is one clause per line anyway
    expect(sql.split('\n').some(line => /^\s*existence =/.test(line))).toBe(false);
  });
});

describe('a dry run', () => {
  it('reads without writing', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [{
        id: 501,
        curated_fields: [],
        name: 'Serengeti National Park',
        name_local: PARAMS.nameLocal,
        subtitle: null,
        description: 'An older summary.',
        type: 'natural',
        tags: ['natural'],
        lon: PARAMS.lon,
        lat: PARAMS.lat,
        country_codes: ['TZ'],
        country_names: ['Tanzania'],
        image_url: PARAMS.imageUrl,
        metadata: PARAMS.metadata,
      }],
    });

    const result = await upsertExperienceRecord(PARAMS, { dryRun: true });

    const sql = String(mockedQuery.mock.calls[0][0]);
    expect(sql).toContain('SELECT');
    expect(sql).not.toContain('INSERT');
    // No connection is even taken: a preview holds no lock and opens no
    // transaction, because it writes nothing to protect.
    expect(mockedConnect).not.toHaveBeenCalled();
    expect(result.changeSet.changeType).toBe('updated');
    expect(result.changeSet.changedFields.map(f => f.field)).toEqual(['description']);
  });

  it('reports created when no row exists yet', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    const result = await upsertExperienceRecord(PARAMS, { dryRun: true });

    expect(result.changeSet.changeType).toBe('created');
    expect(result.experienceId).toBe(0);
  });

  it('labels a held row with the name the run would keep', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [{
        id: 501,
        curated_fields: [],
        was_held: true,
        name: 'The name a reader sees',
        name_local: PARAMS.nameLocal,
        subtitle: null,
        description: PARAMS.description,
        type: 'natural',
        tags: ['natural'],
        lon: PARAMS.lon,
        lat: PARAMS.lat,
        country_codes: ['TZ'],
        country_names: ['Tanzania'],
        image_url: PARAMS.imageUrl,
        metadata: PARAMS.metadata,
      }],
    });

    const result = await upsertExperienceRecord(PARAMS, { dryRun: true });

    // A preview exists to say what the run it stands in for would do. Under a
    // gated source that run would hold the stored name, so labelling the row
    // with the proposed one would mislabel it in the one direction that matters.
    expect(result.nameSnapshot).toBe('The name a reader sees');
    // The proposal is still reported: under a gate it is exactly what the
    // curator is being asked about, so a preview that said "nothing would
    // change" would hide the question. In the bucket that says it was refused,
    // though — a preview claiming the run would apply it is the same wrong
    // screen one step earlier (#519).
    expect(result.changeSet.changedFields).toEqual([]);
    expect(result.changeSet.heldFields.map(f => f.field)).toEqual(['name']);
  });

  it('asks the hold rule of the memberships, rather than assuming an answer', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });

    await upsertExperienceRecord(PARAMS, { dryRun: true });

    // A mocked pool hands back whatever the fixture holds, whether the query
    // asked for it or not — so the test above would pass on a preview that
    // selected `FALSE AS was_held` and called nothing held, for ever. This is the
    // assertion that the preview actually asks, and asks the same rule the write
    // path is guarded by: the gate flag, and either a reader seeing the place —
    // some one membership admitted and passed — or the run's own membership
    // refusing it (#2391).
    const sql = String(mockedQuery.mock.calls[0][0]);
    expect(sql).toContain(HOLD_SELECT);
    expect(sql).not.toMatch(/experiences\.curation_state/);
    // And it finds the place the way the run does: through the source's own
    // membership and the id the source knows it by (ADR-0084), and else the
    // place the run's item identifies (ADR-0143 decision 3).
    expect(sql).toContain('WHERE own_m.source_id = $1 AND own_m.external_id = $2');
    expect(collapse(sql)).toContain("pi.scheme = 'wikidata' AND pi.value = ANY($3::text[]) AND pi.identifies");
  });

  it('previews a rename with the name the real run would store', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [{
        id: 501,
        curated_fields: [],
        missing_since: null,
        name: 'Serengeti National Park (old name)',
        name_local: PARAMS.nameLocal,
        subtitle: null,
        description: PARAMS.description,
        type: 'natural',
        tags: ['natural'],
        lon: PARAMS.lon,
        lat: PARAMS.lat,
        country_codes: ['TZ'],
        country_names: ['Tanzania'],
        image_url: PARAMS.imageUrl,
        metadata: PARAMS.metadata,
      }],
    });

    const result = await upsertExperienceRecord(PARAMS, { dryRun: true });

    // The live path reads the post-update name out of RETURNING; a preview that
    // reported the old one would stop standing in for the run it previews
    expect(result.nameSnapshot).toBe(PARAMS.name);
  });

  it('previews a curated name as the curator wrote it', async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [{
        id: 501,
        curated_fields: ['name'],
        missing_since: null,
        name: 'Curator wording',
        name_local: PARAMS.nameLocal,
        subtitle: null,
        description: PARAMS.description,
        type: 'natural',
        tags: ['natural'],
        lon: PARAMS.lon,
        lat: PARAMS.lat,
        country_codes: ['TZ'],
        country_names: ['Tanzania'],
        image_url: PARAMS.imageUrl,
        metadata: PARAMS.metadata,
      }],
    });

    const result = await upsertExperienceRecord(PARAMS, { dryRun: true });

    expect(result.nameSnapshot).toBe('Curator wording');
  });

  it('lets a preview see the return it is previewing', async () => {
    // A dry run answers from its own SELECT, so a column it reads but never
    // asks for comes back undefined — and here that column decides the one
    // case this behaviour exists for
    mockedQuery.mockResolvedValueOnce({
      rows: [{ id: 5, curated_fields: [], missing_since: null, source_membership: 'former', name: PARAMS.name }],
    });

    const result = await upsertExperienceRecord(PARAMS, { dryRun: true });

    expect(String(mockedQuery.mock.calls[0][0])).toContain('source_membership');
    expect(result.returnedFromMissing).toBe(true);
  });
});

describe('one transaction per object, the row locked first', () => {
  it('opens with BEGIN, locks the row in a statement of its own, reads it in the next, and ends with COMMIT', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    const sql = sentSql();
    expect(sql[0]).toBe('BEGIN');
    expect(sql.at(-1)).toBe('COMMIT');
    // The lock every curator write takes on the same row (`OBJECT_LOCK`), so
    // a publish and a run serialise instead of racing — and in a statement
    // that reads nothing else. A statement's snapshot is taken before it waits
    // for the lock, and only the locked row is re-read once it is granted, so
    // the memberships read in the locking statement would still be the ones
    // from before a publish that committed during the wait (`db/locks.ts`).
    const [locked, params] = lockedRead();
    expect(locked).toBe('SELECT id FROM experiences WHERE id = $1 FOR NO KEY UPDATE');
    expect(params).toEqual([501]);
    // The place is found through the source's membership (ADR-0084), before
    // the lock and again once it is held.
    const lookups = sql.filter(s => /SELECT m\.experience_id AS id, m\.external_id AS "from" FROM source_records m/.test(s));
    expect(lookups).toHaveLength(2);
    // By the run's own key, or by an item Wikidata has since redirected to it (#1895).
    expect(collapse(lookups[0])).toContain('WHERE m.source_id = $1 AND (m.external_id = $2 OR m.external_id IN (SELECT r.source FROM workbench.wikidata_redirects r WHERE r.target = $2))');
    expect(sql.indexOf(lookups[0])).toBeLessThan(sql.indexOf(locked));
    // The source's name for the object is locked before anything is looked
    // up, so two writers of the same new object cannot both find nothing.
    const named = sql.findIndex(s => /pg_advisory_xact_lock\(\$1::integer, hashtext\(\$2\)\)/.test(s));
    expect(named).toBeGreaterThan(0);
    expect(named).toBeLessThan(sql.indexOf(lookups[0]));
    // The read after it, on the same row, with no lock of its own.
    const [snapshot, snapshotParams] = snapshotRead();
    expect(snapshot).not.toContain('FOR NO KEY UPDATE');
    // The run's own membership joined, not required: a place the run joins by
    // its item has none yet (ADR-0143 decision 3).
    expect(collapse(snapshot)).toContain('LEFT JOIN source_records sm ON sm.experience_id = e.id AND sm.source_id = $1 AND sm.external_id = $3 WHERE e.id = $2');
    // Whether the source had stopped listing the place is its own membership's.
    expect(snapshot).toContain('sm.missing_since, sm.source_membership');
    expect(snapshotParams).toEqual([PARAMS.sourceId, 501, PARAMS.externalId]);
    expect(sql.indexOf(locked)).toBeLessThan(sql.indexOf(snapshot));
    expect(sql.indexOf(snapshot)).toBeLessThan(sql.findIndex(s => /INSERT INTO experiences/.test(s)));
    expect(client.release).toHaveBeenCalledWith(undefined);
  });

  it('reads nothing for a place the run has not created yet', async () => {
    given(null);

    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    // Nothing to lock is nothing to read: the insert writes every column, and
    // a snapshot statement here would be one spent on every arrival.
    expect(sentSql().some(s => /AS was_held/.test(s))).toBe(false);
  });

  it('decides the hold in the read after the lock, with the guards\' own rule', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    const [snapshot] = snapshotRead();
    // The same rule the preview asks. Read under the lock and after it, so the
    // answer is about the memberships as they stand when the statement then
    // writes.
    expect(snapshot).toContain(HOLD_SELECT);
  });

  it('rolls back and rethrows when a statement fails, and returns the client marked', async () => {
    const failure = new Error('deadlock detected');
    client.query.mockImplementation(async (sql: string) => {
      if (/INSERT INTO experiences/.test(sql)) throw failure;
      if (/FOR NO KEY UPDATE/.test(sql)) return { rows: [{ id: 501 }] };
      if (/AS was_held/.test(sql)) return { rows: [storedRow()] };
      return { rows: [] };
    });
    mockedRollback.mockResolvedValueOnce(failure);

    await expect(upsertExperienceRecord(PARAMS, { syncLogId: 42 })).rejects.toBe(failure);

    expect(mockedRollback).toHaveBeenCalledWith(client);
    expect(sentSql()).not.toContain('COMMIT');
    // What rollbackQuietly hands back is what release is told: a client whose
    // ROLLBACK also failed must be destroyed, not pooled.
    expect(client.release).toHaveBeenCalledWith(failure);
  });
});

describe('metadata is guarded per claimed key, not per column', () => {
  it('keeps a key the curator claimed and takes the rest from the source', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    const [text] = upsert();
    // No claim holds the whole column (ADR-0077 decision 3): the arm that keeps
    // the stored object is the gate's hold alone...
    expect(text).not.toMatch(/\('metadata' = ANY\((?:experiences\.)?curated_fields\)\)/);
    expect(assignmentsOf(text).get('metadata')).toMatch(/^CASE\s+WHEN \(SELECT held FROM hold\)\s+THEN/);
    // ...and a per-key claim re-applies just the keys bound as $30 —
    // `claimedMetadataKeys`, the list the diff reads too — over the source
    // object, which is the LEFT operand of `||` so the claim wins for its key.
    expect(text).toMatch(/ELSE COALESCE\(EXCLUDED\.metadata, '\{\}'::jsonb\) END\) \|\| COALESCE\(\(\s*SELECT jsonb_object_agg\(claimed\.k, experiences\.metadata -> claimed\.k\)\s*FROM unnest\(\$30::text\[\]\) AS claimed\(k\)/);
    expect(text).not.toMatch(/unnest\(experiences\.curated_fields\)/);
  });

  it('gives a claim on a metadata key one answer on both sides', async () => {
    // A curator's page for the site against a source that says otherwise (#727):
    // the statement is told to put the claimed key back, and the record says the
    // stored value won on purpose, because both read the same list.
    const claimed = { ...PARAMS.metadata, unescoUrl: 'https://whc.unesco.org/en/list/156/gallery' };
    given(
      storedRow({ curated_fields: ['metadata.unescoUrl'], metadata: claimed }),
      writtenRow({ curated_fields: ['metadata.unescoUrl'], metadata: claimed }),
    );
    const outcome = await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    expect(upsert()[1][29]).toEqual(['unescoUrl']);
    expect(outcome.changeSet.curatedConflicts.map(c => c.field)).toEqual(['metadata.unescoUrl']);
    expect(outcome.changeSet.changedFields).toEqual([]);
  });
});

describe('the keys a run computes about its own pass go past both guards', () => {
  /**
   * The behaviour these regexes stand in for was measured against the live
   * database, each inside BEGIN...ROLLBACK on the real Louvre row (#571):
   *
   * - held row (`auto` under a gated source): `totalArtworkSitelinks` went
   *   2363 → 2365 while `website` and `wikipediaUrl` kept their stored values,
   *   so the counter crossed the gate and the content did not;
   * - a UNESCO row, whose source sends neither key: metadata gained no key at
   *   all, null-valued or otherwise;
   * - a pending row claiming `metadata.website` **and**
   *   `metadata.totalArtworkSitelinks`: the website stayed the curator's, the
   *   sum was written to 2365 anyway.
   *
   * A mocked pool proves none of that. What it can hold is the shape those runs
   * went through.
   */
  it('binds the key list rather than spelling it into the statement', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    const [sql, params] = upsert();
    // One constant, in changeSet.ts, read by the diff and by this statement. A
    // list built into the SQL text here could drift from the one the diff
    // ignores, and the pair that disagreed would either ask about a value it had
    // just written or freeze a value nothing reports.
    expect(params[15]).toEqual([...SYNC_OWNED_METADATA_KEYS]);
    // $16, which is what the refusing metadata arm reads it as; then the hold, the
    // membership's work, the site's extent and the place the lock found, which
    // are this statement's own, and the run's view of the place with its
    // picture's credit (#1246), and the items another id resolves to (#1248).
    // Then the claims' metadata keys, the kind's words (`typeVocabulary`, #1807),
    // the columns a held row takes (`passingColumns`, #1834), casts, unsaid (ADR-0145),
    // whether the source reads extents, unsaid (ADR-0146), and the article the
    // run reports, its view's (#1975), and the label it sent, before a twin's
    // suffix (#1967), the kind's own facts for its membership (ADR-0153), and
    // whether a new membership waits for a curator whatever the gate (#2648),
    // the code and figures of the door that alone admitted it, none here (#2650), and whether the
    // place arrives gone at a dated end, which it does not (#2682).
    expect(params).toHaveLength(41);
    expect(params.slice(31)).toEqual([[], null, false, null, PARAMS.name, FACTS, false, null, null, false]);
    expect(sql).not.toContain("'sitelinksCount'");
  });

  it('merges the run-owned slice over the arm that refuses everything else', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    const arm = assignmentsOf(upsert()[0]).get('metadata');
    // The arm a hold takes. Without the merge it
    // is `THEN experiences.metadata` and the counter never moves again — which
    // is the state the Louvre was found in, its stored sum four runs stale while
    // the queue asked about the difference every time.
    expect(arm).toMatch(/THEN COALESCE\(experiences\.metadata, '\{\}'::jsonb\) \|\|\s*COALESCE\(\(\s*SELECT jsonb_object_agg\(owned\.k/);
    // Read off EXCLUDED, not off the stored row: the point is the value this run
    // computed. And guarded by presence, or a source that sends neither key —
    // every UNESCO row — would have `"sitelinksCount": null` merged
    // in, since jsonb_object_agg refuses a null key and accepts a null value.
    expect(arm).toContain('EXCLUDED.metadata -> owned.k');
    expect(arm).toContain('WHERE EXCLUDED.metadata ? owned.k');
  });
});

describe('the membership the run writes beside the place', () => {
  it('is written in the same statement, for the kind the source fills', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    const cte = membershipCteOf(upsert()[0]);
    // The kind is read off the source, never passed in: a parameter would be a
    // second source of truth that could disagree with the column.
    expect(cte).toContain('INSERT INTO source_records');
    expect(cte).toContain('(SELECT kind_id FROM experience_sources WHERE id = $1)');
    // Found again by the id its source knows the place by (ADR-0084), which
    // the membership carries from the statement that creates it.
    expect(cte).toContain('ON CONFLICT (source_id, external_id) WHERE kind_id IS NOT NULL DO UPDATE SET');
    expect(cte).toMatch(/source_id, external_id, type, tier,/);
    expect(cte).toContain('FROM ins');
  });

  it('writes the tier that admitted the place, and none for a kind with no tiers', async () => {
    await upsertExperienceRecord({ ...PARAMS, tier: 'surroundings' }, { syncLogId: 42 });
    expect(upsert()[1][17]).toBe('surroundings');
    expect(membershipCteOf(upsert()[0])).toContain('$18::varchar');
    // The run's own verdict, taken every run — never a question for a curator.
    expect(membershipSetListOf(upsert()[0])).toMatch(/tier = EXCLUDED\.tier/);

    client.query.mockClear();
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });
    expect(upsert()[1][17]).toBeNull();
  });

  it('reads the gate from the source rather than being told', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    // A parameter would be a second source of truth that can disagree with the
    // column between the check and the write.
    expect(upsert()[0]).toMatch(/gate AS \(\s*SELECT requires_curation FROM experience_sources WHERE id = \$1/);
  });

  it('arrives pending with no published_at when the source is gated', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    const cte = membershipCteOf(upsert()[0]);
    // The two move together: a pending membership has no publication moment,
    // and an auto one's publication moment is now. Anchored on the gate, so
    // neither can be written without the other having been decided.
    // A delisted site taken in from Wikidata waits whatever the gate ($38, #2648); an arrival gone at
    // a dated end passes it ($41, #2682).
    const waits = '($38::boolean OR ((SELECT requires_curation FROM gate) AND NOT $41::boolean))';
    expect(cte).toContain(`CASE WHEN ${waits} THEN 'pending' ELSE 'auto' END`);
    expect(cte).toContain(`CASE WHEN ${waits} THEN NULL ELSE NOW() END`);
    // The run logs the act only for a membership the statement inserted under a gate (`goneArrival.test.ts`).
    expect(upsert()[0]).toContain('(xmax = 0 AND $41::boolean AND (SELECT requires_curation FROM gate) AND NOT $38::boolean) AS entered_gone');
    // And on the membership alone: the place no longer carries a state.
    const placeInsert = upsert()[0].slice(0, upsert()[0].indexOf('ON CONFLICT (id)'));
    expect(placeInsert).not.toContain('curation_state');
    expect(placeInsert).not.toContain('published_at');
  });

  it('never moves the state, the badge, the verdict or published_at on conflict', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    // Publishing is a curator's act, the badge is the admission step's, the
    // verdict is the rule's: a run refreshing a place it already knows changes
    // none of them. Re-stamping `published_at` would move every touched row's
    // "New" chip. On the text, because an assignment can be written mid-line;
    // as substrings rather than a built regex, which the linter reads as a
    // hazard, and a guard about the schema has no business being the exception.
    // A qualified column is a read, as the code's arm reads whether a refusal
    // is a curator's (`source_records.admission = 'refused'`), and is left out.
    const setList = membershipSetListOf(upsert()[0]).replaceAll(/\b[a-z_]+\.[a-z_]+\b/g, '');
    for (const column of ['curation_state', 'published_at', 'admission', 'is_iconic', 'kind_id', 'source_id']) {
      expect(setList, `${column} is assigned on conflict`).not.toContain(`${column} =`);
      expect(setList, `${column} is assigned on conflict`).not.toContain(`${column}=`);
    }
  });
});

describe('a gated run holds a visible place\'s content, not an unread one\'s', () => {
  // Declared once, and reused verbatim as the `HELD` constant in
  // experienceUpsert.ts, so the test and the SQL cannot drift apart in wording
  // while both look right: the answer the locked read gave, bound as $17 and
  // read off its own CTE.
  const HOLD = '(SELECT held FROM hold)';

  it('guards every content column with the hold condition as well as the claim', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    const assigned = assignmentsOf(upsert()[0]);
    // Named individually rather than counted: a count goes stale the moment a
    // twelfth content column is added, and the failure would read as a passing
    // test with one column unguarded. Each column's own expression is examined,
    // so a lost hold on one column cannot pass by matching the text of
    // another's arm.
    // `tags` is not in this list, and its absence is the point of the test
    // below this one: derived labels nobody reads are written past the gate.
    // The countries are, and pass by their mark (#1579, #1834).
    for (const column of [
      'name', 'name_local', 'subtitle', 'description', 'country_codes', 'country_names',
      'location', 'image_url', 'metadata',
      // `boundary` and `area_km2` are deliberately **not** here — the extent
      // follows the source through the gate, and the test below says why. Every
      // other content column a run writes belongs on this list the moment it
      // gains a writer, since this list going stale is how a column ends up
      // unguarded while the test still passes.
    ]) {
      const arm = assigned.get(column);
      expect(arm, `${column} is not assigned`).toBeDefined();
      expect(arm, `${column} has no CASE arm`).toMatch(/^CASE/);
      expect(arm, `${column} is not held`).toContain(HOLD);
      // Unless its rewrite passes the gate, by the columns the run binds (#1834).
      if (!['location', 'image_url', 'metadata'].includes(column)) expect(arm).toContain(`NOT ('${column}' = ANY($32::text[]))`);
    }
    // The type within the kind is the membership's (ADR-0084), held and
    // claimed there, and the place carries none.
    expect(assigned.has('type')).toBe(false);
    const typeArm = assignmentsIn(membershipSetListOf(upsert()[0])).get('type');
    expect(typeArm).toMatch(/^CASE WHEN \('type' = ANY\(source_records\.curated_fields\)\) THEN source_records\.type/);
    expect(typeArm).toContain(HOLD);
    expect(typeArm).toContain('THEN source_records.type ELSE EXCLUDED.type END');
  });

  it('writes tags past the gate, and keeps them behind a claim', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    // Tags are derived from facts the row stores by name and returned by no
    // reader-facing read, so the gate has nothing to protect: held, they filed
    // 3785 rows that restated the row beside them (#570). The claim stays, because a
    // curator can set these through the edit endpoint and a person's write is not
    // a measurement. Both halves examined, since an arm that dropped the claim
    // with the hold would also pass a test that only checked the hold was gone.
    expect(assignmentsOf(upsert()[0]).get('tags')).toMatch(/^CASE WHEN \('tags' = ANY\(experiences\.curated_fields\)\) THEN experiences\.tags ELSE EXCLUDED\.tags END,?$/);
  });

  it('tells the statement the answer the locked read gave, once', async () => {
    given(storedRow({ was_held: true }));

    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    const [sql, params] = upsert();
    // One value, bound once, read by every guard and by the membership's
    // pointer arm: the report and the write cannot disagree about whether the
    // write happened, because both were told the same thing (#519).
    expect(sql).toMatch(/hold AS \(\s*SELECT \$17::boolean AS held\s*\)/);
    expect(params[16]).toBe(true);
    // And nothing in the statement asks the row's state on its own: the place
    // carries none, and a subselect over the memberships here would read the
    // statement's snapshot rather than the locked row.
    expect(sql).not.toMatch(/experiences\.curation_state/);
    expect(sql).not.toMatch(/EXCLUDED\.curation_state/);
  });

  it('holds nothing for a place it has just created', async () => {
    given(null, writtenRow({ inserted: true }));

    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    expect(upsert()[1][16]).toBe(false);
  });

  it('files a gated run\'s refused write as held, not as applied', async () => {
    given(
      storedRow({ was_held: true, description: 'The summary a reader sees.' }),
      writtenRow({ description: 'The summary a reader sees.' }),
    );

    const result = await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    // The CASE arms kept the stored value, so reporting the field as changed
    // would tell the curator's screen that the proposal is what is now live.
    expect(result.changeSet.changedFields).toEqual([]);
    expect(result.changeSet.heldFields.map(f => f.field)).toEqual(['description']);
    expect(result.changeSet.changeType).toBe('unchanged');
  });

  it('reports what the read answered, not a rule of its own', async () => {
    // An unread place under a gated source: the statement refreshes it in place
    // (nobody can see it), and the read says so with `was_held = false`. The
    // diff must follow that answer — a held field here would put a card in the
    // queue about a change already applied to the very row it is about.
    given(storedRow({ was_held: false, description: 'Whatever landed first.' }));

    const result = await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    expect(result.changeSet.heldFields).toEqual([]);
    expect(result.changeSet.changedFields.map(f => f.field)).toEqual(['description']);
  });

  it('points a held membership at the run whose proposal the gate kept out', async () => {
    given(
      storedRow({ was_held: true, description: 'The summary a reader sees.' }),
      writtenRow({ description: 'The summary a reader sees.' }),
    );

    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    // The pointer follows every refused proposal, and a gate-held field is the
    // one this card exists for. Keyed on written fields alone it would now clear
    // — "nothing is held" about the row whose content this run just held — and
    // the queue's `held` card would be unreachable for ever (#518, #519).
    const [pointer, params] = callMatching(/SET pending_change_sync_log_id = \$2/);
    expect(pointer).toContain('UPDATE source_records');
    expect(pointer).toMatch(/curation_state <> 'pending'/);
    expect(params).toEqual([501, 42]);
    // On the same connection, inside the transaction — not on the pool.
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it('lets the upsert clear the membership\'s pointer but never set it', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    // Whether a proposal exists is a question about whether anything differs,
    // and this statement's guards fire either way. So a held membership keeps
    // the pointer it has, one that is no longer held loses it, and nothing here
    // writes a run id.
    const setList = membershipSetListOf(upsert()[0]);
    expect(setList).toContain(`pending_change_sync_log_id = CASE WHEN ${HOLD}`);
    expect(setList).toContain('THEN source_records.pending_change_sync_log_id');
    expect(setList).toContain('ELSE NULL');
    expect(setList).not.toContain('$15');
    // And the place's own set list no longer names the pointer at all.
    expect(setListOf(upsert()[0])).not.toContain('pending_change_sync_log_id');
  });

  it('points a held membership at the run that proposed something, and no other run', async () => {
    given(storedRow({ name: 'An older name' }));

    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    // The mirror image of the decay: a changed row either loses its pass
    // (trusted source) or records where the held proposal came from (gated).
    const [pointer, params] = callMatching(/SET pending_change_sync_log_id = \$2/);
    expect(pointer).toMatch(/curation_state <> 'pending'/);
    // The gate is read through the membership's source, and the membership is
    // the run's own source's, read off its log: the statement is shared with
    // the content writers (heldProposalPointer.ts), which have an experience id
    // and no source id.
    expect(pointer).toMatch(/m\.source_id = run\.source_id/);
    expect(pointer).toMatch(/c\.id = m\.source_id AND c\.requires_curation/);
    expect(params).toEqual([501, 42]);
  });

  it('records no held proposal for a pass that proposed nothing', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    // A gated run that reaches 1200 unchanged rows must not tell a curator that
    // 1200 decisions are waiting — and must not spend a statement per row
    // saying so either, which is why a membership with no pointer is left alone.
    // `SET pending_…` matches only the follow-up statements: inside the upsert
    // the column is assigned within its `DO UPDATE SET` list, not after a `SET`.
    expect(sentSql().some(sql => /SET pending_change_sync_log_id/.test(sql))).toBe(false);
  });

  it('clears a held pointer when the source has come back to what is stored', async () => {
    // Held, because that is the only stored row the membership CTE returns a
    // pointer for: where the read said not held, the CTE itself clears the
    // pointer before RETURNING, and this follow-up is for the visible place
    // whose identical content proposes nothing.
    given(storedRow({ was_held: true }), writtenRow({ pending_change_sync_log_id: 41 }));

    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    // Run 41 proposed a change; the source then reverted it. Nothing is held any
    // more, so the pointer must not go on naming a proposal that no longer
    // exists — the column means "NULL when nothing is held". On this source's
    // membership, under the gate, and never an unread one.
    const [cleared, params] = callMatching(/SET pending_change_sync_log_id = NULL/);
    expect(cleared).toContain('UPDATE source_records');
    expect(cleared).toMatch(/m\.source_id = \$2/);
    expect(cleared).toMatch(/curation_state <> 'pending'/);
    expect(cleared).toMatch(/EXISTS \(/);
    expect(params).toEqual([501, PARAMS.sourceId]);
  });

  it('points a held membership at the run whose proposal a claim refused', async () => {
    given(
      storedRow({ curated_fields: ['description'], description: 'Curator wording.' }),
      writtenRow({ curated_fields: ['description'], description: 'Curator wording.', pending_change_sync_log_id: 41 }),
    );

    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    // The source proposed a value and a claim refused it, so `changedFields` is
    // empty and `curatedConflicts` carries the proposal. A pointer keyed on
    // written fields alone would clear here — telling the curator that nothing
    // waits on them about the very row whose proposal is still standing.
    const [pointer, params] = callMatching(/SET pending_change_sync_log_id = \$2/);
    expect(pointer).not.toMatch(/= NULL/);
    expect(params).toEqual([501, 42]);
  });

  it('leaves the pointer alone when the run cannot name itself', async () => {
    given(storedRow({ name: 'An older name' }), writtenRow({ pending_change_sync_log_id: 41 }));

    await upsertExperienceRecord(PARAMS);

    // The id is what a curator's screen resolves to see the proposal, so a run
    // with none has nothing to offer the column. Writing NULL would not say
    // "unknown run", it would say "nothing is held" about a row this run held.
    expect(sentSql().some(sql => /SET pending_change_sync_log_id/.test(sql))).toBe(false);
  });

  it('leaves the provenance columns outside every guard, on the membership', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    // A gated run still records that the source listed the object,
    // or missing detection starts flagging everything the gate holds and one
    // gated source manufactures a source-wide false alarm.
    // Every one named individually: naming three of them and calling it "the
    // provenance columns" would pass while a guard sat on another.
    // Whether the source lists the place is its membership's (ADR-0084).
    const onMembership = assignmentsIn(membershipSetListOf(upsert()[0]));
    for (const column of ['last_seen_sync_log_id', 'last_seen_at', 'missing_since']) {
      const assignment = onMembership.get(column);
      expect(assignment, `${column} is not assigned at all`).toBeDefined();
      expect(assignment, `${column} is guarded`).not.toMatch(/^CASE/);
    }
    // What those assignments have to say, not merely that they are unguarded.
    expect(onMembership.get('last_seen_at')).toBe('NOW(),');
    expect(onMembership.get('missing_since')).toBe('NULL,');
    // Whether it is listed is its listings', from which the schema derives
    // the column (ADR-0217 decision 4, #2649).
    expect(onMembership.has('source_membership')).toBe(false);

    // The place's own copy is derived from its memberships by a trigger, so
    // the run writes none of it there.
    const onPlace = assignmentsOf(upsert()[0]);
    expect(onPlace.get('updated_at')).toBe('NOW()');
    for (const column of ['last_seen_sync_log_id', 'last_seen_at', 'missing_since', 'source_membership']) {
      expect(onPlace.has(column), `${column} is written on the place`).toBe(false);
    }
  });
});

describe('a trusted source decays a curator pass', () => {
  it('decays only when the change set says something changed', async () => {
    // The diff computeChangeSet runs is the locked read (the stored "before")
    // vs PARAMS (what the source proposes now), exactly like every other test
    // in this file.
    given(storedRow({ name: 'An older name' }));

    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    const [decay] = callMatching(/curation_state = 'auto'/);
    // The pass is the membership's since #822, and the one this source brought.
    expect(decay).toContain('UPDATE source_records');
    expect(decay).toMatch(/m\.experience_id = \$1 AND m\.source_id = \$2[\s\S]*m\.curation_state = 'verified'/);
  });

  it('leaves a pass alone when the source is gated, since nothing was written', async () => {
    given(storedRow({ was_held: true, name: 'An older name' }));

    const result = await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    // Under a gated source the hold refused the change, so what a reader sees is
    // still exactly what the curator passed. The decay is keyed to fields
    // actually written, and a held field is not one — so no statement is sent at
    // all, rather than one the SQL then declines to apply.
    expect(result.changeSet.heldFields.map(f => f.field)).toEqual(['name']);
    expect(sentSql().some(sql => /curation_state = 'auto'/.test(sql))).toBe(false);
  });

  it('keeps the gate guard inside the decay statement as well', async () => {
    given(storedRow({ name: 'An older name' }));

    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    // The belt to the braces above: the condition rides in the statement rather
    // than being decided only here, for the same reason the hold does — a
    // parameter is a second source of truth that can disagree with the column,
    // and this is the statement that retires a curator's pass.
    const [decay, params] = callMatching(/SET curation_state = 'auto'/);
    expect(decay).toMatch(
      /NOT EXISTS \(\s*SELECT 1 FROM experience_sources\s*WHERE id = \$2 AND requires_curation\s*\)/,
    );
    expect(params).toEqual([501, PARAMS.sourceId]);
  });

  it('sends no decay statement for a provenance-only pass', async () => {
    // storedRow() with no overrides is byte-identical to PARAMS, so the
    // change set is empty — the guards fired but nothing differs.
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    expect(sentSql().some(sql => /curation_state = 'auto'/.test(sql))).toBe(false);
  });

  it('sends no decay statement when the only divergence is one the curator claimed', async () => {
    // A claimed field the source disagrees with is a conflict, not a change:
    // the stored value did not move, so the pass still covers what is live.
    // `changedFields` and `curatedConflicts` are separate lists, which is what
    // makes this hold — pinned here so a future merge of the two cannot pass.
    given(
      storedRow({ curated_fields: ['description'], description: 'Curator wording.' }),
      writtenRow({ curated_fields: ['description'], description: 'Curator wording.' }),
    );

    const result = await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    expect(result.changeSet.curatedConflicts.map(f => f.field)).toEqual(['description']);
    expect(sentSql().some(sql => /curation_state = 'auto'/.test(sql))).toBe(false);
  });
});

/**
 * A run writes `image_url` through no request schema at all, which is how 1260
 * rows came to carry a picture the World Heritage Centre's terms do not let this
 * product show — stored because the source called the field an image and nothing
 * asked (ADR-0043, #557). The rule lives with the writer rather than in each
 * collector, because every source writes pictures.
 */
describe('a picture a run may not store', () => {
  const UNSHOWABLE = 'https://whc.unesco.org/document/141884';

  it('is not written, whatever the source called the field', async () => {
    given(storedRow({ image_url: null }), writtenRow({ image_url: null }));

    await upsertExperienceRecord({ ...PARAMS, imageUrl: UNSHOWABLE }, { syncLogId: 42 });

    // `$13`, the picture: named by position rather than by "no parameter holds
    // it", since a null anywhere in the list would satisfy that.
    const [, parameters] = upsert();
    expect(parameters).not.toContain(UNSHOWABLE);
    expect(parameters[12]).toBeNull();
  });

  it('leaves the credit to creditToWrite, which is where the claim is visible', async () => {
    // A credit arriving beside a refused picture is, for a claimed picture, the
    // curator's own photographer resent on purpose; stripped here, the change
    // set would report its removal on every run. creditToWrite already sends
    // none for an unclaimed refused picture, and the statement re-applies a
    // claimed picture's stored credit whatever the params say.
    given(storedRow({ image_url: null }), writtenRow({ image_url: null }));

    await upsertExperienceRecord({
      ...PARAMS,
      imageUrl: UNSHOWABLE,
      metadata: { ...PARAMS.metadata, imageCredit: { author: 'Thomas Wolf' } },
    }, { syncLogId: 42 });

    // $14, the place's metadata.
    expect(JSON.parse(String(upsert()[1][13]))).toHaveProperty('imageCredit');
  });

  it('is refused in a dry run too, so a preview says what the run would do', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [storedRow({ image_url: null })] });

    const result = await upsertExperienceRecord(
      { ...PARAMS, imageUrl: UNSHOWABLE }, { dryRun: true },
    );

    expect(result.changeSet.changedFields.map(f => f.field)).not.toContain('imageUrl');
  });

  it('is refused as a path on our own origin too, which only a person may write', async () => {
    // A curator's edit may name `/images/…` for a file we host; a run's picture
    // is a Commons file by construction, so a run offering such a path is held
    // to the narrower rule and refused.
    given(storedRow({ image_url: null }), writtenRow({ image_url: null }));

    await upsertExperienceRecord({ ...PARAMS, imageUrl: '/images/experiences/unesco/156.jpg' }, { syncLogId: 42 });

    expect(upsert()[1][12]).toBeNull();
  });

  it('leaves a picture the product may show alone', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    expect(upsert()[1]).toContain(PARAMS.imageUrl);
  });
});

describe('a credit beside no picture', () => {
  it('is taken off by the statement when the incoming picture is null', async () => {
    // creditToWrite sends no credit for a picture the run may not write, and
    // the writer nulls the url; this arm is the column holding that line for a
    // collector that did not go through creditToWrite — no photographer is
    // named beside a frame the run just emptied. The claimed-picture arm puts
    // the curator's own credit back, since that picture stays.
    given(storedRow({ image_url: null }), writtenRow({ image_url: null }));

    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    const metadata = /metadata = CASE[\s\S]*?END,/.exec(upsert()[0])?.[0] ?? '';
    expect(metadata).toMatch(/EXCLUDED\.image_url IS NULL[\s\S]*?- 'imageCredit'/);
  });
});

describe('the credit under a picture a curator owns', () => {
  it('is re-applied by the statement, whatever the run sent about it', async () => {
    // creditToWrite resends the stored credit for a claimed picture, from a
    // claim set read before the collection — so a curator claiming the picture
    // while the run collects is a claim that snapshot cannot see, and the run
    // would reach the column with the source's credit for a photograph the row
    // keeps. The statement holds the line itself: a claimed picture keeps its
    // stored credit, whatever the params say.
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    const metadata = /metadata = CASE[\s\S]*?END,/.exec(upsert()[0])?.[0] ?? '';
    expect(metadata).toMatch(/\('image_url' = ANY\(experiences\.curated_fields\)\)[\s\S]*metadata \? 'imageCredit'[\s\S]*jsonb_build_object\('imageCredit'/);
  });
});

describe('the extent a run writes', () => {
  /** The upsert statement with its whitespace collapsed, for a one-line assertion. */
  function flatUpsertSql(): string {
    return upsert()[0].replace(/\s+/g, ' ');
  }

  it('builds a valid multipolygon in 4326, and the area from the same geometry', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    const sql = flatUpsertSql();
    // ST_MakeValid can answer with a collection, which will not go into a
    // MultiPolygon column; the extract is what keeps a repaired polygon
    // insertable. Probed on the dev database on 2026-09-14: a polygon with a
    // dangling spike came back ST_GeometryCollection from ST_MakeValid alone
    // and ST_MultiPolygon through the extract.
    expect(sql).toContain('ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_GeomFromText($19, 4326)), 3))');
    // The area follows the geometry, in the same statement and off the same
    // expression: two writers of one fact is how a region's area and its
    // outline came apart (#763).
    expect(sql).toContain('ST_Area(');
    expect(sql).toContain('/ 1000000');
    // An empty result is no extent, not an extent of nothing.
    expect(sql).toContain('ST_IsEmpty');
  });

  it('lets the extent through the gate, and keeps it on a claim, on a source that reads none, and on another source\'s (ADR-0146)', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });

    // Read as assignments, as the rest of this file reads them: what the
    // statement does to the column, however the expression is written, rather
    // than a line of text that happens to appear somewhere in it.
    //
    // **No `(SELECT held FROM hold)` in either arm**, and that is the point. An
    // outline is what somebody surveyed, not a claim about the place: held by
    // the gate, a published site would keep the polygon of the first run that
    // ever saw it for ever, while `metadata.osm` — which the run owns and
    // re-derives every pass — went on naming the object the shape came from.
    // What says the polygon moved is the change set (the `boundary` hash, the
    // test below), filed as written because it was.
    const assigned = assignmentsOf(upsert()[0]);
    const keeps = "CASE WHEN (('boundary' = ANY(experiences.curated_fields)) OR NOT $34::boolean "
      + 'OR (experiences.boundary IS NOT NULL AND experiences.boundary_source_id IS NOT NULL '
      + 'AND experiences.boundary_source_id <> $1::integer AND EXISTS (SELECT 1 FROM source_records owner_m '
      + 'WHERE owner_m.experience_id = experiences.id AND owner_m.source_id = experiences.boundary_source_id))) ';
    const arm = (column: string) => assigned.get(column)?.replace(/\s+/g, ' ');
    expect(arm('boundary')).toBe(`${keeps}THEN experiences.boundary ELSE EXCLUDED.boundary END,`);
    // The area is covered by the same arm, not by one of its own: they are one
    // fact measured twice, and a row keeping a curator's shape beside a run's
    // area of it would be the #763 split all over again.
    expect(arm('area_km2')).toBe(`${keeps}THEN experiences.area_km2 ELSE EXCLUDED.area_km2 END,`);
    // And the owner goes with the outline: kept where it is kept, let go where
    // the drawer clears it, the run's source where it draws.
    expect(arm('boundary_source_id')).toBe(`${keeps}THEN experiences.boundary_source_id WHEN EXCLUDED.boundary IS NULL THEN NULL ELSE $1::integer END,`);
  });

  it('binds NULL where the run sends no extent, which an omitted field is', async () => {
    // Unlike `location`, which every caller must pass. Whether the NULL clears
    // the outline is the owner arm's (ADR-0146): only for a source that reads
    // extents, and only an outline it drew.
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });
    expect(upsert()[1][18]).toBeNull();
    expect(flatUpsertSql()).toContain('ST_GeomFromText($19, 4326)');
  });

  it('sends the WKT the collector read, untouched, for a site that has one', async () => {
    const wkt = 'POLYGON((26.23 39.95,26.24 39.95,26.24 39.96,26.23 39.96,26.23 39.95))';

    await upsertExperienceRecord({ ...PARAMS, boundaryWkt: wkt }, { syncLogId: 42 });

    // Text, not a parsed shape: PostGIS is where geometry is decided, and a
    // second parser in TypeScript would be a second opinion about it (#674).
    expect(upsert()[1][18]).toBe(wkt);
  });

  it('measures the outline it was sent with the writer\'s own expression, and files a re-traced one as written even on a held row', async () => {
    const wkt = 'POLYGON((26.23 39.95,26.24 39.95,26.24 39.96,26.23 39.96,26.23 39.95))';
    // The outline its own source drew, which a run of that source re-traces.
    const stored = storedRow({ boundary_hash: 'a-first-tracing', area_km2: '0.0568', boundary_source_id: PARAMS.sourceId, was_held: true });
    client.query.mockImplementation(async (sql: string) => {
      if (/INSERT INTO experiences/.test(sql)) return { rows: [writtenRow()] };
      if (/SELECT m\.experience_id AS id, m\.external_id AS "from" FROM source_records m/.test(sql)) {
        return { rows: [{ id: stored.id, from: PARAMS.externalId }] };
      }
      if (/FOR NO KEY UPDATE/.test(sql)) return { rows: [{ id: stored.id }] };
      if (/AS was_held/.test(sql)) return { rows: [stored] };
      if (/md5\(ST_AsBinary\(geom\)\)/.test(sql)) {
        return { rows: [{ hash: 'a-second-tracing', area_km2: '0.061' }] };
      }
      return { rows: [] };
    });

    const result = await upsertExperienceRecord({ ...PARAMS, boundaryWkt: wkt, readsExtents: true }, { syncLogId: 42 });

    // Like with like: the incoming WKT goes through the statement's own
    // repair-and-extract expression before it is hashed, so a polygon PostGIS
    // merely rewrote is not a change.
    const measured = client.query.mock.calls.find(c => /md5\(ST_AsBinary\(geom\)\)/.test(String(c[0])));
    expect(String(measured?.[0]).replace(/\s+/g, ' '))
      .toContain('ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_GeomFromText($1, 4326)), 3))');
    expect(measured?.[1]).toEqual([wkt]);
    // Written past the gate, so reported as written — not as held, which
    // would offer a curator a value the row already shows.
    expect(result.changeSet.changedFields).toEqual([expect.objectContaining({
      field: 'boundary', old: { areaKm2: 0.0568 }, new: { areaKm2: 0.061 }, held: false,
    })]);
    expect(result.changeSet.heldFields).toEqual([]);
  });

  it('measures nothing where the run sends no extent', async () => {
    await upsertExperienceRecord(PARAMS, { syncLogId: 42 });
    expect(sentSql().some(sql => /md5\(ST_AsBinary\(geom\)\)/.test(sql))).toBe(false);
  });
});

/**
 * A source's view of a place carries its picture's credit (#1246), and only
 * that picture's: where a curator owns the place's picture the run carries the
 * curator's photograph's credit (`creditToWrite`), which is not the source's.
 */
describe("the credit recorded with a source's picture", () => {
  const CREDIT = { author: 'Daniel Dimitrov', license: 'CC BY-SA 4.0' };
  const withCredit = { ...PARAMS, metadata: { ...PARAMS.metadata, imageCredit: CREDIT } };

  it("records the run's credit beside the picture it reports", async () => {
    given(storedRow());
    await upsertExperienceRecord(withCredit, { syncLogId: 42 });

    expect(upsert()[1][25]).toBe(JSON.stringify(CREDIT));
  });

  it("records none where a curator claims the place's picture", async () => {
    given(storedRow({ curated_fields: ['image_url'] }));
    await upsertExperienceRecord(withCredit, { syncLogId: 42 });

    expect(upsert()[1][25]).toBeNull();
  });
});
