import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockPoolQuery, mockClientQuery, mockPoolConnect } = vi.hoisted(() => {
  const clientQuery = vi.fn();
  return {
    mockPoolQuery: vi.fn(),
    mockClientQuery: clientQuery,
    mockPoolConnect: vi.fn(async () => ({ query: clientQuery, release: vi.fn() })),
  };
});

vi.mock('../../db/index.js', () => ({
  pool: { query: mockPoolQuery, connect: mockPoolConnect },
  // Mirrors the real one, returning the rollback's own failure — which is
  // what `client.release()` needs to destroy a client carrying an open
  // transaction. A stub that swallowed it would make that untestable.
  rollbackQuietly: async (c: { query: (s: string) => unknown }) => {
    try { await c.query('ROLLBACK'); return undefined; } catch (e) { return e as Error; }
  },
}));

import { OBJECT_LOCK } from '../../db/locks.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { experienceCurationRoutes } from '../../routes/experienceRoutes.js';

/** The declared routes these specs answer through (ADR-0071). */
const patchEdit = routeAt(experienceCurationRoutes, '/:id/edit', 'patch');

const EXPERIENCE_ID = 281;
const SOURCE_ID = 1;
// The experience of #450 sits in two regions. IN_SCOPE is the one the curator
// covers; the bug was that an unordered `LIMIT 1` could hand back the other.
const IN_SCOPE_REGION = 20;
const REGION_CURATOR = { id: 7, role: 'curator' };
const ADMIN = { id: 1, role: 'admin' };

function makeRes() {
  return { json: vi.fn(), status: vi.fn().mockReturnThis() };
}

/**
 * Queues what `pool.query` answers, in the order `editExperience` asks: the
 * experience row, then the scope resolution (skipped for admins). `scope`
 * stands in for what Postgres would answer for the scope predicate; the
 * assertions below separately check that the SQL sent actually encodes it.
 */
function queueQueries(opts: {
  experienceRows?: unknown[];
  scope?: { unrestricted: boolean; scoped_region_id: number | null };
  lockedCurated?: string[];
  lockedName?: string;
  /** Further columns of the locked row, for an edit whose audit row names their old value. */
  lockedRow?: Record<string, unknown>;
}) {
  mockPoolQuery.mockReset();
  mockClientQuery.mockReset();
  mockPoolConnect.mockClear();
  // The claim the transaction re-reads under its lock, which is what the
  // union is built from — not the unlocked read that answers 404 and scope.
  mockClientQuery.mockImplementation(async (sql: string) => {
    if (typeof sql === 'string' && sql.includes(OBJECT_LOCK)) {
      return { rows: [{ curated_fields: opts.lockedCurated ?? [], name: opts.lockedName ?? 'Old name', ...opts.lockedRow }] };
    }
    return { rows: [] };
  });
  // The membership the place is shown under, whose type an edit writes and
  // whose source's scope a type edit asks (#1893).
  mockPoolQuery.mockImplementation(async (sql: string) =>
    (typeof sql === 'string' && sql.includes('shown_kind') ? { rows: [{ source_id: SOURCE_ID }] } : { rows: [] }));
  mockPoolQuery.mockResolvedValueOnce({
    rows: opts.experienceRows ?? [{ id: EXPERIENCE_ID, source_id: SOURCE_ID, name: 'Old name', curated_fields: [] }],
  });
  if (opts.scope) mockPoolQuery.mockResolvedValueOnce({ rows: [opts.scope] });
}

function callEditExperience(user: { id: number; role: string }) {
  const res = makeRes();
  return {
    res,
    done: answerRoute(patchEdit, 
      { params: { id: String(EXPERIENCE_ID) }, body: { name: 'New name' }, user } as never,
      res as never,
    ),
  };
}

/** The `region_id` parameter of the `edited` row written inside the transaction. */
function loggedRegionId(): unknown {
  const insert = mockClientQuery.mock.calls.find(
    ([sql]) => typeof sql === 'string' && sql.includes('experience_curation_log'),
  ) as [string, unknown[]] | undefined;
  expect(insert, 'expected an experience_curation_log insert').toBeDefined();
  return insert![1][3];
}

