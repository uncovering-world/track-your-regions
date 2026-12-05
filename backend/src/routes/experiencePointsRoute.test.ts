/**
 * An experience's stored points are the curator's (#2652): a reader is told
 * where a place is by its pin, and only the point screens a curator corrects
 * still name a stored point, until they are keyed to the place. Read off the
 * wire, so the refusal comes before the database is asked.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';

vi.mock('../services/authService.js', () => ({
  verifyAccessToken: vi.fn(),
  updateUserLastSeen: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../db/index.js', () => ({ pool: { query: vi.fn() } }));

import { verifyAccessToken } from '../services/authService.js';
import { pool } from '../db/index.js';
import { routerOf } from '../api/route.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { experienceCurationRoutes } from './experienceRoutes.js';

const mockedVerify = vi.mocked(verifyAccessToken);
const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;

let server: Server;
let port: number;

beforeAll(async () => {
  const app = express();
  app.disable('x-powered-by');
  app.use(routerOf(experienceCurationRoutes.filter(route => route.path === '/:id/points')));
  app.use(errorHandler);
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  mockedVerify.mockReset();
  mockedQuery.mockReset();
  // The object is readable, and holds no point a curator is shown.
  mockedQuery.mockImplementation(async (sql: string) => (/el\.id = pp\.location_id/.test(sql)
    ? { rows: [], rowCount: 0 }
    : { rows: [{ '?column?': 1 }], rowCount: 1 }));
});

function status(path: string, token?: string): Promise<number | undefined> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
    const req = request({ port, path, method: 'GET', headers }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });
}

const signedIn = (role: string) => mockedVerify.mockReturnValue({ sub: 7, uuid: 'u', role } as ReturnType<typeof verifyAccessToken>);

describe("an experience's stored points", () => {
  it('refuse a visitor without a token, and a traveller, before the database is asked', async () => {
    expect(await status('/13223/points')).toBe(401);
    signedIn('user');
    expect(await status('/13223/points', 't')).toBe(403);
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it("answer an admin's read", async () => {
    signedIn('admin');
    expect(await status('/13223/points', 't')).toBe(200);
    expect(mockedQuery).toHaveBeenCalled();
  });
});
