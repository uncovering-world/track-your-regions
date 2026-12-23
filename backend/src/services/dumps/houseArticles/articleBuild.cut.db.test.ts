import { spawnSync } from 'node:child_process';
import { copyFile, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DumpFile } from '../catalog.js';

/**
 * The build of the houses' articles on a cut of the real search index (#2077):
 * Luxembourgish Wikipedia's of 2026-12-20, cut to the castle of La Celle
 * Saint-Cloud, whose owner Jean-Pierre Pescatore it links, the castle of
 * Kockelscheuer and its Bonaventure Dutreux-Boch, those two men, and a redirect with a
 * line of its own (`cuts/README.md`). The real reader reads it, bzip2 included.
 * Every other edition is an empty file, and what the host lists and which
 * places are looked for are stood in.
 */

const CUTS = join(import.meta.dirname, '..', 'cuts');
const OF_LB = 'lbwiki_content-20261220-00000.json.bz2';
const CASTLES = ['Q2969538', 'Q13104962'];

/** The directory the build reads its copies from: never the committed cuts, since the build deletes what it read. */
let dumpsDir = '';

async function partOf(wiki: string): Promise<DumpFile> {
  const fileName = `${wiki}_content-20261220-00000.json.bz2`;
  return {
    key: 'wikipedia-articles', fileName, url: `https://dumps.wikimedia.org/other/${fileName}`, date: '2026-12-20', checksum: null,
    expectedBytes: (await stat(join(dumpsDir, fileName))).size, compression: 'bzip2',
  };
}

vi.mock('../catalog.js', async importOriginal => ({
  ...await importOriginal<typeof import('../catalog.js')>(),
  searchIndexRuns: vi.fn(async () => ['20261220']),
  searchIndexParts: vi.fn(async (_read: unknown, wiki: string) => [await partOf(wiki)]),
}));
vi.mock('../../sync/lifeHomes/pool.js', () => ({
  heldHomes: async () => new Map(),
  candidateHomes: async () => CASTLES.map(item => ({ item, titles: { lbwiki: item }, tomb: false, museum: false, statements: [] })),
}));

const { pool } = await import('../../../db/index.js');
const { buildArticles } = await import('./articleBuild.js');
const { HOUSE_EDITIONS } = await import('./editions.js');

async function clear(): Promise<void> {
  await pool.query('TRUNCATE house_articles, house_article_links, house_article_editions, house_article_parts, house_article_staging, house_title_staging');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'wikipedia-articles'");
}

beforeAll(async () => {
  await clear();
  dumpsDir = await mkdtemp(join(tmpdir(), 'house-articles-cut-'));
  const nothing = spawnSync('/usr/bin/bzip2', ['-c'], { input: '' }).stdout;
  for (const wiki of HOUSE_EDITIONS) await writeFile(join(dumpsDir, `${wiki}_content-20261220-00000.json.bz2`), nothing);
  await copyFile(join(CUTS, 'wikipedia', OF_LB), join(dumpsDir, OF_LB));
});

afterAll(async () => {
  await clear();
  await rm(dumpsDir, { recursive: true, force: true });
  await pool.end();
});

describe('buildArticles on a cut of the real index (#2077)', () => {
  it('keeps the articles and the linked items the expected rows name, and leaves no file behind', async () => {
    const { rows: [{ id: buildId }] } = await pool.query<{ id: number }>(
      "INSERT INTO dump_builds (dump, mode, status) VALUES ('wikipedia-articles', 'local', 'running') RETURNING id",
    );
    await buildArticles(await partOf('enwiki'), { buildId, dumpsDir, held: true, signal: new AbortController().signal, onPhase: () => undefined });

    const expected = JSON.parse(await readFile(join(CUTS, 'wikipedia-articles.expected.json'), 'utf8'));
    expect((await pool.query('SELECT item, wiki, title, revision::text AS revision FROM house_articles ORDER BY item')).rows).toEqual(expected.articles);
    const { rows: links } = await pool.query<{ title: string; item: string }>('SELECT title, item FROM house_article_links ORDER BY title');
    expect(links).toEqual(expect.arrayContaining(expected.links));
    const { rows: [castle] } = await pool.query("SELECT opening, further, links FROM house_articles WHERE item = 'Q2969538'");
    expect(castle.further).toContain('Pescatore');
    expect(castle.links).toContain('Jean-Pierre Pescatore');
    expect(castle.further.length).toBeLessThanOrEqual(4000);
    expect(await readdir(dumpsDir)).toEqual([]);
  });
});