describe('editExperience scope', () => {
  beforeEach(() => {
    mockPoolQuery.mockReset();
    mockClientQuery.mockReset();
    mockPoolConnect.mockClear();
  });

  it('resolves scope against every region of the experience, not one of them', async () => {
    queueQueries({ scope: { unrestricted: false, scoped_region_id: IN_SCOPE_REGION } });
    const { res, done } = callEditExperience(REGION_CURATOR);
    await done;

    const [sql, params] = mockPoolQuery.mock.calls[1] as [string, unknown[]];
    // The intersection is the grant: the experience's assignments against the
    // curator's closure. Nothing picks a representative region.
    expect(sql).toMatch(/curator_scoped_regions/);
    expect(sql).toMatch(/experience_regions er[\s\S]*JOIN curator_scoped_regions s ON s\.id = er\.region_id/);
    expect(sql).not.toMatch(/LIMIT 1/);
    // The place as a whole: a curator of any source it holds (#1893).
    expect(params).toEqual([REGION_CURATOR.id, EXPERIENCE_ID]);

    expect(res.status).not.toHaveBeenCalledWith(403);
  });

  it('never asks about one arbitrary region on the way to the scope check', async () => {
    // The bug: `SELECT region_id FROM experience_regions ... LIMIT 1`, whose
    // answer both decided the 403 and landed on the audit row.
    queueQueries({ scope: { unrestricted: false, scoped_region_id: IN_SCOPE_REGION } });
    const { done } = callEditExperience(REGION_CURATOR);
    await done;

    expect(mockPoolQuery).toHaveBeenCalledTimes(2);
    const [firstSql] = mockPoolQuery.mock.calls[0] as [string, unknown[]];
    expect(firstSql).toMatch(/FROM experiences/);
    expect(firstSql).not.toMatch(/experience_regions/);
  });

  it('logs the edit under a region the curator covers', async () => {
    queueQueries({ scope: { unrestricted: false, scoped_region_id: IN_SCOPE_REGION } });
    const { res, done } = callEditExperience(REGION_CURATOR);
    await done;

    // Since #442 the log is filtered per row, so a region outside the caller's
    // scope here would hide the edit from the curator who made it.
    expect(loggedRegionId()).toBe(IN_SCOPE_REGION);
    // And the pick among the covered regions is fixed rather than left to plan
    // order — replacing one arbitrary region with another would not be a fix.
    const [scopeSql] = mockPoolQuery.mock.calls[1] as [string, unknown[]];
    expect(scopeSql).toMatch(/MIN\(er\.region_id\)/);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, experienceId: EXPERIENCE_ID }),
    );
  });

  it('refuses a curator whose scope covers none of the experience regions', async () => {
    queueQueries({ scope: { unrestricted: false, scoped_region_id: null } });
    const { res, done } = callEditExperience(REGION_CURATOR);
    await done;

    expect(res.status).toHaveBeenCalledWith(403);
    // Nothing may be written — not the update, not an audit row.
    expect(mockPoolConnect).not.toHaveBeenCalled();
    expect(mockClientQuery).not.toHaveBeenCalled();
  });

  it('refuses a type edit to a curator of the place who is not one of the shown kind\'s source (#1893)', async () => {
    // In scope for the place as a whole (a Places of worship curator on the
    // Ajanta Caves), but the type is the shown membership's, a World Heritage
    // membership whose source this curator does not answer for.
    queueQueries({ scope: { unrestricted: true, scoped_region_id: null } });
    mockPoolQuery.mockResolvedValueOnce({ rows: [{ source_id: SOURCE_ID }] });
    mockPoolQuery.mockResolvedValueOnce({ rows: [{ unrestricted: false, scoped_region_id: null }] });
    const res = makeRes();
    await answerRoute(patchEdit,
      { params: { id: String(EXPERIENCE_ID) }, body: { type: 'cultural' }, user: REGION_CURATOR } as never,
      res as never,
    );

    expect(res.status).toHaveBeenCalledWith(403);
    const [typeScopeSql, typeScopeParams] = mockPoolQuery.mock.calls[3] as [string, unknown[]];
    expect(typeScopeSql).toContain('ca.source_id = $3');
    expect(typeScopeParams).toEqual([REGION_CURATOR.id, EXPERIENCE_ID, SOURCE_ID]);
    expect(mockClientQuery).not.toHaveBeenCalled();
  });

  it('names no region on the audit row for a global or source curator', async () => {
    // Their authority came from no region in particular, and a row naming none
    // stays visible to every curator who can reach the log.
    queueQueries({ scope: { unrestricted: true, scoped_region_id: null } });
    const { res, done } = callEditExperience(REGION_CURATOR);
    await done;

    expect(res.status).not.toHaveBeenCalledWith(403);
    expect(loggedRegionId()).toBeNull();
  });

  it('names no region even when an unrestricted curator also covers one', async () => {
    queueQueries({ scope: { unrestricted: true, scoped_region_id: IN_SCOPE_REGION } });
    const { done } = callEditExperience(REGION_CURATOR);
    await done;

    expect(loggedRegionId()).toBeNull();
  });

  it('lets an admin edit without asking the database about scope', async () => {
    queueQueries({});
    const { res, done } = callEditExperience(ADMIN);
    await done;

    expect(mockPoolQuery).toHaveBeenCalledTimes(1);
    expect(res.status).not.toHaveBeenCalledWith(403);
    expect(loggedRegionId()).toBeNull();
  });

  it('answers 404 for an experience that does not exist', async () => {
    queueQueries({ experienceRows: [] });
    const { res, done } = callEditExperience(REGION_CURATOR);
    await done;

    expect(res.status).toHaveBeenCalledWith(404);
    expect(mockPoolQuery).toHaveBeenCalledTimes(1);
    expect(mockPoolConnect).not.toHaveBeenCalled();
  });
});

