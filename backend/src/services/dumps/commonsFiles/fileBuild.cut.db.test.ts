import { copyFile, mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DumpFile } from '../catalog.js';

/**
 * The build of what Commons says of its pictures on a cut of the real search
 * index (#2077): the first file of the run of 2026-12-20, cut to eight pages
 * (`cuts/README.md`). The real reader reads it, bzip2 included; what the host
 * lists and what is looked for are stood in.
 */

const CUTS = join(import.meta.dirname, '..', 'cuts');
const PART = 'commonswiki_file-20261220-00000.json.bz2';

/** The directory the build reads its copy from: never the committed cuts, since the build deletes what it read. */
let dumpsDir = '';

const part = async (): Promise<DumpFile> => ({
  key: 'commons-files', fileName: PART, url: `https://dumps.wikimedia.org/other/${PART}`, date: '2026-12-20', checksum: null,
  expectedBytes: (await stat(join(dumpsDir, PART))).size, compression: 'bzip2',
});

vi.mock('../catalog.js', async importOriginal => ({
  ...await importOriginal<typeof import('../catalog.js')>(),
  searchIndexRuns: vi.fn(async () => ['20261220']),
  searchIndexParts: vi.fn(async () => [await part()]),
}));
vi.mock('./sought.js', () => ({
  whatIsSought: async () => ({
    categories: ['St Lazarus Cathedral, Larnaca'],
    // The New Synagogue in Berlin.
    items: ['Q246474'],
    // The Station of Ibrahim in Mecca.
    points: [{ ref: 'place/8884', lon: 39.82633, lat: 21.42262 }],
  }),
}));

const { pool } = await import('../../../db/index.js');
const { buildFiles } = await import('./fileBuild.js');

async function clear(): Promise<void> {
  await pool.query('TRUNCATE commons_files, commons_files_sought, commons_files_builds, commons_files_parts, commons_sought_staging, commons_files_staging');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'commons-files'");
}

beforeAll(async () => {
  await clear();
  dumpsDir = await mkdtemp(join(tmpdir(), 'commons-files-cut-'));
  await copyFile(join(CUTS, 'commons', PART), join(dumpsDir, PART));
});

afterAll(async () => {
  await clear();
  await rm(dumpsDir, { recursive: true, force: true });
  await pool.end();
});

describe('buildFiles on a cut of the real index (#2077)', () => {
  it('keeps the pictures the expected rows name, and leaves no file behind', async () => {
    const { rows: [{ id: buildId }] } = await pool.query<{ id: number }>(
      "INSERT INTO dump_builds (dump, mode, status) VALUES ('commons-files', 'local', 'running') RETURNING id",
    );
    await buildFiles(await part(), { buildId, dumpsDir, held: true, signal: new AbortController().signal, onPhase: () => undefined });
    const { rows } = await pool.query(
      `SELECT title, kept_for, categories, ST_Y(point) AS lat, ST_X(point) AS lon, depicts, mime, width, height, bytes::int AS bytes, licences, copyright_status
         FROM commons_files ORDER BY title COLLATE "C"`,
    );
    expect(rows).toEqual(JSON.parse(await readFile(join(CUTS, 'commons-files.expected.json'), 'utf8')));
    expect(await readdir(dumpsDir)).toEqual([]);
  });
});
