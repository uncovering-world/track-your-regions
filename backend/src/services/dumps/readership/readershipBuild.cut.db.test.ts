import { copyFile, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DumpFile } from '../catalog.js';

/**
 * Readership on a cut of a real month of page views (#2077): the user file of
 * November 2026 cut to the lines of four places' English and German articles
 * and of six redirects to them (`cuts/README.md`). The real reader reads the
 * cut, bzip2 and its clean end included, from a copy, and everything after it
 * is the real build: the sums per title, the fold of a redirect's views under
 * its article, the join to items through the sitelinks and the month's swap.
 *
 * What the build is handed besides the file are the other builds' rows it
 * joins with, as they hold them: the sitelinks of the Wikidata cut
 * (`wikidata-subset.expected.json`), and the six redirects as the redirect
 * build keeps them. The eleven months before November stand recorded as kept,
 * so the build reads one month, and the cut-short floors (fifty million lines,
 * eighty editions) are lifted for a cut of a few lines.
 */

vi.mock('./readershipMonth.js', async importOriginal => ({
  ...(await importOriginal<typeof import('./readershipMonth.js')>()),
  refuseShortMonth: () => undefined,
}));

const FILE = 'pageviews-202611-user.bz2';
const CUT = join(import.meta.dirname, '..', 'cuts', 'readership', FILE);
const EXPECTED = join(import.meta.dirname, '..', 'cuts', 'readership.expected.json');

/** The redirects folded under their articles, as the redirect build keeps them: spaces, not underscores. */
const REDIRECTS = [
  ['enwiki', 'Cologne cathedral', 'Cologne Cathedral'],
  ['enwiki', 'Kölner Dom', 'Cologne Cathedral'],
  ['enwiki', 'Old City of Aleppo', 'Ancient Aleppo'],
  ['enwiki', 'Arles Amphitheater', 'Arles Amphitheatre'],
  ['enwiki', 'Roman Baths, Bath', 'Roman Baths (Bath)'],
  ['dewiki', 'Dom zu Köln', 'Kölner Dom'],
];

/** The directory the build reads its copy from: never the committed cut, since a read that fails deletes its copy. */
let dumpsDir = '';

const { pool } = await import('../../../db/index.js');
const { buildReadership } = await import('./readershipBuild.js');

async function clear(): Promise<void> {
  await pool.query('DELETE FROM readership_months');
  await pool.query('DELETE FROM readership_month_files');
  await pool.query('DELETE FROM readership_staging');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'pageviews-user'");
  await pool.query('TRUNCATE wikidata_sitelinks');
  await pool.query('TRUNCATE wikipedia_redirect_builds, wikipedia_redirects');
}

let summary = '';

beforeAll(async () => {
  await clear();
  const expected = JSON.parse(await readFile(join(import.meta.dirname, '..', 'cuts', 'wikidata-subset.expected.json'), 'utf8'));
  for (const link of expected.sitelinks as Array<{ id: string; site: string; title: string }>) {
    await pool.query('INSERT INTO wikidata_sitelinks (id, site, title) VALUES ($1, $2, $3)', [link.id, link.site, link.title]);
  }
  for (const [site, title, target] of REDIRECTS) {
    await pool.query('INSERT INTO wikipedia_redirects (site, title, target) VALUES ($1, $2, $3)', [site, title, target]);
  }
  dumpsDir = await mkdtemp(join(tmpdir(), 'readership-cut-'));
  await copyFile(CUT, join(dumpsDir, FILE));
  const file: DumpFile = {
    key: 'pageviews-user', fileName: FILE, url: `https://dumps.wikimedia.org/other/pageview_complete/monthly/2026/2026-11/${FILE}`,
    date: '2026-11-01', checksum: null, expectedBytes: (await stat(CUT)).size, compression: 'bzip2',
  };
  const buildId = (await pool.query<{ id: number }>(
    `INSERT INTO dump_builds (dump, file_name, dump_date, url, mode, status) VALUES ('pageviews-user', $1, '2026-11-01', $2, 'local', 'running') RETURNING id`,
    [file.fileName, file.url],
  )).rows[0].id;
  // The eleven months before stand kept from their own files, folded with no redirect build, as the build finds none.
  await pool.query(
    `INSERT INTO readership_month_files (month, file_name, build_id, lines, editions, kept)
     SELECT m, 'pageviews-' || to_char(m, 'YYYYMM') || '-user.bz2', $1, 1, '{}'::jsonb, 0
       FROM generate_series('2025-12-01'::date, '2026-10-01'::date, interval '1 month') AS m`,
    [buildId],
  );
  const built = await buildReadership(file, { buildId, dumpsDir, held: true, signal: new AbortController().signal, onPhase: () => undefined });
  summary = built.summary ?? '';
}, 120_000);

afterAll(async () => {
  await clear();
  await rm(dumpsDir, { recursive: true, force: true });
  await pool.end();
});

describe('buildReadership on a cut of a real month of page views (#2077)', () => {
  it('keeps the month the expected rows name, a redirect\'s views under its article', async () => {
    const expected = JSON.parse(await readFile(EXPECTED, 'utf8'));
    expect(summary).toMatch(expected.summary);
    expect((await pool.query(
      `SELECT lines, editions, kept FROM readership_month_files WHERE month = '2026-11-01'`,
    )).rows).toEqual([expected.file]);
    expect((await pool.query(
      `SELECT item, site, views::int, mobile::int, daily FROM readership_months WHERE month = '2026-11-01' ORDER BY item, site`,
    )).rows).toEqual(expected.months);
  });
});