describe('editExperience claim locking', () => {
  it('builds the claim union from the locked row, not the earlier read', async () => {
    // accept-source released 'name' between the two reads. Unioning the stale
    // value would put the claim back over a value the curator just accepted,
    // and the conflict would return at the next run.
    queueQueries({
      experienceRows: [{ id: EXPERIENCE_ID, source_id: SOURCE_ID, name: 'Old name', curated_fields: ['name', 'subtitle'] }],
      lockedCurated: [],
    });

    const { res, done } = callEditExperience(ADMIN);
    await done;

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ curatedFields: ['name'] }));
  });

  it('audits the values the lock guarantees, not the ones read before it', async () => {
    queueQueries({
      experienceRows: [{ id: EXPERIENCE_ID, source_id: SOURCE_ID, name: 'Stale name', curated_fields: [] }],
      lockedName: 'Name at lock time',
    });

    const { done } = callEditExperience(ADMIN);
    await done;

    const insert = mockClientQuery.mock.calls.find(
      ([sql]) => typeof sql === 'string' && sql.includes('experience_curation_log'),
    ) as [string, unknown[]] | undefined;
    // An `old` value read before the lock names a version that was already
    // gone by the time the edit was written. `details` is the fifth parameter:
    // (experience_id, curator_id, 'edited', region_id, details, …)
    const details = String(insert![1][4]);
    expect(details).toContain('Name at lock time');
    expect(details).not.toContain('Stale name');
  });

  it('takes the lock before writing anything', async () => {
    queueQueries({ lockedCurated: [] });

    const { done } = callEditExperience(ADMIN);
    await done;

    const order = mockClientQuery.mock.calls.map(([sql]) => String(sql));
    const lock = order.findIndex(sql => sql.includes(OBJECT_LOCK));
    const update = order.findIndex(sql => sql.includes('UPDATE experiences'));
    expect(lock).toBeGreaterThan(-1);
    expect(update).toBeGreaterThan(lock);
  });
});

