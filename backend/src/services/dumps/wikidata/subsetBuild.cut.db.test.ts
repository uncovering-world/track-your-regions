import { createHash } from 'node:crypto';
import { copyFile, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DumpFile } from '../catalog.js';

/**
 * The Wikidata subset build on a cut of the real entities dump (#2077): the
 * dump of 2026-12-07 cut to four places and the classes they are an instance
 * of (`cuts/README.md`). The four are the Ancient City of Aleppo (Q4115349),
 * Cologne Cathedral (Q4176), the Roman Baths in Bath (Q2540426) and the Arles
 * Amphitheatre (Q181189), and the five properties whose datatypes tell the
 * build an item from a string (P17, P31, P279, P625, P757). The real reader
 * reads the cut, gzip and checksum included, from a copy, and everything after
 * it is the real build: both passes, the compact entities, the labels, the
 * derived tables and the swap. Every entity of the cut is kept, so the build
 * spools no term; its summary counts as kept every id its scope holds: the
 * classes, countries and significant events the four name, beside the items
 * the cut holds.
 */

const CUT = join(import.meta.dirname, '..', 'cuts', 'wikidata', 'wikidata-20261207-all.json.gz');
const PLACES = ['Q181189', 'Q2540426', 'Q4115349', 'Q4176'];

/** The directory the build reads its copy from: never the committed cut, since a read that fails deletes its copy. */
let dumpsDir = '';

const { pool } = await import('../../../db/index.js');
const { buildSubset } = await import('./subsetBuild.js');

const SUBSET_TABLES = ['wikidata_entities', 'wikidata_claims', 'wikidata_labels', 'wikidata_sitelinks', 'wikidata_class_closure'];

async function clear(): Promise<void> {
  await pool.query('DELETE FROM wikidata_subset_builds');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'wikidata-entities'");
  for (const table of SUBSET_TABLES) await pool.query(`TRUNCATE ${table}`);
}

/** The cut as the host's listing would name the dump, its checksum and size the cut's own. */
async function cutFile(): Promise<DumpFile> {
  const fileName = 'wikidata-20261207-all.json.gz';
  const bytes = await readFile(join(dumpsDir, fileName));
  return {
    key: 'wikidata-entities', fileName, url: `https://dumps.wikimedia.org/wikidatawiki/entities/20261207/${fileName}`,
    date: '2026-12-07', checksum: { kind: 'sha256', value: createHash('sha256').update(bytes).digest('hex') },
    expectedBytes: bytes.length, compression: 'gzip',
  };
}

let summary = '';

beforeAll(async () => {
  await clear();
  dumpsDir = await mkdtemp(join(tmpdir(), 'wikidata-cut-'));
  await copyFile(CUT, join(dumpsDir, 'wikidata-20261207-all.json.gz'));
  const file = await cutFile();
  const buildId = (await pool.query<{ id: number }>(
    `INSERT INTO dump_builds (dump, file_name, dump_date, url, mode, status) VALUES ('wikidata-entities', $1, '2026-12-07', $2, 'local', 'running') RETURNING id`,
    [file.fileName, file.url],
  )).rows[0].id;
  ({ summary } = await buildSubset(file, { buildId, dumpsDir, held: true, signal: new AbortController().signal, onPhase: () => undefined }));
}, 120_000);

afterAll(async () => {
  await clear();
  await rm(dumpsDir, { recursive: true, force: true });
  await pool.end();
});

describe('buildSubset on a cut of the real entities dump (#2077)', () => {
  it('keeps what the expected rows name, and reads the file whole', async () => {
    const expected = JSON.parse(await readFile(join(import.meta.dirname, '..', 'cuts', 'wikidata-subset.expected.json'), 'utf8'));
    expect(summary).toMatch(expected.summary);
    expect((await pool.query('SELECT id FROM wikidata_entities ORDER BY id')).rows.map(row => row.id)).toEqual(expected.entities);
    expect((await pool.query(
      `SELECT subject, property, value_item, value FROM wikidata_claims
        WHERE subject = ANY($1) AND property IN ('P31', 'P625', 'P757', 'P17') ORDER BY subject, property, value_item, value::text`,
      [PLACES],
    )).rows).toEqual(expected.claims);
    expect((await pool.query(
      `SELECT id, language, label FROM wikidata_labels WHERE id = ANY($1) AND language IN ('en', 'de') ORDER BY id, language`, [PLACES],
    )).rows).toEqual(expected.labels);
    expect((await pool.query(
      `SELECT id, site, title FROM wikidata_sitelinks WHERE id = ANY($1) AND site IN ('enwiki', 'dewiki') ORDER BY id, site`, [PLACES],
    )).rows).toEqual(expected.sitelinks);
    expect((await pool.query('SELECT class, ancestor FROM wikidata_class_closure ORDER BY class, ancestor')).rows).toEqual(expected.closure);
    // A read that failed would have deleted its copy.
    await expect(stat(join(dumpsDir, 'wikidata-20261207-all.json.gz'))).resolves.toBeTruthy();
  });
});
