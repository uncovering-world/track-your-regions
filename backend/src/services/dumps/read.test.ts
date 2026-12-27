import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { DumpFile } from './catalog.js';
import { hostFailure, openStream } from './fetch.js';
import { countLines, CutDownload, holdVerifiedCopy, isDamagedRead, readDump, readStreams, sizeWords, type DumpConsumer } from './read.js';
import { ScopeReader } from './wikidata/scopeReader.js';
import { storedZip } from './zipEntries.fixtures.js';

/**
 * The pipeline's reading and verifying (ADR-0101 decision 4), against a local
 * HTTP server that answers ranges the way the dump hosts do: a verified file
 * reaches its consumer's commit, and a wrong checksum, a cut stream or a short
 * file reaches its abort instead.
 */

const LINES = Array.from({ length: 2500 }, (_, i) => `{"id":"Q${i + 1}","labels":{}}`);
const TEXT = `${LINES.join('\n')}\n`;
const GZ = gzipSync(Buffer.from(TEXT));
const BZ2 = execFileSync('/usr/bin/bzip2', ['-c'], { input: Buffer.from(TEXT) });
// eslint-disable-next-line sonarjs/hashing -- the host publishes sha1 sums; this checks integrity, not security
const sha1 = (bytes: Buffer) => createHash('sha1').update(bytes).digest('hex');
// eslint-disable-next-line sonarjs/hashing -- the planet's host publishes md5 sums; this checks integrity, not security
const md5 = (bytes: Buffer) => createHash('md5').update(bytes).digest('hex');
/** A binary file a tool reads whole, with no line in it: the planet's PBF, in miniature. */
const PBF = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7) % 256));
/** GADM's GeoPackage zip, in miniature: a zip that lists a GeoPackage. */
const GADM_ZIP = storedZip([['gadm_410.gpkg', PBF]]);
/** UNESCO's export of the list, in miniature. */
const WHC001 = JSON.stringify([{ id_no: '208', name_en: 'Bamiyan Valley' }]);
const sha256 = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

const files = new Map<string, Buffer>([
  ['/whole.json.gz', GZ],
  ['/cut.json.gz', GZ.subarray(0, Math.floor(GZ.length / 2))],
  ['/whole.bz2', BZ2],
  ['/cut.bz2', BZ2.subarray(0, Math.floor(BZ2.length / 2))],
  ['/unsized.json.gz', GZ],
  ['/planet-261012.osm.pbf', PBF],
  ['/dewiki-20261101-page.sql.gz', GZ],
  ['/gadm-20220716-gadm_410-gpkg.zip', GADM_ZIP],
  ['/gadm-20220717-gadm_410-gpkg.zip', Buffer.from('<html><body>Service temporarily unavailable</body></html>')],
  ['/unesco-20261208-whc001.json', Buffer.from(WHC001)],
  ['/unesco-20261209-whc001.json', Buffer.from('{"error_code":"ODSQLError"}')],
]);
/** Two bzip2 streams end to end, as a multistream dump is written. */
const STREAMS = ['one\nпервый\n', 'two\n'].map(text => execFileSync('/usr/bin/bzip2', ['-c'], { input: Buffer.from(text) }));
files.set('/multistream.xml.bz2', Buffer.concat(STREAMS));
/** Every request the host was sent, with the range it asked for. */
const asked: string[] = [];
/** How many more requests of a file the host cuts halfway through (#2419), as dumps.wikimedia.org closed long downloads on 2026-11-10. */
const severing = new Map<string, number>();
/** Files whose size the host does not answer, as a HEAD with no Content-Length. */
const unsized = new Set(['/unsized.json.gz']);

let server: Server;
let base = '';
const ranges: string[] = [];