describe('editExperience and the picture credit', () => {
  /** The metadata patch of the UPDATE, parsed back out of its parameters. */
  function metadataPatch(): Record<string, unknown> | undefined {
    const update = mockClientQuery.mock.calls.find(
      ([sql]) => typeof sql === 'string' && sql.includes('UPDATE experiences'),
    ) as [string, unknown[]] | undefined;
    expect(update, 'expected an UPDATE').toBeDefined();
    const patch = (update![1] as unknown[]).find(
      (v) => typeof v === 'string' && v.startsWith('{') && v.includes('imageCredit'),
    );
    return patch ? JSON.parse(String(patch)) : undefined;
  }

  function editWith(body: Record<string, unknown>) {
    const res = makeRes();
    return answerRoute(patchEdit, 
      { params: { id: String(EXPERIENCE_ID) }, body, user: ADMIN } as never,
      res as never,
    );
  }

  beforeEach(() => {
    mockPoolQuery.mockReset();
    mockClientQuery.mockReset();
    mockPoolConnect.mockClear();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
  });

  it('drops the old credit when the curator replaces the picture', async () => {
    queueQueries({ lockedCurated: [] });

    // Commons is unreachable in this test, so nothing can be resolved — which
    // is exactly the case that must not leave the previous photographer's name
    // under a photograph they did not take.
    await editWith({ imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/A%20photo%20the%20curator%20found.jpg' });

    expect(metadataPatch()).toEqual({ imageCredit: null });
  });

  /** The `curated_fields` array of the UPDATE. */
  function claims(): string {
    const update = mockClientQuery.mock.calls.find(
      ([sql]) => typeof sql === 'string' && sql.includes('UPDATE experiences'),
    ) as [string, unknown[]];
    // The `curated_fields` parameter is the array among them.
    return String((update[1] as unknown[]).filter(Array.isArray).at(-1));
  }

  it('does not claim a credit it could not resolve', async () => {
    queueQueries({ lockedCurated: [] });

    // Commons is unreachable here, so the credit is null. Claiming that would be
    // permanent — no later run could fill it — and one slow response would leave
    // a real photograph uncredited for good. The picture itself is still
    // claimed, and the sync writes no credit for a picture it does not own.
    await editWith({ imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/A%20photo%20the%20curator%20found.jpg' });

    expect(claims()).toContain('image_url');
    expect(claims()).not.toContain('metadata.imageCredit');
  });

  it('still claims a website the curator cleared', async () => {
    queueQueries({ lockedCurated: [] });

    // The null filter is about the credit alone. Clearing a website is a
    // decision, and an unclaimed one would be written straight back by the
    // next run.
    await editWith({ websiteUrl: '' });

    expect(claims()).toContain('metadata.website');
  });

  it("records whose text an edited description is, and claims it either way (ADR-0149)", async () => {
    // An edit of UNESCO's paragraph keeps its credit as an adaptation; the
    // curator's own text carries none. Both are the curator's word, which a
    // run must not undo.
    const adaptedFrom = () => {
      const update = mockClientQuery.mock.calls.find(
        ([sql]) => typeof sql === 'string' && sql.includes('UPDATE experiences'),
      ) as [string, unknown[]];
      const patch = update[1].find(v => typeof v === 'string' && v.includes('descriptionAdaptedFrom'));
      return patch === undefined ? undefined : (JSON.parse(String(patch)) as Record<string, unknown>).descriptionAdaptedFrom;
    };

    queueQueries({ lockedCurated: [] });
    await editWith({ description: 'Founded, as legend has it, by Romulus and Remus in 753 BC…', descriptionAdapted: true });
    expect(adaptedFrom()).toBe('unesco');
    expect(claims()).toContain('metadata.descriptionAdaptedFrom');
    expect(claims()).toContain('description');

    mockClientQuery.mockReset();
    queueQueries({ lockedCurated: [] });
    await editWith({ description: 'Ruins of the ancient city of Aksum.', descriptionAdapted: false });
    expect(adaptedFrom()).toBeNull();
    expect(claims()).toContain('metadata.descriptionAdaptedFrom');
  });

  it('claims the credit when it resolved one', async () => {
    queueQueries({ lockedCurated: [] });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ query: { pages: [{
      title: 'File:Bruges.jpg',
      imageinfo: [{ extmetadata: { Artist: { value: 'Jane Doe' } } }],
    }] } }), { status: 200 })));

    await editWith({
      imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Bruges.jpg',
    });

    expect(claims()).toContain('metadata.imageCredit');
    expect(metadataPatch()?.imageCredit).toMatchObject({ author: 'Jane Doe' });
  });

  it('leaves the credit alone when the edit is not about the picture', async () => {
    queueQueries({ lockedCurated: [] });

    await editWith({ name: 'New name' });

    expect(metadataPatch()).toBeUndefined();
  });
});

/** An admin's edit with this body, answered through the declared route. */
function editWith(body: Record<string, unknown>) {
  const res = makeRes();
  return { res, done: answerRoute(patchEdit,
    { params: { id: String(EXPERIENCE_ID) }, body, user: ADMIN } as never,
    res as never,
  ) };
}

/** The UPDATE the transaction sent, or a failed expectation. */
function update(): [string, unknown[]] {
  const call = mockClientQuery.mock.calls.find(
    ([sql]) => typeof sql === 'string' && sql.includes('UPDATE experiences'),
  ) as [string, unknown[]] | undefined;
  expect(call, 'expected an UPDATE').toBeDefined();
  return call!;
}

/** The `curated_fields` array of the UPDATE, parsed. */
function updatedClaims(): string[] {
  const [, params] = update();
  return params.filter(Array.isArray).at(-1) as string[];
}

/** The `details` of the audit row, parsed. */
function audited(): Record<string, { old: unknown; new: unknown }> {
  const insert = mockClientQuery.mock.calls.find(
    ([sql]) => typeof sql === 'string' && sql.includes('experience_curation_log'),
  ) as [string, unknown[]] | undefined;
  expect(insert, 'expected an experience_curation_log insert').toBeDefined();
  return JSON.parse(String(insert![1][4])) as Record<string, { old: unknown; new: unknown }>;
}

