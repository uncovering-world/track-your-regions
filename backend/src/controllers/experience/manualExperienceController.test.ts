import { describe, it, expect, vi, beforeEach } from 'vitest';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { experienceCurationRoutes } from '../../routes/experienceRoutes.js';

/** The declared routes these specs answer through (ADR-0071). */
const postRoot = routeAt(experienceCurationRoutes, '/', 'post');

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
}));


const ADMIN = { id: 1, role: 'admin' };
const KIND_ID = 3;
const SOURCE_ID = 3;
const REGION_ID = 20;
const EXPERIENCE_ID = 555;
const MEMBERSHIP_ID = 888;

const BODY = {
  name: 'Hand-placed Overlook',
  description: 'A curator saw it and typed it in',
  longitude: 10.5,
  latitude: 50.5,
  regionId: REGION_ID,
  kindId: KIND_ID,
  // Every screen that creates a place by hand asks why (#863).
  reasonCode: 'other',
  note: 'a lookout the rule has no class for',
};

function makeRes() {
  return { json: vi.fn(), status: vi.fn().mockReturnThis() };
}

/**
 * Queues what `pool.query` answers. The admin role short-circuits
 * `checkCuratorScope` before it asks the database anything, so the only
 * `pool.query` calls `createManualExperience` makes are whether the region
 * holds ground and the kind's source lookup.
 * `client.query` then answers the three RETURNING inserts the rest of the
 * write depends on — the place, its membership and its point — and
 * `{ rows: [] }` for everything else (BEGIN, the two link inserts, the audit
 * log insert, COMMIT).
 */
function queueQueries() {
  mockPoolQuery.mockReset();
  mockClientQuery.mockReset();
  mockPoolConnect.mockClear();
  // The region holds ground (ADR-0219 decision 7), then the kind's source.
  mockPoolQuery.mockResolvedValueOnce({ rows: [{ name: 'Thuringia', placeable: true }] });
  mockPoolQuery.mockResolvedValueOnce({ rows: [{ id: SOURCE_ID }] });
  mockClientQuery.mockImplementation(async (sql: string) => {
    if (typeof sql === 'string' && sql.includes('INSERT INTO experiences')) {
      return { rows: [{ id: EXPERIENCE_ID }] };
    }
    if (typeof sql === 'string' && sql.includes('INSERT INTO source_records')) {
      return { rows: [{ id: MEMBERSHIP_ID, kind_id: KIND_ID }] };
    }
    return { rows: [] };
  });
}

function callCreateManualExperience() {
  const res = makeRes();
  return {
    res,
    done: answerRoute(postRoot, 
      { body: BODY, user: ADMIN } as never,
      res as never,
    ),
  };
}

/** The SQL text of the `client.query` call whose statement matches `pattern`. */
function statementFor(pattern: RegExp): string {
  const call = mockClientQuery.mock.calls.find(
    ([sql]) => typeof sql === 'string' && pattern.test(sql),
  ) as [string, unknown[]] | undefined;
  expect(call, `expected a client.query call matching ${pattern}`).toBeDefined();
  return call![0];
}

