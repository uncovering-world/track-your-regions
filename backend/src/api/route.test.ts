/**
 * The registry builds each route's middleware from its declaration, in one
 * order (ADR-0071). These run declared routes on a real Express app and read
 * the answers off the wire: the order is behaviour — a 401 before a 400, the
 * limiter before the token — and a unit call never sees it.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express, { type RequestHandler } from 'express';
import type { Server } from 'node:http';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod/v4';

vi.mock('../services/lastSeen.js', () => ({ markSeen: vi.fn() }));
vi.mock('../services/authService.js', () => ({
  verifyAccessToken: vi.fn(),
}));
vi.mock('../db/index.js', () => ({
  pool: { query: vi.fn() },
}));

import { verifyAccessToken } from '../services/authService.js';
import { pool } from '../db/index.js';
import { inRequestRead } from '../db/requestReads.js';
import { errorHandler, failure } from '../middleware/errorHandler.js';
import { CSV, defineRoute, IMAGE, NO_CONTENT, REDIRECT, routerOf, shadowOf, stream, whenAnswered, type Route } from './route.js';

const mockedVerify = verifyAccessToken as unknown as ReturnType<typeof vi.fn>;
const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;

const Count = z.strictObject({ n: z.number() });
const idParams = z.object({ id: z.coerce.number().int().positive() });
const handled = vi.fn();

/** The limiter the order test watches: it refuses when told to. */
let limiterRefuses = false;
const limiter: RequestHandler = (_req, res, next) => {
  if (limiterRefuses) {
    res.status(429).json({ error: 'Too many requests' });
    return;
  }
  next();
};

const routes: Route[] = [
  defineRoute({
    method: 'get', path: '/public', access: 'public', cache: 'shared-revalidate', limiter,
    summary: 'The GET /public fixture',
    query: z.object({ n: z.coerce.number().default(3) }),
    response: Count,
    handler: async ({ query }) => {
      handled();
      return { n: query.n };
    },
  }),
  defineRoute({
    method: 'get', path: '/items/:id', access: 'curator', cache: 'no-store',
    summary: 'The GET /items/:id fixture',
    params: idParams,
    response: Count,
    noContent: true,
    handler: async ({ params, caller }) => {
      handled(caller.id);
      return params.id === 404 ? NO_CONTENT : { n: params.id };
    },
  }),
  defineRoute({
    method: 'post', path: '/items', access: 'signed-in', cache: 'no-store', status: 201,
    summary: 'The POST /items fixture',
    body: z.object({ n: z.number() }),
    response: Count,
    handler: async ({ body }) => ({ n: body.n }),
  }),
  defineRoute({
    method: 'get', path: '/mine', access: 'optional', cache: 'revalidate',
    summary: 'The GET /mine fixture',
    response: Count,
    handler: async ({ caller }) => ({ n: caller?.id ?? 0 }),
  }),
  defineRoute({
    method: 'get', path: '/regions/:regionId', access: 'optional', cache: 'revalidate',
    summary: 'The GET /regions/:regionId fixture',
    params: z.object({ regionId: z.coerce.number().int().positive() }),
    query: z.object({ worldViewId: z.coerce.number().int().positive().optional() }),
    scope: ({ params }) => ({ regionId: params.regionId }),
    response: Count,
    handler: async ({ params }) => {
      handled();
      return { n: params.regionId };
    },
  }),
  defineRoute({
    method: 'get', path: '/ticks', access: 'curator', cache: 'revalidate',
    summary: 'The GET /ticks fixture',
    query: z.object({ fail: z.enum(['true', 'false']).default('false') }),
    response: stream(z.strictObject({ tick: z.number() })),
    handler: async ({ query }, { send }) => {
      send({ tick: 1 });
      if (query.fail === 'true') throw new Error('after the headers');
      send({ tick: 2 });
    },
  }),
  defineRoute({
    method: 'post', path: '/session', access: 'public', cache: 'token',
    summary: 'The POST /session fixture',
    response: z.strictObject({ accessToken: z.string() }),
    handler: async () => ({ accessToken: 't' }),
  }),
  defineRoute({
    method: 'get', path: '/away', access: 'public', cache: 'no-store',
    summary: 'The GET /away fixture',
    query: z.object({ by: z.enum(['handler', 'middleware', 'nothing']).default('handler') }),
    response: REDIRECT,
    handler: async ({ query }, { res }) => {
      if (query.by === 'handler') {
        res.redirect('https://example.org/there');
      } else if (query.by === 'middleware') {
        // What passport does: answer from a callback, never calling next.
        await whenAnswered(res, () => setTimeout(() => res.redirect('https://example.org/later'), 5));
      }
    },
  }),
  defineRoute({
    method: 'get', path: '/picture', access: 'curator', cache: { maxAge: 300 },
    summary: 'The GET /picture fixture',
    response: IMAGE,
    handler: async () => ({ contentType: 'image/png', bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47]), crossOrigin: true }),
  }),
  defineRoute({
    method: 'get', path: '/commons', access: 'curator',
    summary: 'The GET /commons fixture',
    cache: { maxAge: 86400, shared: 'the same picture for everyone who may ask' },
    response: IMAGE,
    handler: async () => ({ contentType: 'image/jpeg', bytes: Buffer.from('jpeg') }),
  }),
  defineRoute({
    method: 'get', path: '/commons-down', access: 'curator',
    summary: 'The GET /commons-down fixture',
    cache: { maxAge: 86400, shared: 'the same picture for everyone who may ask' },
    response: IMAGE,
    handler: async () => { throw failure('Failed to fetch image', 502); },
  }),
  defineRoute({
    method: 'get', path: '/table', access: 'signed-in', cache: 'no-store',
    summary: 'The GET /table fixture',
    response: CSV,
    handler: async () => '\uFEFFName\r\nТоскана\r\n',
  }),
  defineRoute({
    method: 'get', path: '/maybe', access: 'optional', cache: 'revalidate',
    summary: 'The GET /maybe fixture',
    query: z.object({ worldViewId: z.coerce.number().int().positive().optional() }),
    scope: ({ query }) => (query.worldViewId === undefined ? undefined : { worldViewId: query.worldViewId }),
    response: Count,
    handler: async () => ({ n: 1 }),
  }),
];