describe('editExperience and an emptied field', () => {
  // The catalogue holds nothing as NULL and never as '': the manual create
  // writes `|| null`, the picture repair clears with `SET image_url = NULL`,
  // and the source index is partial on `IS NOT NULL`. An emptied box is the
  // curator taking the value away, so the row must say what every other
  // writer says for "nothing" — and say it under a claim, or the next run
  // would put the source's value straight back (#696).
  const OLD_PICTURE = 'https://whc.unesco.org/document/109141';


  /** What the UPDATE stores in one column, read off its own SET clause. */
  function stored(column: string): unknown {
    const [sql, params] = update();
    // Preceded by a space whether it is the first clause (`SET `) or a later
    // one (`, `), so a column cannot match inside a longer name ending in it.
    const marker = ` ${column} = $`;
    const at = sql.indexOf(marker);
    expect(at, `expected the UPDATE to set ${column}`).toBeGreaterThan(-1);
    return params[parseInt(sql.slice(at + marker.length), 10) - 1];
  }


  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
  });

  it('stores a cleared picture as NULL, claimed, and audited as the removal it is', async () => {
    queueQueries({ lockedCurated: [], lockedRow: { image_url: OLD_PICTURE } });

    const { res, done } = editWith({ imageUrl: '' });
    await done;

    expect(res.status).not.toHaveBeenCalledWith(400);
    expect(stored('image_url')).toBeNull();
    expect(updatedClaims()).toContain('image_url');
    expect(audited().image_url).toEqual({ old: OLD_PICTURE, new: null, pinned: { before: false, after: true } });
  });

  it('takes the credit away with the picture', async () => {
    queueQueries({ lockedCurated: [], lockedRow: { image_url: OLD_PICTURE } });

    await editWith({ imageUrl: '' }).done;

    // A photographer named beside no photograph is a claim about a real
    // person with nothing to justify it — the same rule as replacing one.
    const [, params] = update();
    const patch = params.find((v) => typeof v === 'string' && v.startsWith('{'));
    expect(JSON.parse(String(patch))).toEqual({ imageCredit: null });
  });

  it('stores a cleared description and type as NULL', async () => {
    queueQueries({ lockedCurated: [], lockedRow: { description: 'A valley' } });
    // The membership's own type, which the write answers as the value it replaced.
    const base = mockClientQuery.getMockImplementation()!;
    mockClientQuery.mockImplementation(async (sql: string, ...rest: unknown[]) => (
      typeof sql === 'string' && sql.includes('WITH old AS')
        ? { rows: [{ old_type: 'cultural' }] } : base(sql, ...rest)));

    await editWith({ description: '', type: '' }).done;

    expect(stored('description')).toBeNull();
    expect(updatedClaims()).toEqual(expect.arrayContaining(['description']));
    // The type within the kind is the membership's (ADR-0084): written there,
    // claimed there, the place's own column untouched.
    const membership = mockClientQuery.mock.calls.find(
      ([sql]) => typeof sql === 'string' && sql.includes('UPDATE source_records'),
    ) as [string, unknown[]];
    expect(membership[0]).toContain(`array_append(m.curated_fields, 'type')`);
    expect(membership[1]).toEqual([EXPERIENCE_ID, SOURCE_ID, null]);
    expect(update()[0]).not.toContain(' type = $');
    expect(audited().type).toEqual({ old: 'cultural', new: null });
  });

  it('writes a cleared picture and a new name in the one save that carried both', async () => {
    // The silent half of #696: a save that also changes a sent field must
    // write the removal too, not report success while it never left the browser.
    queueQueries({ lockedCurated: [], lockedRow: { image_url: OLD_PICTURE } });

    await editWith({ name: 'New name', imageUrl: '' }).done;

    expect(stored('name')).toBe('New name');
    expect(stored('image_url')).toBeNull();
  });
});

describe('editExperience and the address (ADR-0312)', () => {
  const editWith = async (body: Record<string, unknown>) => {
    const res = makeRes();
    await answerRoute(patchEdit, { params: { id: String(EXPERIENCE_ID) }, body, user: ADMIN } as never, res as never);
    return res;
  };
  const update = () => mockClientQuery.mock.calls.find(
    ([sql]) => typeof sql === 'string' && sql.includes('UPDATE experiences'),
  ) as [string, unknown[]] | undefined;

  it('writes it as typed, with the source and the English line of the old one cleared in the same statement', async () => {
    queueQueries({ lockedCurated: [] });
    await editWith({ address: ' c/o Freud ' });
    const [sql, params] = update()!;
    expect(sql).toMatch(/address = \$2,\s+address_en = NULL,\s+address_origin = NULL,\s+address_read_from = NULL/);
    expect(params).toEqual([EXPERIENCE_ID, 'c/o Freud', ['address']]);
  });

  it('lets the claim go where it is handed back, and refuses to where there is none', async () => {
    queueQueries({ lockedCurated: ['name', 'address'] });
    await editWith({ address: null });
    expect(update()![1]).toEqual([EXPERIENCE_ID, null, ['name']]);

    queueQueries({ lockedCurated: ['name'] });
    expect((await editWith({ address: null })).status).toHaveBeenCalledWith(409);
    expect(update()).toBeUndefined();
  });

  it.each([['longer than 500 characters', 'a'.repeat(501)], ['of two lines', 'Berggasse 19\n1090 Wien']])('refuses one %s', async (_, address) => {
    queueQueries({ lockedCurated: [] });
    await expect(editWith({ address })).rejects.toMatchObject({ issues: [{ path: ['address'] }] });
    expect(update()).toBeUndefined();
  });
});

