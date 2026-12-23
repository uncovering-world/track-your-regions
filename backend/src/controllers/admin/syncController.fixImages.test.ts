/**
 * Tests for the picture-repair route and the component-item search, two jobs
 * that report through a source's sync status.
 *
 * The jobs refuse a start of their own — by throwing before they
 * register — but a throw lands after the handler has answered, so the route
 * has to stand at the same doors `startSync` stands at, or a press during a
 * sync is answered `started: true` and the panel follows the wrong run.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn() },
  rollbackQuietly: vi.fn(),
}));
vi.mock('../../services/sync/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/sync/index.js')>()),
  fixUnescoImages: vi.fn(async () => undefined),
  fixMuseumImages: vi.fn(async () => undefined),
}));

vi.mock('../../services/sync/componentItemJob.js', () => ({
  findUnescoComponentItems: vi.fn(async () => undefined),
}));

import { pool } from '../../db/index.js';
import { findUnescoComponentItems } from '../../services/sync/componentItemJob.js';
import { acceptExactCandidates } from '../experience/exactCandidates.js';
import { readOpenCandidates } from '../experience/componentItemSuggestionController.js';
import { settleHeldItems } from '../experience/heldItemStep.js';
import { answerSureReadings } from '../experience/sureReadings.js';
import { fixUnescoImages, runningSyncs } from '../../services/sync/index.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { adminDeclaredRoutes } from '../../routes/adminDeclaredRoutes.js';

/** The declared routes these specs answer through (ADR-0071). */
const fixImagesRoute = routeAt(adminDeclaredRoutes, '/sync/sources/:sourceId/fix-images', 'post');
const findItemsRoute = routeAt(adminDeclaredRoutes, '/sync/sources/:sourceId/find-component-items', 'post');

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const mockedRepair = fixUnescoImages as unknown as ReturnType<typeof vi.fn>;

function makeRes() {
  const res = { status: vi.fn(), json: vi.fn() };
  res.status.mockReturnValue(res);
  return res;
}

const request = (sourceId: number) => ({ params: { sourceId: String(sourceId) }, user: { id: 7 } });

describe('fixImages', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockedRepair.mockClear();
    runningSyncs.clear();
  });

  it('starts the repair for a live source with nothing running', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 1, is_active: true }] });
    const res = makeRes();

    await answerRoute(fixImagesRoute, request(1) as never, res as never);

    expect(mockedRepair).toHaveBeenCalledWith(7);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ started: true }));
  });

  it('answers 409 while a run is in flight, rather than starting nothing and saying it did', async () => {
    // The service would refuse this itself, by throwing — after the handler
    // had answered success and the panel had begun following the other run.
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 1, is_active: true }] });
    runningSyncs.set(1, { cancel: false, kind: 'sync', status: 'processing' } as never);
    const res = makeRes();

    await answerRoute(fixImagesRoute, request(1) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(mockedRepair).not.toHaveBeenCalled();
  });

  it('answers 400 for a source switched off, as the button is disabled for it', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 1, is_active: false }] });
    const res = makeRes();

    await answerRoute(fixImagesRoute, request(1) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockedRepair).not.toHaveBeenCalled();
  });

  it('answers 404 for a source that does not exist', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    const res = makeRes();

    await answerRoute(fixImagesRoute, request(1) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(mockedRepair).not.toHaveBeenCalled();
  });

  it('answers 400 for a source that exists and has no repair', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 3, is_active: true }] });
    const res = makeRes();

    await answerRoute(fixImagesRoute, request(3) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: expect.stringContaining('not implemented') }));
  });

  it('answers 404 for an unknown source before asking whether a repair exists, as startSync does', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    const res = makeRes();

    await answerRoute(fixImagesRoute, request(99) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(404);
  });
});