beforeAll(async () => {
  server = createServer((req, res) => {
    asked.push([req.method, req.url, req.headers.range].filter(Boolean).join(' '));
    const body = files.get(req.url ?? '');
    if (!body) { res.statusCode = 404; res.end(); return; }
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
    if (range) {
      ranges.push(req.headers.range!);
      const from = Number(range[1]);
      const to = range[2] ? Math.min(Number(range[2]), body.length - 1) : body.length - 1;
      if (from >= body.length) {
        res.writeHead(416, { 'Content-Range': `bytes */${body.length}` });
        res.end();
        return;
      }
      res.writeHead(206, { 'Content-Length': to - from + 1, 'Content-Range': `bytes ${from}-${to}/${body.length}` });
      const cuts = severing.get(req.url ?? '') ?? 0;
      if (req.method !== 'HEAD' && cuts > 0) {
        severing.set(req.url!, cuts - 1);
        // Half of what was asked, then the connection closed with no end: undici's `terminated`.
        res.write(body.subarray(from, from + Math.floor((to - from + 1) / 2)), () => res.socket?.destroy());
        return;
      }
      res.end(req.method === 'HEAD' ? undefined : body.subarray(from, to + 1));
      return;
    }
    if (req.method === 'HEAD' && unsized.has(req.url ?? '')) {
      res.writeHead(200);
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});

afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

const file = (path: string, over: Partial<DumpFile> = {}): DumpFile => ({
  key: 'enwiki-page-props', fileName: path.slice(1), url: `${base}${path}`, date: '2026-10-07',
  checksum: null, expectedBytes: null, compression: path.endsWith('.bz2') ? 'bzip2' : 'gzip', ...over,
});

function recording(): DumpConsumer & { kept: string[]; outcome: string } {
  const seen: string[] = [];
  const consumer = {
    kept: [] as string[], outcome: 'open',
    line: (text: string) => { seen.push(text); },
    commit: async () => { consumer.kept = seen; consumer.outcome = 'committed'; },
    abort: async () => { consumer.outcome = 'aborted'; },
  };
  return consumer;
}

const signal = () => new AbortController().signal;

describe('reading a dump through the pipeline', () => {
  it('commits every line of a gzip file whose sha1 is the published one', async () => {
    const consumer = recording();
    const result = await readDump(file('/whole.json.gz', { checksum: { kind: 'sha1', value: sha1(GZ) }, expectedBytes: GZ.length }), consumer, { signal: signal() });
    expect(result).toEqual({ bytes: GZ.length, lines: LINES.length, checksumActual: sha1(GZ) });
    expect(consumer.outcome).toBe('committed');
    expect(consumer.kept).toEqual(LINES);
  });

  it('aborts a file whose sha1 is not the published one, whatever it read', async () => {
    const consumer = recording();
    await expect(readDump(file('/whole.json.gz', { checksum: { kind: 'sha1', value: '0'.repeat(40) } }), consumer, { signal: signal() }))
      .rejects.toThrow(/is not the published/);
    expect(consumer.outcome).toBe('aborted');
  });

  it('verifies a bzip2 file with no published checksum by its size and a clean end of stream', async () => {
    const consumer = recording();
    const result = await readDump(file('/whole.bz2', { expectedBytes: BZ2.length }), consumer, { signal: signal() });
    expect(result.lines).toBe(LINES.length);
    expect(consumer.outcome).toBe('committed');
  });

  it('hands a consumer that splits lines itself the text in pieces that end at a line end', async () => {
    for (const path of ['/whole.json.gz', '/whole.bz2']) {
      const consumer = recording();
      const pieces: Buffer[] = [];
      let taken = 0;
      const chunked = {
        ...consumer,
        line: () => { throw new Error('a chunk consumer is never handed a line'); },
        chunk: async (text: Uint8Array) => {
          expect(text.at(-1)).toBe(10);
          pieces.push(Buffer.from(text));
          taken += Buffer.from(text).toString().split('\n').length - 1;
        },
        lineCount: () => taken,
      };
      const result = await readDump(file(path, { expectedBytes: path.endsWith('.bz2') ? BZ2.length : GZ.length }), chunked, { signal: signal() });
      expect(Buffer.concat(pieces).toString()).toBe(TEXT);
      expect(result.lines).toBe(LINES.length);
      expect(consumer.outcome).toBe('committed');
    }
  });

  it('cuts the same numbered pieces on a fixed grid whatever sizes the decoder hands over (#1493)', async () => {
    const piecesOf = async (path: string) => {
      const pieces: Array<{ piece: number; text: string }> = [];
      const consumer = {
        ...recording(),
        chunk: async (text: Uint8Array, piece: number) => { pieces.push({ piece, text: Buffer.from(text).toString() }); },
        lineCount: () => 0,
      };
      await readDump(file(path), consumer, { signal: signal(), pieceBytes: 10_000 });
      return pieces;
    };
    const gz = await piecesOf('/whole.json.gz');
    expect(await piecesOf('/whole.bz2')).toEqual(gz);
    expect(gz.map(p => p.piece)).toEqual(gz.map((_, index) => index));
    expect(gz.map(p => p.text).join('')).toBe(TEXT);
    let start = 0;
    for (const { piece, text } of gz.slice(0, -1)) {
      const end = start + text.length;
      // Each piece ends at the first line end at or past its grid point.
      expect(text.endsWith('\n')).toBe(true);
      expect(end).toBeGreaterThanOrEqual((piece + 1) * 10_000);
      expect(TEXT.lastIndexOf('\n', end - 2) + 1).toBeLessThan((piece + 1) * 10_000);
      start = end;
    }
  });

  it("counts the lines a consumer in worker threads took once they have all answered", async () => {
    // Pieces still in flight when the read ends are counted by the commit's wait, not before it.
    const reader = new ScopeReader(2);
    const result = await readDump(file('/whole.json.gz', { expectedBytes: GZ.length }), reader, { signal: signal() });
    expect(result.lines).toBe(LINES.length);
  });

  it("rejects with the consumer's own error when it throws mid-file, and the process keeps running", async () => {
    // Stopping the decoder after the line loop has left must not reach the
    // line reader as an unhandled 'error' event: that ended the whole backend
    // and lost the error that stopped the build (a NUL the database refused).
    for (const path of ['/whole.json.gz', '/whole.bz2']) {
      const consumer = recording();
      let seen = 0;
      const failing = { ...consumer, line: () => { seen += 1; if (seen === 1200) throw new Error('the database refused a row'); } };
      await expect(readDump(file(path), failing, { signal: signal() })).rejects.toThrow('the database refused a row');
      expect(consumer.outcome).toBe('aborted');
      const failingChunks = { ...consumer, chunk: async () => { throw new Error('a worker refused the piece'); }, lineCount: () => 0 };
      await expect(readDump(file(path), failingChunks, { signal: signal() })).rejects.toThrow('a worker refused the piece');
    }
    // An 'error' emitted after the rejection surfaces on a later tick.
    await new Promise(resolve => setTimeout(resolve, 50));
  });

  it('aborts a stream cut short, which a line reader alone would read as a clean end', async () => {
    for (const path of ['/cut.json.gz', '/cut.bz2']) {
      const consumer = recording();
      await expect(readDump(file(path), consumer, { signal: signal() })).rejects.toThrow();
      expect(consumer.outcome).toBe('aborted');
    }
  });

  it("aborts a file shorter than the host's size", async () => {
    const consumer = recording();
    await expect(readDump(file('/whole.bz2', { expectedBytes: BZ2.length + 1 }), consumer, { signal: signal() }))
      .rejects.toThrow(/bytes of the host's/);
    expect(consumer.outcome).toBe('aborted');
  });

  it('resumes a local copy from where it stopped, then reads it from disk', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dumps-'));
    try {
      writeFileSync(join(dir, 'whole.json.gz'), GZ.subarray(0, 100));
      ranges.length = 0;
      const result = await readDump(
        file('/whole.json.gz', { checksum: { kind: 'sha1', value: sha1(GZ) }, expectedBytes: GZ.length }),
        countLines(), { signal: signal(), dumpsDir: dir },
      );
      // A file this small is one range: the rest of it, over one connection.
      expect(ranges).toEqual([`bytes=100-${GZ.length - 1}`]);
      expect(result.lines).toBe(LINES.length);
      expect(readFileSync(join(dir, 'whole.json.gz')).equals(GZ)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resumes a table the host cut mid-download from the offset it saved, and says how much is on disk (#2419)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dumps-'));
    try {
      const table = file('/dewiki-20261101-page.sql.gz', { checksum: { kind: 'sha1', value: sha1(GZ) }, expectedBytes: GZ.length });
      severing.set('/dewiki-20261101-page.sql.gz', 1);
      ranges.length = 0;
      const consumer = recording();
      const cut = await readDump(table, consumer, { signal: signal(), dumpsDir: dir }).catch((error: unknown) => error);
      expect(cut).toBeInstanceOf(CutDownload);
      const half = Math.floor(GZ.length / 2);
      expect(cut).toMatchObject({ failure: 'closed', local: true, held: half });
      expect((cut as Error).message)
        .toBe(`The connection to ${new URL(base).host} was closed after ${sizeWords(half)} of ${sizeWords(GZ.length)} of dewiki-20261101-page.sql.gz`);
      expect(consumer.outcome).toBe('aborted');

      // The retry asks the host only for what the copy lacks, and reads the whole file from disk.
      const result = await readDump(table, countLines(), { signal: signal(), dumpsDir: dir });
      expect(ranges).toEqual([`bytes=0-${GZ.length - 1}`, `bytes=${half}-${GZ.length - 1}`]);
      expect(result.lines).toBe(LINES.length);
      expect(readFileSync(join(dir, 'dewiki-20261101-page.sql.gz')).equals(GZ)).toBe(true);
    } finally {
      severing.clear();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("retires an edition's older table once a build has verified its newer one (#2419)", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dumps-'));
    try {
      writeFileSync(join(dir, 'dewiki-20261001-page.sql.gz'), 'older');
      writeFileSync(join(dir, 'frwiki-20261001-page.sql.gz'), 'another edition');
      const notes: string[] = [];
      await readDump(
        file('/dewiki-20261101-page.sql.gz', { key: 'wikipedia-redirects', checksum: { kind: 'sha1', value: sha1(GZ) }, expectedBytes: GZ.length }),
        countLines(), { signal: signal(), dumpsDir: dir, onNote: note => notes.push(note) },
      );
      expect(existsSync(join(dir, 'dewiki-20261001-page.sql.gz'))).toBe(false);
      expect(existsSync(join(dir, 'frwiki-20261001-page.sql.gz'))).toBe(true);
      expect(notes).toEqual(['removed the older dewiki-20261001-page.sql.gz']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("reads a lost database connection of the consumer's as the consumer's, never as the host's cut (#2419)", async () => {
    const lost = Object.assign(new Error('Connection terminated unexpectedly'), { code: 'ECONNRESET' });
    const consumer = { ...recording(), line: () => { throw lost; } };
    await expect(readDump(file('/whole.json.gz'), consumer, { signal: signal() })).rejects.toBe(lost);
  });

  it('reads a file already whole on disk without asking the host for a byte of it (#2419)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dumps-'));
    try {
      writeFileSync(join(dir, 'dewiki-20261101-page.sql.gz'), GZ);
      ranges.length = 0;
      const result = await readDump(
        file('/dewiki-20261101-page.sql.gz', { checksum: { kind: 'sha1', value: sha1(GZ) }, expectedBytes: GZ.length }),
        countLines(), { signal: signal(), dumpsDir: dir },
      );
      expect(ranges).toEqual([]);
      expect(result.lines).toBe(LINES.length);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('removes the older copy of the same dump once the newer one is verified, and tells the build (#1456)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dumps-'));
    try {
      writeFileSync(join(dir, 'enwiki-20260928-page_props.sql.gz'), 'older');
      writeFileSync(join(dir, 'wikidata-20260928-all.json.gz'), 'another dump');
      const notes: string[] = [];
      await readDump(
        file('/whole.json.gz', { fileName: 'enwiki-20261005-page_props.sql.gz', checksum: { kind: 'sha1', value: sha1(GZ) }, expectedBytes: GZ.length }),
        countLines(), { signal: signal(), dumpsDir: dir, onNote: note => notes.push(note) },
      );
      expect(existsSync(join(dir, 'enwiki-20260928-page_props.sql.gz'))).toBe(false);
      expect(existsSync(join(dir, 'wikidata-20260928-all.json.gz'))).toBe(true);
      expect(existsSync(join(dir, 'enwiki-20261005-page_props.sql.gz'))).toBe(true);
      expect(notes).toEqual(['removed the older enwiki-20260928-page_props.sql.gz']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps the earlier months of the pageview counts, which are not copies of one another', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dumps-'));
    try {
      writeFileSync(join(dir, 'pageviews-202608-user.bz2'), 'August');
      await readDump(
        file('/whole.bz2', { key: 'pageviews-user', fileName: 'pageviews-202609-user.bz2', expectedBytes: BZ2.length }),
        countLines(), { signal: signal(), dumpsDir: dir },
      );
      expect(existsSync(join(dir, 'pageviews-202608-user.bz2'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps the older copy when the newer one fails verification', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dumps-'));
    try {
      writeFileSync(join(dir, 'enwiki-20260928-page_props.sql.gz'), 'older');
      await expect(readDump(
        file('/whole.json.gz', { fileName: 'enwiki-20261005-page_props.sql.gz', checksum: { kind: 'sha1', value: 'b'.repeat(40) }, expectedBytes: GZ.length }),
        countLines(), { signal: signal(), dumpsDir: dir },
      )).rejects.toThrow();
      expect(existsSync(join(dir, 'enwiki-20260928-page_props.sql.gz'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a file name that is more than one plain path segment for the local copy', async () => {
    await expect(readDump(file('/whole.json.gz', { fileName: '../escape.gz' }), countLines(), { signal: signal(), dumpsDir: tmpdir() }))
      .rejects.toThrow(/one plain segment/);
  });

  it('reads a local copy already at full size when the host names no size, and lets the checksum decide', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dumps-'));
    try {
      writeFileSync(join(dir, 'unsized.json.gz'), GZ);
      ranges.length = 0;
      const consumer = recording();
      const result = await readDump(
        file('/unsized.json.gz', { checksum: { kind: 'sha1', value: sha1(GZ) } }), consumer, { signal: signal(), dumpsDir: dir },
      );
      expect(ranges).toEqual([`bytes=${GZ.length}-`]);
      expect(result.lines).toBe(LINES.length);
      expect(consumer.outcome).toBe('committed');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('aborts the consumer when the host refuses the file before a byte is read', async () => {
    const consumer = recording();
    await expect(readDump(file('/missing.json.gz'), consumer, { signal: signal() })).rejects.toThrow(/answered 404/);
    expect(consumer.outcome).toBe('aborted');
  });

  it('deletes a local copy at full size that is not the host\'s file, so the next build downloads it again', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dumps-'));
    try {
      const damaged = Buffer.from(GZ);
      damaged[damaged.length - 20] ^= 0xff;
      writeFileSync(join(dir, 'whole.json.gz'), damaged);
      const consumer = recording();
      await expect(readDump(
        file('/whole.json.gz', { checksum: { kind: 'sha1', value: sha1(GZ) }, expectedBytes: GZ.length }),
        consumer, { signal: signal(), dumpsDir: dir },
      )).rejects.toThrow(/local copy was deleted/);
      expect(consumer.outcome).toBe('aborted');
      expect(existsSync(join(dir, 'whole.json.gz'))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('holding a binary file a tool reads whole (ADR-0134)', () => {
  const planet = (over: Partial<DumpFile> = {}) => file('/planet-261012.osm.pbf', {
    key: 'osm-planet', checksum: { kind: 'md5', value: md5(PBF) }, expectedBytes: PBF.length, compression: 'none', ...over,
  });

  it('downloads the local copy, verifies its md5 from disk and answers its path', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dumps-'));
    try {
      writeFileSync(join(dir, 'planet-261012.osm.pbf'), PBF.subarray(0, 1000));
      const held = await holdVerifiedCopy(planet(), { signal: signal(), dumpsDir: dir });
      expect(held).toEqual({ bytes: PBF.length, lines: 0, checksumActual: md5(PBF), path: join(dir, 'planet-261012.osm.pbf') });
      expect(readFileSync(held.path).equals(PBF)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('removes the older planet once the newer one is verified', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dumps-'));
    try {
      writeFileSync(join(dir, 'planet-261005.osm.pbf'), 'older');
      const notes: string[] = [];
      await holdVerifiedCopy(planet(), { signal: signal(), dumpsDir: dir, onNote: note => notes.push(note) });
      expect(existsSync(join(dir, 'planet-261005.osm.pbf'))).toBe(false);
      expect(notes).toEqual(['removed the older planet-261005.osm.pbf']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('deletes a copy whose md5 is not the published one, so the next build downloads it again', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dumps-'));
    try {
      await expect(holdVerifiedCopy(planet({ checksum: { kind: 'md5', value: 'f'.repeat(32) } }), { signal: signal(), dumpsDir: dir }))
        .rejects.toThrow(/md5 .* is not the published f{32}; the local copy was deleted/);
      expect(existsSync(join(dir, 'planet-261012.osm.pbf'))).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('needs a local copy, since a tool cannot read the host\'s stream', async () => {
    await expect(holdVerifiedCopy(planet(), { signal: signal() })).rejects.toThrow(/needs a local copy \(DUMPS_DIR is not set\)/);
  });

  it('is never read by lines, and a text dump is never held whole', async () => {
    const consumer = recording();
    await expect(readDump(planet(), consumer, { signal: signal() })).rejects.toThrow(/read whole by a tool, not by lines/);
    expect(consumer.outcome).not.toBe('committed');
    await expect(holdVerifiedCopy(file('/whole.json.gz'), { signal: signal() })).rejects.toThrow(/read by lines, through readDump/);
  });
});

describe('a file whose host publishes no checksum, held to the sha256 its first download recorded (#2075)', () => {
  const gadm = (over: Partial<DumpFile> = {}) => file('/gadm-20220716-gadm_410-gpkg.zip', { key: 'gadm', date: '2022-07-16', compression: 'none', ...over });
  const whc001 = (path = '/unesco-20261208-whc001.json', over: Partial<DumpFile> = {}) =>
    file(path, { key: 'unesco-whc001', date: '2026-12-08', compression: 'none', ...over });
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'dumps-'));
    asked.length = 0;
  });
  afterEach(() => {
    severing.clear();
    rmSync(dir, { recursive: true, force: true });
  });

  it('answers the sha256 of a first download, which the ledger records', async () => {
    const held = await holdVerifiedCopy(gadm(), { signal: signal(), dumpsDir: dir });
    expect(held.checksumActual).toBe(sha256(GADM_ZIP));
    expect(readFileSync(held.path).equals(GADM_ZIP)).toBe(true);
  });

  it('refuses a download whose bytes are not the recorded sha256, and deletes it', async () => {
    await expect(holdVerifiedCopy(gadm({ checksum: { kind: 'sha256', value: 'f'.repeat(64) } }), { signal: signal(), dumpsDir: dir }))
      .rejects.toThrow(/sha256 [0-9a-f]{64} is not the one its first download recorded, f{64}; the local copy was deleted/);
    expect(existsSync(join(dir, 'gadm-20220716-gadm_410-gpkg.zip'))).toBe(false);
  });

  it('reads a copy that has a recorded sha256 in place, asking the host nothing', async () => {
    writeFileSync(join(dir, 'gadm-20220716-gadm_410-gpkg.zip'), GADM_ZIP);
    const held = await holdVerifiedCopy(gadm({ checksum: { kind: 'sha256', value: sha256(GADM_ZIP) } }), { signal: signal(), dumpsDir: dir });
    expect(held.checksumActual).toBe(sha256(GADM_ZIP));
    expect(asked).toEqual([]);
  });

  it('refuses a copy in place that changed on disk since its sha256 was recorded', async () => {
    writeFileSync(join(dir, 'gadm-20220716-gadm_410-gpkg.zip'), GADM_ZIP.subarray(1));
    await expect(holdVerifiedCopy(gadm({ checksum: { kind: 'sha256', value: sha256(GADM_ZIP) } }), { signal: signal(), dumpsDir: dir }))
      .rejects.toThrow(/is not the one its first download recorded/);
    expect(asked).toEqual([]);
    expect(existsSync(join(dir, 'gadm-20220716-gadm_410-gpkg.zip'))).toBe(false);
  });

  it("resumes GADM's file where the host cut it, and records the sha256 of the whole", async () => {
    severing.set('/gadm-20220716-gadm_410-gpkg.zip', 1);
    const cut = await holdVerifiedCopy(gadm(), { signal: signal(), dumpsDir: dir }).catch((error: unknown) => error);
    expect(cut).toBeInstanceOf(CutDownload);
    const half = Math.floor(GADM_ZIP.length / 2);
    const held = await holdVerifiedCopy(gadm(), { signal: signal(), dumpsDir: dir });
    expect(asked.filter(line => line.startsWith('GET'))).toEqual([
      `GET /gadm-20220716-gadm_410-gpkg.zip bytes=0-${GADM_ZIP.length - 1}`,
      `GET /gadm-20220716-gadm_410-gpkg.zip bytes=${half}-${GADM_ZIP.length - 1}`,
    ]);
    expect(held.checksumActual).toBe(sha256(GADM_ZIP));
  });

  it("never takes an error page GADM's host answered with a 200 for its zip", async () => {
    await expect(holdVerifiedCopy(gadm({ url: `${base}/gadm-20220717-gadm_410-gpkg.zip` }), { signal: signal(), dumpsDir: dir }))
      .rejects.toThrow(/is not the file: it does not start as a zip does; the local copy was deleted/);
    expect(existsSync(join(dir, 'gadm-20220716-gadm_410-gpkg.zip'))).toBe(false);
  });

  it("takes UNESCO's export whole from its first byte, asking for no size and resuming no range", async () => {
    writeFileSync(join(dir, 'unesco-20261208-whc001.json.part'), 'half of an earlier answer');
    const held = await holdVerifiedCopy(whc001(), { signal: signal(), dumpsDir: dir });
    expect(asked).toEqual(['GET /unesco-20261208-whc001.json']);
    expect(held.checksumActual).toBe(sha256(WHC001));
    expect(readFileSync(held.path, 'utf8')).toBe(WHC001);
    expect(existsSync(join(dir, 'unesco-20261208-whc001.json.part'))).toBe(false);
  });

  it('never takes an error the portal answered with a 200 for the export', async () => {
    await expect(holdVerifiedCopy(whc001('/unesco-20261209-whc001.json', { date: '2026-12-09' }), { signal: signal(), dumpsDir: dir }))
      .rejects.toThrow(/is not the file: it holds object, not the list's array of records; the local copy was deleted/);
    expect(existsSync(join(dir, 'unesco-20261209-whc001.json'))).toBe(false);
  });
});

describe("the host's connection cap", () => {
  it('lets a build waiting for a slot be cancelled instead of queueing behind the reads holding them', async () => {
    const held = await Promise.all([1, 2, 3].map(() => openStream(`${base}/whole.json.gz`, signal())));
    try {
      const controller = new AbortController();
      const waiting = openStream(`${base}/whole.json.gz`, controller.signal);
      controller.abort(new Error('Cancelled while waiting'));
      await expect(waiting).rejects.toThrow(/Cancelled while waiting/);
    } finally {
      for (const stream of held) stream.destroy();
    }
  });
});

describe('reading some streams of a file of many (ADR-0336)', () => {
  const multistream = file.bind(null, '/multistream.xml.bz2');
  const [first, second] = STREAMS.map(({ length }) => length);

  it('reads one stream by its bytes, and streams end to end as one text', async () => {
    expect(await readStreams(multistream(), first, first + second - 1, signal())).toBe('two\n');
    expect(asked.at(-1)).toBe(`GET /multistream.xml.bz2 bytes=${first}-${first + second - 1}`);
    expect(await readStreams(multistream(), 0, first + second - 1, signal())).toBe('one\nпервый\ntwo\n');
  });

  it('refuses a stream that does not end where it was said to, or start there', async () => {
    const short = await readStreams(multistream(), 0, first - 2, signal()).catch((error: unknown) => error);
    expect(isDamagedRead(short)).toBe(true);
    expect((short as Error).message).toContain('multistream.xml.bz2 from byte 0: bzip2 failed');
    expect(isDamagedRead(await readStreams(multistream(), 3, first - 1, signal()).catch((error: unknown) => error))).toBe(true);
  });

  it('says the network cut a range that came short, and never reads the half that came', async () => {
    severing.set('/multistream.xml.bz2', 1);
    expect(hostFailure(await readStreams(multistream(), 0, first - 1, signal()).catch((error: unknown) => error))).toBe('closed');
    // The host's file ends before the range does.
    expect(hostFailure(await readStreams(multistream(), first, first + second + 9, signal()).catch((error: unknown) => error))).toBe('closed');
  });
});