/**
 * The column the type rename removed (#824).
 *
 * Migration 044 renamed `experiences.category` to `type` (#814), and the
 * unlocked read that opens the edit kept the old name while the locked
 * re-read and the UPDATE were renamed with it. Postgres answered
 * `column "category" does not exist` to every save from the curation dialog,
 * and this lane never saw it: the pool is a mock, and a mock takes any column
 * name. What can be pinned here is the statement text — every statement the
 * edit sends names the column the schema has.
 */
describe('editExperience and the column the type rename removed', () => {
  beforeEach(() => {
    mockPoolQuery.mockReset();
    mockClientQuery.mockReset();
    mockPoolConnect.mockClear();
  });

  it('reads the object under the column name the schema has', async () => {
    queueQueries({});
    const { done } = callEditExperience(ADMIN);
    await done;

    const [firstSql] = mockPoolQuery.mock.calls[0] as [string, unknown[]];
    // The select list itself, not the whole statement: a `type` in a WHERE
    // clause or a comment would satisfy a match over the text.
    const projection = /SELECT([\s\S]*?)FROM experiences/.exec(firstSql)?.[1];
    expect(projection, 'expected a SELECT … FROM experiences').toBeDefined();
    const columns = projection!.split(',').map((c) => c.trim());
    // The type within a kind is the membership's since ADR-0084, and the place
    // carries neither name for it.
    expect(columns).toContain('description');
    expect(columns).not.toContain('type');
    expect(columns).not.toContain('category');
  });

  it('names the dropped column in no statement it sends', async () => {
    queueQueries({});
    const { done } = callEditExperience(ADMIN);
    await done;

    const sent = [...mockPoolQuery.mock.calls, ...mockClientQuery.mock.calls]
      .map(([sql]) => String(sql));
    expect(sent.length).toBeGreaterThan(1);
    // `\b` keeps `source_id` — the kind, a column that exists — out of it.
    for (const sql of sent) expect(sql).not.toMatch(/\bcategory\b/);
  });
});

describe('editExperience when the row goes before the lock', () => {
  it('answers 404 and writes nothing, rather than an audit row for a row that is gone', async () => {
    queueQueries({ scope: { unrestricted: false, scoped_region_id: IN_SCOPE_REGION } });
    // The unlocked read found the row; by the time the transaction locks it, it
    // has been deleted, so the lock finds nothing.
    mockClientQuery.mockImplementation(async () => ({ rows: [] }));
    const { res, done } = callEditExperience(REGION_CURATOR);
    await done;

    expect(res.status).toHaveBeenCalledWith(404);
    const sent = mockClientQuery.mock.calls.map(([sql]) => String(sql));
    expect(sent.some(sql => sql.includes('UPDATE experiences'))).toBe(false);
    expect(sent.some(sql => sql.includes('experience_curation_log'))).toBe(false);
  });
});