describe('findComponentItems', () => {
  const mockedSearch = findUnescoComponentItems as unknown as ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockedQuery.mockReset();
    mockedSearch.mockClear();
    runningSyncs.clear();
  });

  it('starts the search for World Heritage, the source whose objects have numbered components', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 1, is_active: true }] });
    const res = makeRes();

    await answerRoute(findItemsRoute, request(1) as never, res as never);

    // With the catalogue's own answer to the exact candidates (ADR-0141).
    expect(mockedSearch).toHaveBeenCalledWith(7, undefined, acceptExactCandidates, readOpenCandidates, answerSureReadings, settleHeldItems);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ started: true }));
  });

  it('narrows the search to the one site it is given, a site of the source (#1429)', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ id: 1, is_active: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 1234, name: 'Frontiers of the Roman Empire – Dacia', has_components: true }] });
    const res = makeRes();

    await answerRoute(findItemsRoute, { ...request(1), query: { experienceId: '1234' } } as never, res as never);

    expect(mockedSearch).toHaveBeenCalledWith(
      7, { id: 1234, name: 'Frontiers of the Roman Empire – Dacia' }, acceptExactCandidates, readOpenCandidates, answerSureReadings, settleHeldItems,
    );
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ started: true }));
  });

  it('finds the one site by its number on the World Heritage List, the number an admin reads (#3117)', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ id: 1, is_active: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 321, name: 'Frontiers of the Roman Empire – Dacia', has_components: true }] });
    const res = makeRes();

    await answerRoute(findItemsRoute, { ...request(1), query: { site: '1718' } } as never, res as never);

    const [sql, values] = mockedQuery.mock.calls[1] as [string, unknown[]];
    expect(sql).toContain('m.external_id = $3::text');
    expect(sql).toContain('m.kind_id IS NOT NULL');
    expect(values).toEqual([1, null, '1718']);
    expect(mockedSearch).toHaveBeenCalledWith(
      7, { id: 321, name: 'Frontiers of the Roman Empire – Dacia' }, acceptExactCandidates, readOpenCandidates, answerSureReadings, settleHeldItems,
    );
  });

  it('refuses a site that answers for no component before the run, rather than reporting 0 of 0 as a search (#3117)', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ id: 1, is_active: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 5, name: 'A site of no components', has_components: false }] });
    const res = makeRes();
    await answerRoute(findItemsRoute, { ...request(1), query: { site: '5' } } as never, res as never);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: 'A site of no components has no components to search' }));
    expect(mockedSearch).not.toHaveBeenCalled();
  });

  it('runs a site whose every component holds its item, whose pass still looks for better points (#3117)', async () => {
    mockedQuery
      .mockResolvedValueOnce({ rows: [{ id: 1, is_active: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 1718, name: 'The Ahwar of Southern Iraq', has_components: true }] });
    await answerRoute(findItemsRoute, { ...request(1), query: { site: '01481' } } as never, makeRes() as never);
    const [, values] = mockedQuery.mock.calls[1] as [string, unknown[]];
    expect(values).toEqual([1, null, '1481']);
    expect(mockedSearch).toHaveBeenCalledWith(
      7, { id: 1718, name: 'The Ahwar of Southern Iraq' }, acceptExactCandidates, readOpenCandidates, answerSureReadings, settleHeldItems,
    );
  });

  it('names a World Heritage number no site has, and refuses one that is not a number', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 1, is_active: true }] }).mockResolvedValueOnce({ rows: [] });
    const res = makeRes();
    await answerRoute(findItemsRoute, { ...request(1), query: { site: '99999' } } as never, res as never);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ error: expect.stringContaining('No World Heritage site has the number 99999') }));

    // The query's schema refuses it before the handler, as the router answers 400.
    await expect(answerRoute(findItemsRoute, { ...request(1), query: { site: 'Dacia' } } as never, makeRes() as never))
      .rejects.toThrow('A World Heritage number, as 1718');
    expect(mockedSearch).not.toHaveBeenCalled();
  });

  it('refuses a site named both by its place and by its number', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 1, is_active: true }] });
    const res = makeRes();
    await answerRoute(findItemsRoute, { ...request(1), query: { experienceId: '321', site: '1718' } } as never, res as never);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockedSearch).not.toHaveBeenCalled();
  });

  it('answers 404 for an id no site of the source has', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 1, is_active: true }] }).mockResolvedValueOnce({ rows: [] });
    const res = makeRes();

    await answerRoute(findItemsRoute, { ...request(1), query: { experienceId: '99' } } as never, res as never);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(mockedSearch).not.toHaveBeenCalled();
  });

  it('answers 409 while a run is in flight', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 1, is_active: true }] });
    runningSyncs.set(1, { cancel: false, kind: 'repair', status: 'processing' } as never);
    const res = makeRes();

    await answerRoute(findItemsRoute, request(1) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(mockedSearch).not.toHaveBeenCalled();
  });

  it("tells a site sent to a source with no search that the source has none, before the site is asked about", async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 2, is_active: true }] });
    const res = makeRes();

    await answerRoute(findItemsRoute, { ...request(2), query: { experienceId: '1234' } } as never, res as never);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockedQuery).toHaveBeenCalledTimes(1);
  });

  it('answers 400 for a source with no components to search', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 2, is_active: true }] });
    const res = makeRes();

    await answerRoute(findItemsRoute, request(2) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockedSearch).not.toHaveBeenCalled();
  });
});
