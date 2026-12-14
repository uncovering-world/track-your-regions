import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { repoFile } from '../repo-root.mjs';
import { AdminApi, ApiError, OPERATIONS, TOKEN_REFRESH_MS, fillPath, waitForHealth } from './api.mjs';

const document = JSON.parse(readFileSync(repoFile('packages', 'shared', 'src', 'openapi.generated.json'), 'utf8'));

const BASE = 'https://backend.test';

const answer = (status, body, headers = {}) => ({
  status, ok: status >= 200 && status < 300, text: async () => (body === undefined ? '' : JSON.stringify(body)),
  headers: { get: (name) => headers[name.toLowerCase()] ?? null },
});

describe('OPERATIONS', () => {
  it.each(Object.entries(OPERATIONS))('%s is an operation of the OpenAPI document, by its method and path', (_name, [method, path]) => {
    expect(document.paths[path]?.[method], `${method.toUpperCase()} ${path}`).toBeDefined();
  });
});

describe('fillPath', () => {
  it('fills and encodes each parameter, and names one missing', () => {
    expect(fillPath('/api/admin/dumps/{dump}/keep', { dump: 'osm-planet' })).toBe('/api/admin/dumps/osm-planet/keep');
    expect(fillPath('/x/{id}', { id: 'a/b' })).toBe('/x/a%2Fb');
    expect(() => fillPath('/x/{id}')).toThrow(/needs id/);
  });
});

describe('AdminApi', () => {
  it('sends the token as a bearer and the body as JSON, and answers the JSON body', async () => {
    const fetchImpl = vi.fn(async () => answer(200, { started: true }));
    const api = new AdminApi({ base: BASE, mintToken: async () => 'T1', fetchImpl });
    expect(await api.call('startSync', { params: { sourceId: 1 }, body: {} })).toEqual({ started: true });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(String(url)).toBe(`${BASE}/api/admin/sync/sources/1/start`);
    expect(init).toMatchObject({ method: 'POST', body: '{}', headers: { Authorization: 'Bearer T1', 'Content-Type': 'application/json' } });
  });

  it('mints a token once, again after ten minutes, and again when the server answers 401', async () => {
    let clock = 0;
    let minted = 0;
    // The second token is refused, as an expired one would be.
    const fetchImpl = vi.fn(async (_url, init) => answer(init.headers.Authorization === 'Bearer T2' ? 401 : 200, {}));
    const api = new AdminApi({ base: BASE, mintToken: async () => `T${++minted}`, fetchImpl, now: () => clock });
    await api.call('sources');
    await api.call('sources');
    expect(minted).toBe(1);
    clock = TOKEN_REFRESH_MS;
    await api.call('sources');
    expect(minted).toBe(3);
    expect(fetchImpl.mock.calls.at(-1)[1].headers.Authorization).toBe('Bearer T3');
  });

  it('waits out the rate limit once, for as long as the server asks', async () => {
    const sleep = vi.fn(async () => {});
    const fetchImpl = vi.fn().mockResolvedValueOnce(answer(429, { error: 'Too many' }, { 'retry-after': '7' })).mockResolvedValueOnce(answer(200, {}));
    const api = new AdminApi({ base: BASE, mintToken: async () => 'T', fetchImpl, sleep });
    await api.call('keepDump', { params: { dump: 'osm-planet' }, body: { from: 'newest' } });
    expect(sleep).toHaveBeenCalledWith(7000);
  });

  it("throws the status and the server's message on a refusal", async () => {
    const api = new AdminApi({ base: BASE, mintToken: async () => 'T', fetchImpl: async () => answer(409, { error: 'Sync already in progress' }) });
    const error = await api.call('startSync', { params: { sourceId: 2 }, body: {} }).catch((caught) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(409);
    expect(error.message).toMatch(/409 Sync already in progress/);
  });
});

describe('waitForHealth', () => {
  it('asks until the backend answers, without a token', async () => {
    const fetchImpl = vi.fn().mockRejectedValueOnce(new Error('ECONNREFUSED')).mockResolvedValueOnce(answer(503)).mockResolvedValueOnce(answer(200));
    await waitForHealth({ base: BASE, fetchImpl, sleep: async () => {} });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('gives up after its tries, naming where to look', async () => {
    await expect(waitForHealth({ base: BASE, fetchImpl: async () => answer(503), sleep: async () => {}, attempts: 2 }))
      .rejects.toThrow(/docker compose logs backend/);
  });
});