/** The routes of the body's own tests, answered beside the ones above. */
const bodyRoutes: Route[] = [
  defineRoute({
    method: 'post', path: '/guarded', access: 'signed-in', cache: 'no-store', limiter,
    summary: 'The POST /guarded fixture',
    body: z.object({ text: z.string() }),
    response: Count,
    handler: async ({ body }) => ({ n: body.text.length }),
  }),
  defineRoute({
    method: 'post', path: '/large', access: 'signed-in', cache: 'no-store',
    summary: 'The POST /large fixture',
    body: z.object({ text: z.string() }),
    bodyLimit: { megabytes: 2, why: 'a fixture larger than the rest' },
    bodyLimiter: (req, res, next) => {
      if ((req.body as { text?: string }).text === 'refuse me') res.status(429).json({ error: 'Too many requests' });
      else next();
    },
    response: Count,
    handler: async ({ body }) => ({ n: body.text.length }),
  }),
  defineRoute({
    method: 'post', path: '/bodiless', access: 'public', cache: 'no-store',
    summary: 'The POST /bodiless fixture',
    response: Count,
    handler: async (_input, { req }) => ({ n: req.body === undefined ? 0 : 1 }),
  }),
  defineRoute({
    method: 'post', path: '/posted-form', access: 'public', cache: 'no-store',
    summary: 'The POST /posted-form fixture',
    foreignForm: 'The provider posts its answer as a form',
    response: Count,
    handler: async (_input, { req }) => ({ n: Number((req.body as { state?: string }).state) }),
  }),
];

let server: Server;
let port: number;

