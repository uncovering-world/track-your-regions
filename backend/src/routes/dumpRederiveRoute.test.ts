/**
 * *Read the outlines again* on the OpenStreetMap layer's card (#3293) is the
 * layer's re-derive, `POST /api/admin/dumps/osm-planet/rederive`, as the
 * Wikidata copy's *Derive again* is the subset's. The route only queues a
 * build for the dump worker: an admin's call queues it, and a curator's, a
 * reader's or an anonymous one is refused before anything is queued.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';

vi.mock('../services/authService.js', async (original) => ({
  ...await original<typeof import('../services/authService.js')>(),
  verifyAccessToken: vi.fn(),
  updateUserLastSeen: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../services/dumps/buildQueue.js', async (original) => ({
  ...await original<typeof import('../services/dumps/buildQueue.js')>(),
  startBuild: vi.fn(),
}));

import { verifyAccessToken } from '../services/authService.js';
import { startBuild } from '../services/dumps/buildQueue.js';
import { routerOf } from '../api/route.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { adminDeclaredRoutes } from './adminDeclaredRoutes.js';

const PATH = '/dumps/osm-planet/rederive';
let server: Server;
let port: number;

beforeAll(async () => {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());
  app.use(routerOf(adminDeclaredRoutes.filter(route => route.path === '/dumps/:dump/rederive')));
  app.use(errorHandler);
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  vi.mocked(verifyAccessToken).mockReset();
  vi.mocked(startBuild).mockReset();
  vi.mocked(startBuild).mockResolvedValue({
    dump: 'osm-planet', kind: 'rederive', status: 'queued', message: 'Waiting for the dump worker', file: null,
    downloaded: 0, read: 0, lines: 0, buildId: 41, heartbeatAt: null, etaSeconds: null, total: null,
    operation: { elapsedSeconds: 0, cancelling: false, step: null, wait: null }, stepStartedAt: null, retry: null,
  });
});

function post(token?: string): Promise<number | undefined> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
    const req = request({ port, path: PATH, method: 'POST', headers }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });
}

const signedIn = (role: string) => vi.mocked(verifyAccessToken).mockReturnValue({ sub: 7, uuid: 'u', role } as ReturnType<typeof verifyAccessToken>);

describe("the layer's outlines read again (#3293)", () => {
  it("queues the read for an admin, as the layer's re-derive", async () => {
    signedIn('admin');
    expect(await post('t')).toBeLessThan(300);
    expect(startBuild).toHaveBeenCalledWith('osm-planet', { startedBy: 7, kind: 'rederive' });
  });

  it('refuses a curator, a reader and an anonymous caller, and queues nothing', async () => {
    signedIn('curator');
    expect(await post('t')).toBe(403);
    signedIn('user');
    expect(await post('t')).toBe(403);
    expect(await post()).toBe(401);
    expect(startBuild).not.toHaveBeenCalled();
  });
});
