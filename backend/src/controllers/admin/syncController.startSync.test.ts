/**
 * Tests for starting a run of a source that shares its gather with others
 * (ADR-0132): the start runs the whole pass, is refused while any source of it
 * is running, and hands the pass to the run's after-steps once (#1805).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn() },
  rollbackQuietly: vi.fn(),
}));
vi.mock('../../services/sync/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/sync/index.js')>()),
  syncPlacePass: vi.fn(async () => undefined),
}));
// A pass of two sources, as the Public Art split will make it (#1807).
vi.mock('../../services/sync/passes.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/sync/passes.js')>()),
  passOf: (sourceId: number) => ([3, 6].includes(sourceId) ? [3, 6] : [sourceId]),
}));
vi.mock('../../services/dumps/runInputs.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/dumps/runInputs.js')>()),
  copiesMissing: vi.fn(async () => []),
}));
vi.mock('./afterRun.js', () => ({
  afterRun: vi.fn(async () => undefined),
}));

import { pool } from '../../db/index.js';
import { runningSyncs, syncPlacePass } from '../../services/sync/index.js';
import { copiesMissing } from '../../services/dumps/runInputs.js';
import { afterRun } from './afterRun.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { adminDeclaredRoutes } from '../../routes/adminDeclaredRoutes.js';

const startRoute = routeAt(adminDeclaredRoutes, '/sync/sources/:sourceId/start', 'post');
const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;

function makeRes() {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res;
}

const request = (sourceId: number) => ({ params: { sourceId: String(sourceId) }, body: {}, user: { id: 7 } });

describe('startSync for a source of a pass', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    vi.mocked(syncPlacePass).mockClear();
    vi.mocked(afterRun).mockClear();
    runningSyncs.clear();
  });

  it('answers 409 while another source of its pass is running', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 3, name: 'Public art', is_active: true }] });
    runningSyncs.set(6, { cancel: false, kind: 'sync', status: 'fetching' } as never);
    const res = makeRes();

    await answerRoute(startRoute, request(3) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: expect.stringMatching(/one it runs with/),
    }));
    expect(syncPlacePass).not.toHaveBeenCalled();
  });

  it('refuses to start while a copy the pass reads is empty, naming each and the button that builds it (#3493)', async () => {
    const start = async (missing: string[]) => {
      mockedQuery.mockResolvedValueOnce({ rows: [{ id: 3, name: 'Public art', is_active: true, wikidata_reader: 'subset' }] });
      vi.mocked(copiesMissing).mockResolvedValueOnce(missing);
      const res = makeRes();
      await answerRoute(startRoute, request(3) as never, res as never);
      expect(res.status).toHaveBeenCalledWith(409);
      return (res.json.mock.calls[0][0] as { error: string }).error;
    };

    expect(await start(['Readership'])).toBe(
      'The run did not start, because it reads data that is missing now: Readership. Press Build or Update on its card under Public Dumps, then start the run again.',
    );
    expect(await start(['Edition redirects', 'Readership'])).toMatch(/: Edition redirects, Readership\. Press Build or Update on each card in that order under Public Dumps/);
    expect(syncPlacePass).not.toHaveBeenCalled();
  });

  it('refuses a start that another one overtook while the copies were checked (#3493)', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 3, name: 'Public art', is_active: true, wikidata_reader: 'subset' }] });
    vi.mocked(copiesMissing).mockImplementationOnce(async () => {
      runningSyncs.set(3, { cancel: false, kind: 'sync', status: 'fetching' } as never);
      return [];
    });
    const res = makeRes();
    await answerRoute(startRoute, request(3) as never, res as never);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(syncPlacePass).not.toHaveBeenCalled();
    expect(afterRun).not.toHaveBeenCalled();
  });

  it('asks only after the copies the source reads (#3493)', async () => {
    const unreadBy = async (id: number, wikidata_reader: string) => {
      mockedQuery.mockResolvedValueOnce({ rows: [{ id, name: 'A source', is_active: true, wikidata_reader }] });
      vi.mocked(copiesMissing).mockClear().mockResolvedValueOnce(['Readership']);
      await answerRoute(startRoute, request(id) as never, makeRes() as never);
      return vi.mocked(copiesMissing).mock.calls[0][0];
    };

    expect(await unreadBy(7, 'subset')).toEqual([]);
    expect(await unreadBy(1, 'live')).toEqual(['wikivoyage-usage', 'enwiki-page']);
    // Who its people were is read from the copy of Wikidata, whichever Wikidata the source is set to.
    expect(await unreadBy(14, 'live')).toEqual(['wikivoyage-usage']);
    expect(await unreadBy(15, 'subset')).toEqual(['wikivoyage-usage']);
  });

  it('refuses a pass one of whose sources is switched off, or reads another copy of Wikidata (#1820)', async () => {
    const both = (six: Record<string, unknown>) => ({
      rows: [
        { id: 3, name: 'Public art', is_active: true, wikidata_reader: 'subset' },
        { id: 6, name: 'Monuments & memorials', is_active: true, wikidata_reader: 'subset', ...six },
      ],
    });
    const refusal = async (six: Record<string, unknown>) => {
      mockedQuery.mockResolvedValueOnce(both(six));
      const res = makeRes();
      await answerRoute(startRoute, request(3) as never, res as never);
      expect(res.status).toHaveBeenCalledWith(400);
      return (res.json.mock.calls[0][0] as { error: string }).error;
    };

    expect(await refusal({ is_active: false })).toMatch(/Monuments & memorials runs in one pass with this source and is not active/);
    expect(await refusal({ wikidata_reader: 'live' })).toMatch(/read different copies of Wikidata \(Public art: local subset, Monuments & memorials: live service\)/);
    expect(syncPlacePass).not.toHaveBeenCalled();

    mockedQuery.mockResolvedValueOnce(both({}));
    await answerRoute(startRoute, request(3) as never, makeRes() as never);
    expect(syncPlacePass).toHaveBeenCalled();
  });

  it('starts a dry run of one kind alone, and refuses one on a real run or for a source outside the pass (#2424)', async () => {
    const active = { rows: [{ id: 3, name: 'Public art', is_active: true }] };
    const ask = async (body: Record<string, unknown>) => {
      mockedQuery.mockResolvedValueOnce(active);
      const res = makeRes();
      await answerRoute(startRoute, { ...request(3), body } as never, res as never);
      return res;
    };

    const real = await ask({ alone: [6] });
    expect(real.status).toHaveBeenCalledWith(400);
    expect(real.json).toHaveBeenCalledWith(expect.objectContaining({ error: expect.stringMatching(/Only a dry run/) }));
    const stranger = await ask({ dryRun: true, alone: [9] });
    expect(stranger.status).toHaveBeenCalledWith(400);
    expect(stranger.json).toHaveBeenCalledWith(expect.objectContaining({ error: expect.stringMatching(/Source 9 does not run in this pass/) }));
    expect(syncPlacePass).not.toHaveBeenCalled();

    const alone = await ask({ dryRun: true, alone: [6, 6] });
    expect(syncPlacePass).toHaveBeenCalledWith(7, expect.objectContaining({ dryRun: true, alone: [6] }));
    expect(alone.json).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/Only the kinds named run/) }));
  });

  it('hands the pass to the after-steps once, with the source that started it', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 3, name: 'Public art', is_active: true }] });
    vi.mocked(syncPlacePass).mockImplementationOnce(async () => {
      runningSyncs.set(3, { kind: 'sync', status: 'complete', dryRun: false, logId: 101 } as never);
      runningSyncs.set(6, { kind: 'sync', status: 'complete', dryRun: false, logId: 102 } as never);
    });
    const res = makeRes();

    await answerRoute(startRoute, request(3) as never, res as never);
    await vi.waitFor(() => expect(afterRun).toHaveBeenCalledTimes(1));

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ started: true }));
    expect(vi.mocked(afterRun).mock.calls[0].slice(0, 2)).toEqual([3, [3, 6]]);
  });
});
