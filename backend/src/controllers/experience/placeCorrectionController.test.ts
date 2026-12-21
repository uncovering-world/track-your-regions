/**
 * Tests for a curator's correction of one place (`PATCH /:id/place`): what is
 * refused before any lock or outbound request, and what the trail and the
 * placement follow. What the correction writes, against PostgreSQL, is
 * `partFields.db.test.ts`, `partMerge.db.test.ts` and
 * `approximateCleared.db.test.ts`.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn(), connect: vi.fn() },
  rollbackQuietly: async (c: { query: (s: string) => unknown }) => {
    try { await c.query('ROLLBACK'); return undefined; } catch (e) { return e as Error; }
  },
}));

vi.mock('./publishContents.js', () => ({ placeAfterRelease: vi.fn(async () => []) }));
vi.mock('../../services/sync/osm/outlinesAfterCommit.js', () => ({ readOutlinesAfterCommit: vi.fn() }));
// Commons is somebody else's server: the credit a picture is named by is
// answered here.
vi.mock('../../services/sync/imageCredit.js', () => ({ creditForOneImage: vi.fn(async () => null) }));

import { pool } from '../../db/index.js';
import { placeAfterRelease } from './publishContents.js';
import { readOutlinesAfterCommit } from '../../services/sync/osm/outlinesAfterCommit.js';
import { creditForOneImage } from '../../services/sync/imageCredit.js';
import { correctPlaceBodySchema } from '../../types/index.js';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { experienceCurationRoutes } from '../../routes/experienceRoutes.js';

const patchPlace = routeAt(experienceCurationRoutes, '/:id/place', 'patch');

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const mockedConnect = pool.connect as unknown as ReturnType<typeof vi.fn>;
const mockedPlace = placeAfterRelease as unknown as ReturnType<typeof vi.fn>;
const outlinesRead = vi.mocked(readOutlinesAfterCommit);

function makeRes() {
  return { json: vi.fn(), status: vi.fn().mockReturnThis() };
}

const CURATOR = { id: 7, role: 'curator' as const };
/** The Luxor Temple, a part of Ancient Thebes holding no kind of its own: it answers under its site. */
const LUXOR = 9886;
const THEBES = 9885;

/** The place found, answering under `answering`, and the curator's scope reaching it. */
function found(place: { is_part: boolean; shown_by_parts?: boolean }, answering = THEBES) {
  mockedQuery.mockResolvedValueOnce({ rows: [{ answering_id: answering, shown_by_parts: false, ...place }] });
  mockedQuery.mockResolvedValueOnce({ rows: [{ unrestricted: true, scoped_region_id: null }] });
}

function makeClient(before: Record<string, unknown> = {}) {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  return {
    queries,
    client: {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        queries.push({ sql, params: params ?? [] });
        if (sql.includes('FOR NO KEY UPDATE')) return { rows: [{ merged_into_id: null }] };
        if (sql.includes('SELECT DISTINCT unnest')) return { rows: [{ id: THEBES }, { id: LUXOR }] };
        if (sql.includes('AS shown_by_parts')) {
          return { rows: [{ name: 'Luxor Temple', lon: 32.639, lat: 25.6995, image_url: null, subtitle: null,
            is_part: true, shown_by_parts: false, ...before }] };
        }
        if (sql.includes('UPDATE experiences')) return { rows: [{ id: LUXOR }] };
        return { rows: [] };
      }),
      release: vi.fn(),
    },
  };
}