beforeAll(async () => {
  const app = express();
  app.disable('x-powered-by');
  app.use(routerOf([...routes, ...bodyRoutes]));
  app.use(errorHandler);
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  handled.mockReset();
  mockedVerify.mockReset();
  mockedQuery.mockReset();
  limiterRefuses = false;
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

interface Answer {
  status?: number;
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
}

function send(method: string, path: string, { token, body }: { token?: string; body?: unknown } = {}): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const req = request({ port, path, method, headers }, (res) => {
      let text = '';
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text ? JSON.parse(text) : undefined }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

/** The raw text of an answer, for a stream whose body is not one JSON value. */
function sendRaw(path: string, token: string): Promise<{ status?: number; headers: Record<string, string | string[] | undefined>; text: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ port, path, method: 'GET', headers: { authorization: `Bearer ${token}` } }, (res) => {
      let text = '';
      res.on('data', (chunk) => { text += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    req.end();
  });
}

const signedIn = (role: string) => mockedVerify.mockReturnValue({ sub: 7, uuid: 'u', role });

describe('the order the registry builds', () => {
  it('refuses a caller without a token before it reads a malformed id', async () => {
    const answer = await send('GET', '/items/abc');
    expect(answer.status).toBe(401);
    expect(handled).not.toHaveBeenCalled();
  });

  it('refuses a caller with the wrong role before it reads a malformed id', async () => {
    signedIn('user');
    expect((await send('GET', '/items/abc', { token: 't' })).status).toBe(403);
  });

  it('answers 400 for the malformed id once the caller may call the route, and never runs the handler', async () => {
    signedIn('curator');
    const answer = await send('GET', '/items/abc', { token: 't' });
    expect(answer.status).toBe(400);
    expect(answer.body).toMatchObject({ error: 'Validation error' });
    expect(handled).not.toHaveBeenCalled();
  });

  it('runs the limiter first, so a refused caller costs no token check', async () => {
    limiterRefuses = true;
    expect((await send('GET', '/public')).status).toBe(429);
    expect(handled).not.toHaveBeenCalled();
  });
});

/** Post `text` as it stands, with its length said or, `chunked`, unsaid. */
function post(path: string, text: string, { token, type = 'application/json', chunked = false }: { token?: string; type?: string; chunked?: boolean } = {}): Promise<{ status?: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = { 'content-type': type };
    if (token) headers.authorization = `Bearer ${token}`;
    if (!chunked) headers['content-length'] = String(Buffer.byteLength(text));
    const req = request({ port, path, method: 'POST', headers }, (res) => {
      let answer = '';
      res.on('data', (chunk) => { answer += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(answer) }));
    });
    req.on('error', reject);
    req.write(text);
    req.end();
  });
}

const MB = 1024 * 1024;
const textOf = (bytes: number) => JSON.stringify({ text: 'x'.repeat(bytes) });

describe('a request body (ADR-0296)', () => {
  // A body that is not JSON answers 400 once it is read, so a 401 or a 429 to one says it was not.
  it('is not read from a caller the route refuses', async () => {
    expect((await post('/guarded', '{not json')).status).toBe(401);
    expect((await post('/guarded', textOf(3 * MB))).status).toBe(401);
    signedIn('user');
    expect((await post('/guarded', '{not json', { token: 't' })).status).toBe(400);
  });

  it('is not read once the limiter has refused', async () => {
    signedIn('user');
    limiterRefuses = true;
    expect((await post('/guarded', '{not json', { token: 't' })).status).toBe(429);
  });

  it('holds a megabyte where the route names no other limit, and the answer past it says so', async () => {
    signedIn('user');
    expect(await post('/guarded', textOf(MB - 100), { token: 't' })).toEqual({ status: 200, body: { n: MB - 100 } });
    const over = { status: 413, body: { error: 'This is too large to send: at most 1 MB is accepted.' } };
    expect(await post('/guarded', textOf(MB), { token: 't' })).toEqual(over);
    expect(await post('/guarded', textOf(MB), { token: 't', chunked: true })).toEqual(over);
  });

  it('holds what the route says it needs, and no more', async () => {
    signedIn('user');
    expect((await post('/large', textOf(2 * MB - 100), { token: 't' })).status).toBe(200);
    expect(await post('/large', textOf(2 * MB), { token: 't' }))
      .toEqual({ status: 413, body: { error: 'This is too large to send: at most 2 MB is accepted.' } });
  });

  it('is read before a limiter that decides by it', async () => {
    signedIn('user');
    expect((await post('/large', JSON.stringify({ text: 'refuse me' }), { token: 't' })).status).toBe(429);
    expect((await post('/large', JSON.stringify({ text: 'let me in' }), { token: 't' })).status).toBe(200);
  });

  it('is not read on a route that takes none', async () => {
    expect(await post('/bodiless', '{not json')).toEqual({ status: 200, body: { n: 0 } });
  });

  it('is read as a form only where a third party posts one', async () => {
    expect(await post('/posted-form', 'state=7&code=x', { type: 'application/x-www-form-urlencoded' })).toEqual({ status: 200, body: { n: 7 } });
    signedIn('user');
    expect((await post('/guarded', 'text=x', { token: 't', type: 'application/x-www-form-urlencoded' })).status).toBe(400);
  });

  const declared = {
    method: 'post', path: '/x', summary: 'A fixture', access: 'admin', cache: 'no-store', response: Count, handler: async () => ({ n: 1 }),
  } as const;
  const body = z.object({ n: z.number() });
  it.each<[string, Partial<Route>]>([
    ['a larger limit with no reason', { body, bodyLimit: { megabytes: 2, why: ' ' } }],
    ['a limit no larger than the rest\'s', { body, bodyLimit: { megabytes: 1, why: 'a reason' } }],
    ['a limit on a body it does not take', { bodyLimit: { megabytes: 2, why: 'a reason' } }],
    ['a third party\'s form with no reason', { foreignForm: '' }],
    ['a third party\'s form beside a body', { body, foreignForm: 'a reason' }],
    ['a long read with no reason', { method: 'get', longRead: '' }],
    ['a long read anybody may ask', { method: 'get', access: 'public', longRead: 'a reason' }],
    ['a long read that writes', { longRead: 'a reason' }],
  ])('refuses to start with %s', (_what, change) => {
    expect(() => routerOf([{ ...declared, ...change } as unknown as Route])).toThrow(/POST|GET/);
  });
});

