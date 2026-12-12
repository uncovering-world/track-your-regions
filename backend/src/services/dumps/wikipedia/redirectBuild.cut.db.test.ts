import { createHash } from 'node:crypto';
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DumpFile } from '../catalog.js';

/**
 * The redirects build on a cut of the real tables (#2077): the 2026-12-01
 * `redirect` and `page` dumps of English and German Wikipedia, cut to the
 * redirects to Wanderer above the Sea of Fog (Q311243) and the pages they and
 * the two articles are (`cuts/README.md`). The real reader reads them, gzip and
 * checksum included; only the host's run status, which names each edition's
 * file, is stood in. The year readership keeps counts English and German
 * Wikipedia, so those are the editions read. English Wikipedia's nine
 * redirects to the painting, *Wanderer above the Sea of Fog* among them, and
 * German Wikipedia's two, are kept.
 */

const CUTS = join(import.meta.dirname, '..', 'cuts', 'wikipedia');
const DATE = '20261201';
const ITEM = 'Q311243';
const MONTH = '2001-01-01';

/** The directory the build reads its copies from: never the committed cuts, since a read that fails deletes its copy. */
let dumpsDir = '';

async function cutFile(wiki: string, table: string): Promise<DumpFile> {
  const fileName = `${wiki}-${DATE}-${table}.sql.gz`;
  const bytes = await readFile(join(dumpsDir, fileName));
  return {
    key: 'wikipedia-redirects', fileName, url: `https://dumps.wikimedia.org/${wiki}/${DATE}/${fileName}`, date: '2026-12-01',
    checksum: { kind: 'sha256', value: createHash('sha256').update(bytes).digest('hex') }, expectedBytes: bytes.length,
    compression: 'gzip',
  };
}

vi.mock('../catalog.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../catalog.js')>(),
  wikipediaTableFile: vi.fn(async (_read: unknown, _key: unknown, wiki: string, _dir: string, _job: string, table: string) =>
    cutFile(wiki, table)),
}));

const { pool } = await import('../../../db/index.js');
const { buildRedirects } = await import('./redirectBuild.js');

async function clear(): Promise<void> {
  await pool.query('TRUNCATE wikipedia_redirect_builds, wikipedia_redirects');
  await pool.query('DELETE FROM readership_month_files WHERE month = $1', [MONTH]);
  await pool.query('DELETE FROM wikidata_sitelinks WHERE id = $1', [ITEM]);
  await pool.query("DELETE FROM dump_builds WHERE dump = 'wikipedia-redirects' OR file_name = 'redirect-cut-year'");
}

beforeAll(async () => {
  await clear();
  dumpsDir = await mkdtemp(join(tmpdir(), 'wikipedia-cut-'));
  for (const wiki of ['enwiki', 'dewiki']) {
    for (const table of ['redirect', 'page']) {
      await copyFile(join(CUTS, `${wiki}-${DATE}-${table}.sql.gz`), join(dumpsDir, `${wiki}-${DATE}-${table}.sql.gz`));
    }
  }
  await pool.query(`INSERT INTO wikidata_sitelinks (id, site, title) VALUES ($1, 'enwiki', 'Wanderer Above the Sea of Fog'),
                    ($1, 'dewiki', 'Der Wanderer über dem Nebelmeer')`, [ITEM]);
  const year = (await pool.query<{ id: number }>(
    `INSERT INTO dump_builds (dump, mode, status, file_name) VALUES ('pageviews-user', 'local', 'success', 'redirect-cut-year') RETURNING id`,
  )).rows[0].id;
  await pool.query(
    `INSERT INTO readership_month_files (month, file_name, build_id, lines, editions, kept)
     VALUES ($1, 'pageviews-200101-user.bz2', $2, 1, '{"enwiki": 900000000, "dewiki": 20000000}', 0)`,
    [MONTH, year],
  );
});

afterAll(async () => {
  await clear();
  await rm(dumpsDir, { recursive: true, force: true });
  await pool.end();
});

describe('buildRedirects on a cut of the real tables (#2077)', () => {
  it('keeps the redirects the expected rows name, and swaps them in', async () => {
    const buildId = (await pool.query<{ id: number }>(
      `INSERT INTO dump_builds (dump, mode, status) VALUES ('wikipedia-redirects', 'local', 'running') RETURNING id`,
    )).rows[0].id;
    const result = await buildRedirects(await cutFile('enwiki', 'redirect'),
      { buildId, dumpsDir, held: true, signal: new AbortController().signal, onPhase: () => undefined });

    const expected = JSON.parse(await readFile(join(CUTS, '..', 'wikipedia-redirects.expected.json'), 'utf8'));
    expect((await pool.query('SELECT site, title, target FROM wikipedia_redirects ORDER BY site, title')).rows).toEqual(expected);
    expect(result.summary).toMatch(/kept 11 redirects .* in 2 editions \(English 9\), from the 2026-12-01 dumps/);
  });
});
