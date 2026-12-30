/**
 * The two downloads off the wire (#591): who may ask, what the answer's
 * headers say, and that a failure tells the log nothing of the traveller.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

vi.mock('../../services/lastSeen.js', () => ({ markSeen: vi.fn() }));
vi.mock('../../services/authService.js', () => ({
  verifyAccessToken: vi.fn(() => ({ sub: 7, uuid: 'u', role: 'user' })),
}));
vi.mock('../../db/travellerExport.js', () => ({ travellerExportRows: vi.fn() }));

import { exportFileName } from '@tyr/shared/accountExport';
import { routerOf } from '../../api/route.js';
import type { MyExport } from '../../api/responses/myExport.js';
import { travellerExportRows, type ExportVisitRow } from '../../db/travellerExport.js';
import { errorHandler } from '../../middleware/errorHandler.js';
import { dataExportLimiter } from '../../middleware/rateLimiter.js';
import { userRoutes } from '../../routes/userRoutes.js';

const mockedRows = vi.mocked(travellerExportRows);
const PATHS = ['/me/export', '/me/export/csv'];
let server: Server;

const get = (path: string, token?: string) => fetch(
  `http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} },
);

beforeAll(async () => {
  server = express().use(routerOf(userRoutes)).use(errorHandler).listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
});
afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
});

const logged = vi.spyOn(console, 'error');
beforeEach(() => {
  dataExportLimiter.resetKey('127.0.0.1');
  logged.mockReset();
  mockedRows.mockReset();
  mockedRows.mockResolvedValue({
    account: {
      display_name: 'A traveller', email: 'a@example.org', created_at: new Date('2024-05-01T00:00:00Z'), maps_app: null,
      reading_languages: null, providers: ['local', 'google'],
    },
    visits: [], views: [], regions: new Map(),
  });
});

describe("the downloads of a traveller's own data", () => {
  it.each(PATHS)('refuse a signed-out request for %s, and read nothing for it', async (path) => {
    expect((await get(path)).status).toBe(401);
    expect(mockedRows).not.toHaveBeenCalled();
  });

  it.each(PATHS)('answer %s for the caller alone, as a file no cache keeps, named by the day and by nobody', async (path) => {
    const answer = await get(path, 't');
    expect(answer.status).toBe(200);
    expect(mockedRows).toHaveBeenCalledExactlyOnceWith(7, false);
    expect(answer.headers.get('cache-control')).toBe('private, no-store');
    const format = path.endsWith('csv') ? 'csv' : 'json';
    expect(answer.headers.get('content-disposition')).toBe(`attachment; filename="${exportFileName(new Date(), format)}"`);
    expect(answer.headers.get('content-type')).toContain(format);
  });

  it('share six a minute from one address, and read nothing for the seventh', async () => {
    for (let n = 0; n < 6; n += 1) expect((await get(PATHS[n % 2], 't')).status).toBe(200);
    expect((await get('/me/export', 't')).status).toBe(429);
    expect(mockedRows).toHaveBeenCalledTimes(6);
  });

  it('say how the account signs in by name', async () => {
    const body = await (await get('/me/export', 't')).json() as { account: unknown };
    expect(body.account).toEqual({
      name: 'A traveller', email: 'a@example.org', signsInWith: ['Email and password', 'Google'], memberSince: '2024-05-01T00:00:00.000Z',
      settings: { mapsApp: null, readingLanguages: null },
    });
  });

  it('credit OpenStreetMap for a coordinate read off its outline, and list a closed region as a visit but not as painted', async () => {
    const row = {
      experience_id: 1, treasure_id: null, region_id: null, marked_at: new Date('2026-11-02T09:00:00Z'), notes: null, rating: null,
      former_region_name: null, source_credit: null, source_licence: null, source_adapted: false, name: 'Angkor Wat', part_of: null, kinds: [],
      longitude: 103.867, latitude: 13.4125, pin_from: 'outline', commons: null, wikidata: null, whc: null, makers: null, makers_by_attribution: null, world_view: null, how: null, trips: [],
    } satisfies ExportVisitRow;
    const artsakh: ExportVisitRow = {
      ...row, experience_id: null, region_id: 5, name: 'Artsakh', longitude: null, latitude: null, pin_from: null, world_view: 'Our own', how: 'closed',
    };
    mockedRows.mockResolvedValue({
      ...await travellerExportRows(7, false),
      visits: [
        row, { ...row, name: 'A site of parts', longitude: null, latitude: null }, artsakh,
        { ...row, name: 'Ayutthaya', commons: { file: 'Data:Ayutthaya.map', licence: 'CC-BY-SA-4.0' } },
      ],
      views: [{
        id: 1, name: 'Our own', source_credit: null, source_licence: null, source_adapted: false,
        states: [{
          region_id: 5, how: 'closed', marked_at: row.marked_at, notes: null, ticked: true, name: 'Artsakh', parent_region_id: 4, parts: 0,
        }],
      }],
      regions: new Map([[5, { id: 5, name: 'Artsakh', within: ['Asia'] }]]),
    });
    const body = await (await get('/me/export', 't')).json() as MyExport;
    expect(body.visits.map(visit => [visit.name, 'credit' in visit && visit.credit])).toEqual([
      ['Angkor Wat', '© OpenStreetMap contributors'], ['A site of parts', null], ['Artsakh', null],
      ['Ayutthaya', 'Wikimedia Commons, Data:Ayutthaya.map, CC BY-SA 4.0, https://commons.wikimedia.org/wiki/Data:Ayutthaya.map'],
    ]);
    expect(body.visits[2]).toMatchObject({ how: 'closed', within: ['Asia'] });
    expect(body.regionsVisited).toEqual([]);
  });

  it('say which makers of a work are held by attribution (ADR-0320)', async () => {
    const colossus = {
      experience_id: null, treasure_id: 3, region_id: null, marked_at: new Date('2026-11-02T09:00:00Z'), notes: null, rating: null,
      former_region_name: null, source_credit: null, source_licence: null, source_adapted: false, name: 'The Colossus', part_of: null, kinds: [],
      longitude: null, latitude: null, pin_from: null, commons: null, wikidata: 'Q2413468', whc: null, makers: ['Francisco Goya'],
      makers_by_attribution: ['Francisco Goya'], world_view: null, how: null, trips: [],
    } satisfies ExportVisitRow;
    mockedRows.mockResolvedValue({ ...await travellerExportRows(7, false), visits: [colossus] });
    const body = await (await get('/me/export', 't')).json() as MyExport;
    expect(body.visits).toMatchObject([{ on: 'work', makers: ['Francisco Goya'], makersByAttribution: ['Francisco Goya'] }]);
  });

  it.each(PATHS)('say in words that %s failed, and log the failure without the row the database quotes', async (path) => {
    mockedRows.mockRejectedValue(Object.assign(new Error('bad value "met Anna here"'), { code: '22P02', detail: 'met Anna here' }));
    const answer = await get(path, 't');
    expect(answer.status).toBe(500);
    expect(await answer.json()).toMatchObject({ error: 'Your data could not be read just now. Try again in a moment.' });
    expect(answer.headers.get('content-disposition')).toBeNull();
    expect(logged).toHaveBeenCalled();
    expect(JSON.stringify(logged.mock.calls)).not.toContain('Anna');
  });
});