describe('the time limit of a request\'s reads (ADR-0296)', () => {
  /** Whether the handler of `declaration` ran as a request's read, and whether what it left running still did. */
  async function ranAsRead(declaration: Partial<Route>): Promise<{ handler: boolean; leftRunning: boolean }> {
    let handler = false;
    let left: (inRead: boolean) => void = () => {};
    const leftRunning = new Promise<boolean>((resolve) => { left = resolve; });
    const app = express();
    app.use(routerOf([{
      method: 'get', path: '/x', summary: 'A fixture', access: 'admin', cache: 'no-store', response: Count,
      handler: async (_input: unknown, exchange: { send?: (event: unknown) => void }) => {
        await Promise.resolve();
        handler = inRequestRead();
        setTimeout(() => left(inRequestRead()), 20);
        exchange.send?.({ n: 1 });
        return { n: 1 };
      },
      ...declaration,
    } as unknown as Route]));
    app.use(errorHandler);
    signedIn('admin');
    const own = app.listen(0);
    try {
      await new Promise<void>((resolve, reject) => {
        const method = (declaration.method ?? 'get').toUpperCase();
        request({ port: (own.address() as AddressInfo).port, path: '/x', method, headers: { authorization: 'Bearer t' } }, (res) => {
          res.resume();
          res.on('end', resolve);
        }).on('error', reject).end();
      });
      return { handler, leftRunning: await leftRunning };
    } finally {
      own.close();
    }
  }

  it('holds what a GET reads, and not what its handler started and left running', async () => {
    expect(await ranAsRead({})).toEqual({ handler: true, leftRunning: false });
  });

  it.each<[string, Partial<Route>]>([
    ['a write', { method: 'post' }],
    ['a stream', { response: stream(Count) }],
    ['an admin\'s read that says why it is long', { longRead: 'a reason' }],
  ])('does not hold %s', async (_what, declaration) => {
    expect(await ranAsRead(declaration)).toEqual({ handler: false, leftRunning: false });
  });
});

describe('what the handler receives and answers', () => {
  it('hands over the parsed input, coerced and defaulted, and the caller', async () => {
    signedIn('curator');
    const answer = await send('GET', '/items/12', { token: 't' });
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({ n: 12 });
    expect(handled).toHaveBeenCalledWith(7);
    expect((await send('GET', '/public')).body).toEqual({ n: 3 });
  });

  it('answers 204 with no body where the handler returns NO_CONTENT', async () => {
    signedIn('admin');
    const answer = await send('GET', '/items/404', { token: 't' });
    expect(answer.status).toBe(204);
    expect(answer.body).toBeUndefined();
  });

  it('answers the declared status for a create', async () => {
    signedIn('user');
    const answer = await send('POST', '/items', { token: 't', body: { n: 5 } });
    expect(answer.status).toBe(201);
    expect(answer.body).toEqual({ n: 5 });
  });

  it('reads the token where access is optional, and answers without one', async () => {
    expect((await send('GET', '/mine')).body).toEqual({ n: 0 });
    signedIn('user');
    expect((await send('GET', '/mine', { token: 't' })).body).toEqual({ n: 7 });
  });
});