describe('correctPlace', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockedConnect.mockReset();
    mockedPlace.mockClear();
    mockedPlace.mockResolvedValue([]);
    outlinesRead.mockClear();
    (creditForOneImage as unknown as ReturnType<typeof vi.fn>).mockClear();
  });

  it('answers 404 for a place that does not exist', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    const res = makeRes();
    await answerRoute(patchPlace, { params: { id: '999' }, body: { name: 'Anywhere' }, user: CURATOR } as never, res as never);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(mockedConnect).not.toHaveBeenCalled();
  });

  it('refuses a curator whose scope does not reach the place it answers under', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ answering_id: THEBES, is_part: true, shown_by_parts: false }] });
    mockedQuery.mockResolvedValueOnce({ rows: [{ unrestricted: false, scoped_region_id: null }] });
    const res = makeRes();
    await answerRoute(patchPlace, { params: { id: String(LUXOR) }, body: { name: 'Anywhere' }, user: CURATOR } as never, res as never);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(mockedConnect).not.toHaveBeenCalled();
    expect(outlinesRead).not.toHaveBeenCalled();
  });

  it('writes the place, claims what it changed, and logs it under the site with only those keys', async () => {
    found({ is_part: true });
    const { client, queries } = makeClient();
    mockedConnect.mockResolvedValue(client);
    const res = makeRes();
    await answerRoute(patchPlace, {
      params: { id: String(LUXOR) }, body: { latitude: 25.6996, longitude: 32.6391 }, user: CURATOR,
    } as never, res as never);

    const update = queries.find(q => q.sql.includes('UPDATE experiences'))!;
    expect(update.params[0]).toBe(LUXOR);
    expect(update.params).toContainEqual(['location']);
    const logged = queries.find(q => q.sql.includes('experience_curation_log'))!;
    expect(logged.params).toContain(THEBES);
    const details = logged.params.find(p => JSON.stringify(p ?? null).includes('placeId'));
    expect(typeof details === 'string' ? JSON.parse(details) : details).toEqual({
      placeId: LUXOR, location: { old: { lon: 32.639, lat: 25.6995 }, new: { lon: 32.6391, lat: 25.6996 } },
    });
    expect(mockedPlace).toHaveBeenCalledWith(LUXOR, expect.any(String));
    // The moved part's outline is asked for once the correction has committed (#3293).
    expect(outlinesRead).toHaveBeenCalledWith([LUXOR]);
    const committed = client.query.mock.invocationCallOrder[queries.findIndex(q => q.sql === 'COMMIT')];
    expect(outlinesRead.mock.invocationCallOrder[0]).toBeGreaterThan(committed);
  });

  it('places nothing again after a rename, and reads no outline', async () => {
    found({ is_part: true });
    const { client } = makeClient();
    mockedConnect.mockResolvedValue(client);
    await answerRoute(patchPlace, { params: { id: String(LUXOR) }, body: { name: 'Temple of Luxor' }, user: CURATOR } as never, makeRes() as never);
    expect(mockedPlace).not.toHaveBeenCalled();
    expect(outlinesRead).not.toHaveBeenCalled();
  });

  describe('a place that is no part holds its picture and description in its own dialog (#2117)', () => {
    const RIESI = 'https://commons.wikimedia.org/wiki/Special:FilePath/Riesi_Pfahlbau.jpg';

    it.each([
      ['a picture', { imageUrl: RIESI }],
      ['a description', { description: 'Pile dwelling on the shore of Lake Riesi' }],
      ['a picture cleared', { imageUrl: '' }],
    ])('refuses %s, asking Commons nothing and writing nothing', async (_what, body) => {
      mockedQuery.mockResolvedValueOnce({ rows: [{ answering_id: 31, is_part: false, shown_by_parts: false }] });
      const res = makeRes();
      await answerRoute(patchPlace, { params: { id: '31' }, body, user: CURATOR } as never, res as never);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(creditForOneImage).not.toHaveBeenCalled();
      expect(mockedConnect).not.toHaveBeenCalled();
    });

    it('takes them on a part', async () => {
      found({ is_part: true });
      const { client } = makeClient();
      mockedConnect.mockResolvedValue(client);
      const res = makeRes();
      await answerRoute(patchPlace, { params: { id: String(LUXOR) }, body: { imageUrl: RIESI }, user: CURATOR } as never, res as never);
      expect(creditForOneImage).toHaveBeenCalledWith(RIESI, expect.any(String));
      expect(res.status).not.toHaveBeenCalledWith(400);
    });
  });

  it('refuses to move a place shown by its parts, which holds no coordinate (ADR-0218)', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ answering_id: THEBES, is_part: false, shown_by_parts: true }] });
    const res = makeRes();
    await answerRoute(patchPlace, {
      params: { id: String(THEBES) }, body: { latitude: 25.7, longitude: 32.6 }, user: CURATOR,
    } as never, res as never);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockedConnect).not.toHaveBeenCalled();
  });

  it('refuses a picture the product may not show, and half a coordinate', () => {
    expect(correctPlaceBodySchema.safeParse({ imageUrl: 'https://whc.unesco.org/uploads/sites/gallery/site_1363.jpg' }).success)
      .toBe(false);
    expect(correctPlaceBodySchema.safeParse({ latitude: 25.7 }).success).toBe(false);
    expect(correctPlaceBodySchema.safeParse({ description: 'Pile dwelling' }).success).toBe(true);
  });

  it('refuses 0°, 0° (#2766), while a place on the equator or the prime meridian is taken', () => {
    const atNullIsland = correctPlaceBodySchema.safeParse({ latitude: 0, longitude: 0 });
    expect(atNullIsland.success).toBe(false);
    expect(atNullIsland.error?.issues[0]).toMatchObject({ path: ['latitude'], message: expect.stringMatching(/^0°, 0° is open sea/) });
    expect(correctPlaceBodySchema.safeParse({ latitude: 0, longitude: 6.52 }).success).toBe(true);
    expect(correctPlaceBodySchema.safeParse({ latitude: 51.4779, longitude: 0 }).success).toBe(true);
  });
});