describe('createManualExperience curation state', () => {
  beforeEach(() => {
    queueQueries();
  });

  it('writes the membership verified and published now, not read from any gate', async () => {
    const { res, done } = callCreateManualExperience();
    await done;

    // The state is the membership's (#822): the place carries none, and the
    // membership is written in the same transaction, for the kind the chosen
    // source fills.
    const place = statementFor(/INSERT INTO experiences/);
    expect(place).not.toMatch(/curation_state/);
    expect(place).not.toMatch(/published_at/);

    const membership = statementFor(/INSERT INTO source_records/);
    expect(membership).toMatch(/curation_state/);
    expect(membership).toMatch(/'verified'/);
    expect(membership).toMatch(/published_at/);
    expect(membership).toMatch(/NOW\(\)/);
    expect(membership).toMatch(/\(SELECT kind_id FROM experience_sources WHERE id = \$2\)/);
    // A person's judgement does not depend on the source's setting: unlike
    // the sync writer, nothing here may read the gate at all.
    expect(membership).not.toMatch(/requires_curation/);
    expect(membership).not.toMatch(/CASE/);
    const [, membershipParams] = mockClientQuery.mock.calls.find(
      ([callSql]) => typeof callSql === 'string' && /INSERT INTO source_records/.test(callSql),
    ) as [string, unknown[]];
    expect(membershipParams).toEqual([EXPERIENCE_ID, SOURCE_ID, expect.stringMatching(/^curator-\d+-\d+$/), null]);

    // The state values are literals, not new bound parameters; the type within
    // the kind went to the membership (ADR-0084), so the place binds ten.
    const [, params] = mockClientQuery.mock.calls.find(
      ([callSql]) => typeof callSql === 'string' && /INSERT INTO experiences/.test(callSql),
    ) as [string, unknown[]];
    expect(params).toHaveLength(10);

    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('claims what the curator wrote, so no source a merge brings writes over it (ADR-0149, ADR-0287)', async () => {
    queueQueries();
    await callCreateManualExperience().done;

    const insert = mockClientQuery.mock.calls.find(([sql]) => typeof sql === 'string' && sql.includes('INSERT INTO experiences'));
    expect(insert?.[1]?.at(-1)).toEqual(['name', 'location', 'description']);

    mockClientQuery.mockClear();
    queueQueries();
    await answerRoute(postRoot, { body: { ...BODY, websiteUrl: 'https://overlook.example/' }, user: ADMIN } as never, makeRes() as never);
    const linked = mockClientQuery.mock.calls.find(([sql]) => typeof sql === 'string' && sql.includes('INSERT INTO experiences'));
    expect(linked?.[1]?.at(-1)).toEqual(['name', 'location', 'description', 'metadata.website']);

    mockClientQuery.mockClear();
    queueQueries();
    await answerRoute(postRoot, { body: { ...BODY, address: ' Berggasse 19 ' }, user: ADMIN } as never, makeRes() as never);
    const addressed = mockClientQuery.mock.calls.find(([sql]) => typeof sql === 'string' && sql.includes('INSERT INTO experiences'));
    expect(addressed?.[1]?.slice(-2)).toEqual(['Berggasse 19', ['name', 'location', 'description', 'address']]);
  });

  it('records the region it was created in, why, and the curator\'s words (#863)', async () => {
    await callCreateManualExperience().done;

    const [, params] = mockClientQuery.mock.calls.find(
      ([sql]) => typeof sql === 'string' && sql.includes('INSERT INTO experience_curation_log'),
    ) as [string, unknown[]];
    expect(params[3]).toBe(REGION_ID);
    expect(JSON.parse(params[4] as string)).toEqual({ name: 'Hand-placed Overlook', sourceId: 3, note: 'a lookout the rule has no class for' });
    // The membership, its kind and the reason are the entry's own columns (#2650).
    expect(params.slice(6, 9)).toEqual([MEMBERSHIP_ID, KIND_ID, 'other']);
  });

  it('is refused without a reason', async () => {
    const res = makeRes();
    const withoutReason = { ...BODY, reasonCode: undefined };
    await expect(answerRoute(postRoot, { body: withoutReason, user: ADMIN } as never, res as never)).rejects.toThrow();
  });

  it('is refused at 0°, 0°, naming the coordinate, and writes nothing (#2766)', async () => {
    const res = makeRes();
    const connections = mockPoolConnect.mock.calls.length;
    const atNullIsland = { ...BODY, longitude: 0, latitude: 0 };
    await expect(answerRoute(postRoot, { body: atNullIsland, user: ADMIN } as never, res as never))
      .rejects.toThrow(/0°, 0° is open sea/);
    expect(mockPoolConnect.mock.calls).toHaveLength(connections);
  });

  it('is refused in a region that holds no division and no outline, and writes nothing (#2652)', async () => {
    mockPoolQuery.mockReset();
    mockPoolQuery.mockResolvedValueOnce({ rows: [{ name: 'Casamance', placeable: false }] });
    const connections = mockPoolConnect.mock.calls.length;
    const res = makeRes();
    await answerRoute(postRoot, { body: BODY, user: ADMIN } as never, res as never);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(JSON.stringify(res.json.mock.calls[0][0])).toContain('Casamance holds no division and no outline yet');
    expect(mockPoolConnect.mock.calls).toHaveLength(connections);
  });
});