/**
 * A query parameter the route does not declare is refused (#1099), where it
 * used to be dropped and the request answered as if it were absent: a client
 * that misspells a parameter is told, not answered a different question.
 */
describe('a query parameter the route does not declare', () => {
  it('is refused with 400 where the route declares a query, and the handler never runs', async () => {
    const answer = await send('GET', '/public?n=4&worldviewId=5');
    expect(answer.status).toBe(400);
    expect(JSON.stringify(answer.body)).toContain('worldviewId');
    expect(handled).not.toHaveBeenCalled();
  });

  it('is refused with 400 where the route declares none', async () => {
    signedIn('curator');
    const answer = await send('GET', '/items/12?x-unknown=42', { token: 't' });
    expect(answer.status).toBe(400);
    expect(handled).not.toHaveBeenCalled();
  });

  it('leaves the declared ones answered as before', async () => {
    expect((await send('GET', '/public?n=4')).body).toEqual({ n: 4 });
  });

  it('lets a third party\'s query through where the route says whose it is', async () => {
    const provider = defineRoute({
      method: 'get', path: '/provider/callback', access: 'public', cache: 'no-store',
      summary: 'The GET /provider/callback fixture',
      foreignQuery: 'The provider writes this query on its redirect',
      response: Count,
      handler: async ({ query }) => ({ n: query === undefined ? 1 : 0 }),
    });
    const app = express();
    app.use('/api', routerOf([provider]));
    app.use(errorHandler);
    const server = app.listen(0);
    try {
      const { port } = server.address() as AddressInfo;
      const body = await new Promise<{ status: number; body: string }>((resolve, reject) => {
        request({ port, path: '/api/provider/callback?code=x&state=y&scope=z', method: 'GET' }, (res) => {
          let text = '';
          res.on('data', (chunk) => { text += chunk; });
          res.on('end', () => resolve({ status: res.statusCode ?? 0, body: text }));
        }).on('error', reject).end();
      });
      expect(body.status).toBe(200);
      expect(JSON.parse(body.body)).toEqual({ n: 1 });
    } finally {
      server.close();
    }
  });

  it('refuses a third party\'s query taken without a reason, or beside a declared one', () => {
    const base = {
      method: 'get', path: '/provider/callback', access: 'public', cache: 'no-store',
      summary: 'The GET /provider/callback fixture', response: Count, handler: async () => ({ n: 1 }),
    } as const;
    expect(() => routerOf([defineRoute({ ...base, foreignQuery: ' ' })])).toThrow('without saying why');
    const both = { ...defineRoute({ ...base, foreignQuery: 'The provider writes it' }), query: z.object({ a: z.string() }) };
    expect(() => routerOf([both])).toThrow('declares a query besides');
  });

  it('refuses at build time a query schema that is not an object, which would have no keys to hold', () => {
    const route = defineRoute({
      method: 'get', path: '/union', access: 'public', cache: 'shared-revalidate',
      summary: 'The GET /union fixture',
      query: z.union([z.object({ a: z.string() }), z.object({ b: z.string() })]) as unknown as z.ZodObject,
      response: Count,
      handler: async () => ({ n: 1 }),
    });
    expect(() => routerOf([route])).toThrow('a query schema must be an object');
  });
});

