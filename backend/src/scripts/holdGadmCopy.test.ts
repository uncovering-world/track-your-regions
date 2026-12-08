/**
 * The copy `npm run db:load-gadm` loads (#2075): GADM's GeoPackage zip in
 * `DUMPS_DIR`, taken in place where its sha256 is recorded, without a request
 * to GADM's host, and fetched by the dump pipeline's own code where it is
 * missing, with no terminal in the loop.
 */

import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { storedZip } from '../services/dumps/zipEntries.fixtures.js';

const ledger = vi.hoisted(() => ({ recorded: new Map<string, string>(), closed: [] as Array<{ status: string; checksumActual: string | null }> }));
vi.mock('../services/dumps/recordedChecksums.js', () => ({
  withRecordedChecksum: async (file: { fileName: string }) => {
    const value = ledger.recorded.get(file.fileName);
    return value ? { ...file, checksum: { kind: 'sha256', value } } : file;
  },
}));
vi.mock('../services/dumps/ledger.js', () => ({
  BEAT_EVERY_MS: 5000,
  openFetch: async () => 12,
  recordFile: async () => undefined,
  beat: async () => ({ cancelRequested: false }),
  closeBuild: async (_id: number, end: { status: string; checksumActual: string | null }) => { ledger.closed.push(end); },
}));

const { gadmCopyPath } = await import('./holdGadmCopy.js');
const { GADM_FILE } = await import('../services/dumps/catalog.js');

const ZIP = storedZip([['gadm_410.gpkg', Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 13) % 256))]]);
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/** GADM's host as the stub answers it: the zip's size to a HEAD, and the range asked for. */
function gadmHost(url: string, init?: RequestInit): Promise<Response> {
  expect(url).toBe('https://geodata.ucdavis.edu/gadm/gadm4.1/gadm_410-gpkg.zip');
  if (init?.method === 'HEAD') return Promise.resolve(new Response(null, { status: 200, headers: { 'Content-Length': String(ZIP.length) } }));
  const [, from, to] = /bytes=(\d+)-(\d+)/.exec(String((init?.headers as Record<string, string>).Range))!;
  return Promise.resolve(new Response(ZIP.subarray(Number(from), Number(to) + 1), { status: 206 }));
}

let dir: string;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gadm-'));
  vi.stubEnv('DUMPS_DIR', dir);
  fetchMock = vi.fn(gadmHost);
  vi.stubGlobal('fetch', fetchMock);
  ledger.recorded.clear();
  ledger.closed = [];
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

describe('the GADM copy the loader loads (#2075)', () => {
  it('takes the copy in DUMPS_DIR whose sha256 is recorded, asking GADM\'s host nothing', async () => {
    writeFileSync(join(dir, GADM_FILE), ZIP);
    ledger.recorded.set(GADM_FILE, sha256(ZIP));

    expect(await gadmCopyPath(new AbortController().signal)).toBe(join(dir, GADM_FILE));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(ledger.closed).toEqual([]);
  });

  it('fetches the copy where it is missing, records its sha256 on the ledger and answers its path', async () => {
    const said: string[] = [];
    const path = await gadmCopyPath(new AbortController().signal, line => said.push(line));

    expect(path).toBe(join(dir, GADM_FILE));
    expect(readFileSync(path).equals(ZIP)).toBe(true);
    expect(ledger.closed).toEqual([expect.objectContaining({ status: 'success', checksumActual: sha256(ZIP) })]);
    expect(said.at(-1)).toBe(`Fetched and verified ${GADM_FILE}`);
  });

  it('refuses to load without a dumps directory, where no copy can be kept', async () => {
    vi.stubEnv('DUMPS_DIR', '');
    await expect(gadmCopyPath(new AbortController().signal)).rejects.toThrow(/World boundaries, GADM 4\.1 is read from a local copy, and DUMPS_DIR is not set/);
  });
});
