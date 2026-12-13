import { createHash } from 'node:crypto';
import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DumpFile } from '../catalog.js';

/**
 * The item redirects build on a cut of the real tables (#2077): Wikidata's
 * `redirect` and `page` dumps of 2026-12-01, cut to the redirects to the four
 * places of the Wikidata cut and the pages those redirects are
 * (`cuts/README.md`). The real reader reads both, gzip and checksum included;
 * only the host's run status, which names the page table's file, is stood in.
 * Each redirect page is an item merged into one of the four, and the build
 * keeps it with the item it now points to.
 */

const CUTS = join(import.meta.dirname, '..', 'cuts', 'wikidata');
const DATE = '20261201';

/** The directory the build reads its copies from: never the committed cuts, since a read that fails deletes its copy. */
let dumpsDir = '';

async function cutFile(table: string): Promise<DumpFile> {
  const fileName = `wikidatawiki-${DATE}-${table}.sql.gz`;
  const bytes = await readFile(join(dumpsDir, fileName));
  return {
    key: 'wikidata-redirects', fileName, url: `https://dumps.wikimedia.org/wikidatawiki/${DATE}/${fileName}`, date: '2026-12-01',
    checksum: { kind: 'sha256', value: createHash('sha256').update(bytes).digest('hex') }, expectedBytes: bytes.length,
    compression: 'gzip',
  };
}

vi.mock('../catalog.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../catalog.js')>(),
  wikipediaTableFile: vi.fn(async (_read: unknown, _key: unknown, _wiki: string, _dir: string, _job: string, table: string) =>
    cutFile(table)),
}));

const { pool } = await import('../../../db/index.js');
const { buildWikidataRedirects } = await import('./redirectBuild.js');

async function clear(): Promise<void> {
  await pool.query('TRUNCATE wikidata_redirect_builds, wikidata_redirects');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'wikidata-redirects'");
}

beforeAll(async () => {
  await clear();
  dumpsDir = await mkdtemp(join(tmpdir(), 'wikidata-redirects-cut-'));
  for (const table of ['redirect', 'page']) {
    await copyFile(join(CUTS, `wikidatawiki-${DATE}-${table}.sql.gz`), join(dumpsDir, `wikidatawiki-${DATE}-${table}.sql.gz`));
  }
});

afterAll(async () => {
  await clear();
  await rm(dumpsDir, { recursive: true, force: true });
  await pool.end();
});

describe('buildWikidataRedirects on a cut of the real tables (#2077)', () => {
  it('keeps the redirects the expected rows name, and swaps them in', async () => {
    const buildId = (await pool.query<{ id: number }>(
      `INSERT INTO dump_builds (dump, mode, status) VALUES ('wikidata-redirects', 'local', 'running') RETURNING id`,
    )).rows[0].id;
    const result = await buildWikidataRedirects(await cutFile('redirect'),
      { buildId, dumpsDir, held: true, signal: new AbortController().signal, onPhase: () => undefined });

    const expected = JSON.parse(await readFile(join(CUTS, '..', 'wikidata-redirects.expected.json'), 'utf8'));
    expect((await pool.query('SELECT source, target FROM wikidata_redirects ORDER BY source')).rows).toEqual(expected.redirects);
    expect(result.summary).toMatch(expected.summary);
  });
});