describe('the world view a route names in scope', () => {
  const visible = (isPublic: boolean) => mockedQuery.mockResolvedValueOnce({ rows: [{ is_public: isPublic }] });

  it('answers a reader where the world view is public', async () => {
    visible(true);
    const answer = await send('GET', '/regions/5');
    expect(answer.status).toBe(200);
    expect(mockedQuery).toHaveBeenCalledWith(expect.stringContaining('JOIN world_views'), [5]);
  });

  it('answers 404 to a reader where it is hidden or missing, the same for both', async () => {
    visible(false);
    const hidden = await send('GET', '/regions/5');
    mockedQuery.mockResolvedValueOnce({ rows: [] });
    const missing = await send('GET', '/regions/6');
    expect([hidden.status, missing.status]).toEqual([404, 404]);
    expect(hidden.body).toEqual(missing.body);
    expect(handled).not.toHaveBeenCalled();
  });

  it('lets an admin through without asking', async () => {
    signedIn('admin');
    expect((await send('GET', '/regions/5', { token: 't' })).status).toBe(200);
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it('reads the id from the parsed input, so a malformed one is a 400 and never a query', async () => {
    expect((await send('GET', '/regions/abc')).status).toBe(400);
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it('passes a read that names no world view, which is an unfiltered one', async () => {
    expect((await send('GET', '/maybe')).status).toBe(200);
    expect(mockedQuery).not.toHaveBeenCalled();
    visible(true);
    expect((await send('GET', '/maybe?worldViewId=3')).status).toBe(200);
    expect(mockedQuery).toHaveBeenCalledWith(expect.stringContaining('FROM world_views'), [3]);
  });
});

describe('a streamed answer', () => {
  it('opens the stream, writes each event, and ends it when the handler returns', async () => {
    signedIn('curator');
    const answer = await sendRaw('/ticks', 't');
    expect(answer.status).toBe(200);
    expect(answer.headers['content-type']).toContain('text/event-stream');
    expect(answer.headers['cache-control']).toBe('private, no-cache');
    expect(answer.text).toBe('data: {"tick":1}\n\ndata: {"tick":2}\n\n');
  });

  it('ends a stream whose handler fails after its headers, keeping what it wrote', async () => {
    signedIn('curator');
    const answer = await sendRaw('/ticks?fail=true', 't');
    expect(answer.status).toBe(200);
    expect(answer.text).toBe('data: {"tick":1}\n\n');
  });

  it('refuses a caller before it opens anything', async () => {
    signedIn('user');
    const answer = await sendRaw('/ticks', 't');
    expect(answer.status).toBe(403);
    expect(answer.headers['content-type']).not.toContain('text/event-stream');
  });
});

describe('an answer that hands out a token', () => {
  it('is kept by no cache, and says so in both fields RFC 6749 § 5.1 names', async () => {
    const answer = await send('POST', '/session', { body: {} });
    expect(answer.status).toBe(200);
    expect(answer.headers['cache-control']).toBe('private, no-store');
    expect(answer.headers.pragma).toBe('no-cache');
  });
});

describe('an answer the handler writes itself', () => {
  it('sends the redirect the handler writes', async () => {
    const answer = await sendRaw('/away', 't');
    expect(answer.status).toBe(302);
    expect(answer.headers.location).toBe('https://example.org/there');
  });

  it('waits for a redirect written later, the way passport answers', async () => {
    const answer = await sendRaw('/away?by=middleware', 't');
    expect(answer.status).toBe(302);
    expect(answer.headers.location).toBe('https://example.org/later');
  });

  it('answers 500 for a handler that returned without answering', async () => {
    expect((await sendRaw('/away?by=nothing', 't')).status).toBe(500);
  });
});

describe('an image answer', () => {
  it('sends the bytes under their type, drawable from another origin where the handler says so', async () => {
    signedIn('curator');
    const answer = await sendRaw('/picture', 't');
    expect(answer.status).toBe(200);
    expect(answer.headers['content-type']).toBe('image/png');
    expect(answer.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(answer.headers['cache-control']).toBe('private, max-age=300');
    expect(answer.text).toHaveLength(4);
  });

  it('lets a shared cache keep it only where the declaration says why', async () => {
    signedIn('curator');
    const answer = await sendRaw('/commons', 't');
    expect(answer.headers['cache-control']).toBe('public, max-age=86400');
    expect(answer.headers['cross-origin-resource-policy']).toBeUndefined();
  });

  it('keeps its lifetime off a failure, which no cache may go on answering with', async () => {
    signedIn('curator');
    const answer = await sendRaw('/commons-down', 't');
    expect(answer.status).toBe(502);
    expect(answer.headers['cache-control']).toBe('private, no-store');
  });
});

describe('a CSV answer', () => {
  it('sends the text as the handler wrote it, its byte-order mark first, to a signed-in caller only', async () => {
    expect((await send('GET', '/table')).status).toBe(401);
    signedIn('user');
    const answer = await sendRaw('/table', 't');
    expect(answer.status).toBe(200);
    expect(answer.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(answer.headers['cache-control']).toBe('private, no-store');
    expect(answer.text).toBe('\uFEFFName\r\nТоскана\r\n');
  });
});

describe('the cache header each policy writes', () => {
  it.each([
    ['/public', undefined, 'public, no-cache'],
    ['/items/1', 'curator', 'private, no-store'],
    ['/mine', undefined, 'private, no-cache'],
  ])('%s says what its declaration does', async (path, role, header) => {
    if (role) signedIn(role);
    const answer = await send('GET', path, role ? { token: 't' } : {});
    expect(answer.headers['cache-control']).toBe(header);
  });

  it('keys an answer that reads the token on the caller, and one that does not on nothing', async () => {
    expect(String((await send('GET', '/mine')).headers.vary).toLowerCase()).toContain('authorization');
    expect(String((await send('GET', '/public')).headers.vary ?? '').toLowerCase()).not.toContain('authorization');
  });
});

describe('what the compiler refuses', () => {
  it('tells a public route nothing about who is calling, so a handler that shapes its answer by the caller cannot be public', () => {
    const shapedByCaller = async ({ caller }: { caller: Express.User | undefined }) => ({ n: caller ? 1 : 0 });
    expect(defineRoute({
      method: 'get', path: '/shaped', access: 'optional', cache: 'revalidate', response: Count,
      summary: 'The GET /shaped fixture',
      handler: shapedByCaller,
    }).access).toBe('optional');
    defineRoute({
      method: 'get', path: '/shaped', access: 'public', cache: 'shared-revalidate', response: Count,
      summary: 'The GET /shaped fixture',
      // @ts-expect-error -- a public route's input has no caller
      handler: shapedByCaller,
    });
  });
});

describe('what the registry refuses to build', () => {
  const route = (method: Route['method'], path: string): Route => ({
    method, path, summary: `The ${method.toUpperCase()} ${path} fixture`, access: 'admin', cache: 'no-store', response: Count,
    handler: async () => ({ n: 1 }),
  });

  it('refuses a route an earlier one shadows', () => {
    expect(() => routerOf([route('get', '/:id'), route('get', '/search')]))
      .toThrow('GET /search is never reached: /:id above it answers first');
  });

  it('builds the literal above the parameter, and the same path under another method', () => {
    expect(() => routerOf([route('get', '/search'), route('get', '/:id')])).not.toThrow();
    expect(shadowOf([route('post', '/:id')], route('get', '/search'))).toBeUndefined();
    expect(shadowOf([route('get', '/:id')], route('get', '/search/more'))).toBeUndefined();
    expect(shadowOf([route('get', '/:id/geometry')], route('get', '/root/geometry'))?.path).toBe('/:id/geometry');
  });

  it('refuses a route that hands out an access token under any policy but token', () => {
    const tokenRoute = { ...route('post', '/login'), response: z.strictObject({ accessToken: z.string() }) };
    expect(() => routerOf([tokenRoute]))
      .toThrow('POST /login hands out an access token, and must declare the token cache policy');
    expect(() => routerOf([{ ...tokenRoute, cache: 'token' }])).not.toThrow();
    // One of several answers hands it out just the same.
    const oneOf = z.union([z.strictObject({ waits: z.string() }), z.strictObject({ accessToken: z.string() })]);
    expect(() => routerOf([{ ...tokenRoute, response: oneOf }])).toThrow('must declare the token cache policy');
  });

  it('refuses a shared max-age whose reason is empty', () => {
    expect(() => routerOf([{ ...route('get', '/x'), cache: { maxAge: 60, shared: ' ' } }]))
      .toThrow('GET /x lets a shared cache keep its answer without saying why');
  });

  it('refuses a shared cache on a route that reads a token, however the declaration was built', () => {
    expect(() => routerOf([{ ...route('get', '/x'), cache: 'shared-revalidate' }]))
      .toThrow('GET /x is admin, and its answer may not be kept by a shared cache');
  });
});