describe('editExperience and whom a place commemorates (#2144)', () => {
  // India Gate's statement names World War I (Q361) and, as a stray, one person
  // a traveller would not know as its subject; the curator keeps the war and
  // drops her. Dmitry Pozharsky (Q15756) stands in for the stray.
  const WAR = { item: 'Q361', label: 'World War I', articleUrl: 'https://en.wikipedia.org/wiki/World_War_I' };
  const STRAY = { item: 'Q15756', label: 'Dmitry Pozharsky', articleUrl: null };

  /**
   * The place's lines as the locked read answers them, and the one-line index
   * refusing a subject insert where `refuses` names the item it finds doubled.
   */
  function holding(lines: Array<{ line: string; via: string; subjects: Array<Record<string, unknown>> }>, refuses?: string) {
    const locked = mockClientQuery.getMockImplementation()!;
    mockClientQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (typeof sql === 'string' && sql.includes('FROM experience_subject_lines l')) {
        return { rows: lines.map(({ line, via, subjects }) => ({ experience_id: EXPERIENCE_ID, line, via, subjects: subjects.map((s) => ({
          item: s.item, label: s.label, article_url: s.articleUrl ?? null, role: null, source_id: 6, read_from: 'statement', statement: 'Q1$1',
        })) })) };
      }
      if (refuses && typeof sql === 'string' && sql.includes('INSERT INTO experience_subjects ')) {
        throw Object.assign(new Error('duplicate key'), {
          code: '23505', constraint: 'experience_subjects_one_line', detail: `Key (experience_id, item)=(${EXPERIENCE_ID}, ${refuses}) already exists.`,
        });
      }
      return locked(sql, params);
    });
  }

  /** The lines the edit wrote: each line's step, and its subjects as their rows. */
  function linesWritten(): Record<string, { via: string; subjects: Array<Record<string, unknown>> }> {
    const call = (fragment: string) => mockClientQuery.mock.calls.find(([sql]) => typeof sql === 'string' && sql.includes(fragment)) as
      [string, unknown[]] | undefined;
    const lines = JSON.parse(String(call('INSERT INTO experience_subject_lines')?.[1][1] ?? '[]')) as Array<{ line: string; via: string }>;
    const subjects = JSON.parse(String(call('INSERT INTO experience_subjects ')?.[1][1] ?? '[]')) as Array<Record<string, unknown>>;
    return Object.fromEntries(lines.map(({ line, via }) => [line, {
      via, subjects: subjects.filter((s) => s.line === line).map(({ item, label, role, source_id, read_from }) => ({ item, label, role, source_id, read_from })),
    }]));
  }

  const row = (subject: { item: string; label: string }, role: string | null = null) =>
    ({ item: subject.item, label: subject.label, role, source_id: 11, read_from: 'curator' });

  it("writes the curator's list as theirs and claims it, so the next run keeps it", async () => {
    const before = { via: 'commemorates', subjects: [WAR, STRAY] };
    queueQueries({ lockedCurated: ['metadata.website'] });
    holding([{ line: 'commemorates', ...before }]);

    const { res, done } = editWith({ commemorates: [WAR] });
    await done;

    expect(res.status).not.toHaveBeenCalledWith(400);
    expect(linesWritten()).toEqual({ commemorates: { via: 'curator', subjects: [row(WAR)] } });
    expect(updatedClaims()).toEqual(['metadata.website', 'subjects.commemorates']);
    expect(audited()['subjects.commemorates']).toEqual({
      old: { via: 'commemorates', subjects: [WAR, STRAY].map((s) => ({ ...s, readFrom: 'statement', statement: 'Q1$1' })) },
      new: { via: 'curator', subjects: [WAR] },
    });
    // The metadata carries no line (ADR-0225 decision 7).
    expect(update()[0]).not.toContain('metadata =');
  });

  it('keeps what a person did at their marker, each act once in the order of a life (ADR-0279)', async () => {
    // Ada Lovelace (Q7259) at Fordhook in London, her marker standing near the house.
    const ada = { item: 'Q7259', label: 'Ada Lovelace', articleUrl: null };
    queueQueries({ lockedCurated: [] });

    await editWith({ commemorates: [{ ...ada, acts: ['died', 'lived', 'died'], near: true }, { ...WAR, acts: [], near: true }] }).done;

    const rows = mockClientQuery.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO experience_subjects '));
    expect(JSON.parse(String(rows?.[1][1]))).toMatchObject([
      { item: 'Q7259', acts: ['lived', 'died'], near: true, read_from: 'curator' }, { item: 'Q361', acts: [], near: false },
    ]);
  });

  it("writes and claims the marker's inscription, and an emptied one as none (ADR-0277)", async () => {
    for (const [typed, stored] of [['In diesem Hause wohnte Hans Christian Andersen', 'In diesem Hause wohnte Hans Christian Andersen'], ['', null]]) {
      mockClientQuery.mockReset();
      queueQueries({ lockedCurated: [], lockedRow: { metadata: { inscription: 'In diesem Hause wohnte Hans Christian Anders' } } });
      await editWith({ inscription: typed }).done;
      expect(updatedClaims()).toEqual(['metadata.inscription']);
      expect(audited()['metadata.inscription']).toEqual({ old: 'In diesem Hause wohnte Hans Christian Anders', new: stored, pinned: { before: false, after: true } });
    }
  });

  it('writes a list emptied of everyone as the line with no subjects, claimed', async () => {
    // India Gate: the curator's word that it commemorates nobody the runs name.
    queueQueries({ lockedCurated: [] });

    await editWith({ commemorates: [] }).done;

    const lines = mockClientQuery.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO experience_subject_lines'));
    expect(JSON.parse(String(lines?.[1][1]))).toEqual([{ line: 'commemorates', via: 'curator' }]);
    expect(mockClientQuery.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO experience_subjects '))).toBe(false);
    expect(updatedClaims()).toContain('subjects.commemorates');
  });

  it('refuses a subject whose article is not an English Wikipedia page, and writes nothing', async () => {
    queueQueries({ lockedCurated: [] });

    await expect(editWith({ commemorates: [{ ...WAR, articleUrl: 'javascript:alert(1)' }] }).done).rejects.toThrow();
    expect(mockClientQuery.mock.calls.some(([sql]) => String(sql).includes('UPDATE experiences'))).toBe(false);
  });

  // Big Vishnu (Q12498977) reads "Depicts: Garuda" from its main subject; the
  // statue shows Vishnu (Q11380) riding Garuda (Q188676) (#2421).
  const GARUDA = { item: 'Q188676', label: 'Garuda', articleUrl: 'https://en.wikipedia.org/wiki/Garuda' };
  const VISHNU = { item: 'Q11380', label: 'Vishnu', articleUrl: 'https://en.wikipedia.org/wiki/Vishnu' };

  it("writes the curator's list of what a work depicts as theirs and claims it (#2421)", async () => {
    queueQueries({ lockedCurated: [] });
    holding([{ line: 'depicts', via: 'main-subject', subjects: [GARUDA] }]);

    await editWith({ depicts: [VISHNU, GARUDA] }).done;

    expect(linesWritten()).toEqual({ depicts: { via: 'curator', subjects: [row(VISHNU), row(GARUDA)] } });
    expect(updatedClaims()).toEqual(['subjects.depicts']);
    expect(audited()['subjects.depicts'].new).toEqual({ via: 'curator', subjects: [VISHNU, GARUDA] });
  });

  it('writes the form each figure is shown in with it, and an emptied role as none (#2485)', async () => {
    // The Lady Godiva equestrian statue (Q17540305) depicts Lady Godiva (Q106077) as an equestrian.
    const GODIVA = { item: 'Q106077', label: 'Lady Godiva', articleUrl: null };
    queueQueries({ lockedCurated: [] });

    await editWith({ depicts: [{ ...GODIVA, role: 'as equestrian' }, { ...GARUDA, role: ' ' }] }).done;

    expect(linesWritten()).toEqual({ depicts: { via: 'curator', subjects: [row(GODIVA, 'equestrian'), row(GARUDA)] } });
    expect(updatedClaims()).toEqual(['subjects.depicts']);
  });

  it('moves a subject from one line to the other in one edit, both lines claimed (#2421)', async () => {
    // A holy figure the reading put under Commemorates, listed under Depicts instead.
    queueQueries({ lockedCurated: [] });
    holding([{ line: 'commemorates', via: 'statues-category', subjects: [GARUDA] }]);

    await editWith({ commemorates: [], depicts: [GARUDA] }).done;

    // Both lines are taken off before either is written, so Garuda never stands on two.
    const taken = mockClientQuery.mock.calls.find(([sql]) => String(sql).includes('DELETE FROM experience_subject_lines'));
    expect(taken?.[1]).toEqual([EXPERIENCE_ID, ['commemorates', 'depicts']]);
    expect(linesWritten()).toEqual({
      commemorates: { via: 'curator', subjects: [] },
      depicts: { via: 'curator', subjects: [row(GARUDA)] },
    });
    expect(updatedClaims()).toEqual(['subjects.commemorates', 'subjects.depicts']);
  });

  it('refuses, naming the subject, a list of figures that names whom the place already commemorates, and writes nothing (#2421)', async () => {
    queueQueries({ lockedCurated: [] });
    holding([{ line: 'commemorates', via: 'statues-category', subjects: [GARUDA] }], GARUDA.item);

    const { res, done } = editWith({ depicts: [VISHNU, GARUDA] });
    await done;
    expect(res.status).toHaveBeenCalledWith(400);
    expect(JSON.stringify(res.json.mock.calls)).toContain(
      'Garuda would be listed under both Commemorates and Depicts. Nothing was saved: list it under one of them.',
    );
    expect(mockClientQuery.mock.calls.some(([sql]) => String(sql).includes('UPDATE experiences'))).toBe(false);
    expect(mockClientQuery.mock.calls.some(([sql]) => String(sql) === 'ROLLBACK')).toBe(true);
  });
});
