import { createHash } from 'node:crypto';
import { copyFile, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DumpFile } from '../catalog.js';

/**
 * The Wikivoyage usage build on a cut of the real tables (#2077): the
 * 2026-12-01 `wbc_entity_usage` and `page` dumps of English and German
 * Wikivoyage, cut to the rows of the Roman Baths (Q2540426) and the Arles
 * Amphitheatre (Q181189) and the articles that use them, and Spanish
 * Wikivoyage's tables cut to their definitions, read by every other edition
 * (`cuts/README.md`). The real reader reads them, gzip and checksum
 * included; only the host's run status, which names each edition's file, is
 * stood in. English Wikivoyage's Bath article uses the Roman Baths and its
 * Arles article the amphitheatre; German Wikivoyage's Bath article uses the
 * Roman Baths, and none of its articles the amphitheatre.
 */

const CUTS = join(import.meta.dirname, '..', 'cuts', 'wikivoyage');
const DATE = '20261201';
const CUT_EDITIONS = new Set(['enwikivoyage', 'dewikivoyage', 'eswikivoyage']);

/** The directory the build reads its copies from: never the committed cuts, since a read that fails deletes its copy. */
let dumpsDir = '';

/** An edition's table as the host's run status would name it, its checksum and size the cut's own. */
async function cutFile(site: string, table: string): Promise<DumpFile> {
  const fileName = `${site}-${DATE}-${table}.sql.gz`;
  const bytes = await readFile(join(dumpsDir, fileName));
  return {
    key: 'wikivoyage-usage', fileName, url: `https://dumps.wikimedia.org/${site}/${DATE}/${fileName}`, date: '2026-12-01',
    checksum: { kind: 'sha256', value: createHash('sha256').update(bytes).digest('hex') }, expectedBytes: bytes.length,
    compression: 'gzip',
  };
}

vi.mock('../catalog.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../catalog.js')>(),
  wikiRunFile: vi.fn(async (_read: unknown, _key: unknown, site: string, _dir: string, _job: string, suffix: string) =>
    cutFile(site, suffix.replace('.sql.gz', ''))),
}));

const { pool } = await import('../../../db/index.js');
const { buildUsage, WIKIVOYAGE_EDITIONS } = await import('./usageBuild.js');

async function clear(): Promise<void> {
  await pool.query('TRUNCATE wikivoyage_usage_builds, wikivoyage_usage, wikivoyage_articles');
  await pool.query("DELETE FROM dump_builds WHERE dump = 'wikivoyage-usage'");
}

beforeAll(async () => {
  await clear();
  dumpsDir = await mkdtemp(join(tmpdir(), 'wikivoyage-cut-'));
  for (const site of WIKIVOYAGE_EDITIONS) {
    const from = CUT_EDITIONS.has(site) ? site : 'eswikivoyage';
    for (const table of ['page', 'wbc_entity_usage']) {
      await copyFile(join(CUTS, `${from}-${DATE}-${table}.sql.gz`), join(dumpsDir, `${site}-${DATE}-${table}.sql.gz`));
    }
  }
});

afterAll(async () => {
  await clear();
  await rm(dumpsDir, { recursive: true, force: true });
  await pool.end();
});

describe('buildUsage on a cut of the real tables (#2077)', () => {
  it('keeps the items and articles the expected rows name, and reads every file whole', async () => {
    const buildId = (await pool.query<{ id: number }>(
      `INSERT INTO dump_builds (dump, mode, status) VALUES ('wikivoyage-usage', 'local', 'running') RETURNING id`,
    )).rows[0].id;
    const own = await cutFile('enwikivoyage', 'wbc_entity_usage');
    await buildUsage(own, { buildId, dumpsDir, held: true, signal: new AbortController().signal, onPhase: () => undefined });

    const expected = JSON.parse(await readFile(join(CUTS, '..', 'wikivoyage-usage.expected.json'), 'utf8'));
    expect((await pool.query('SELECT item, site FROM wikivoyage_usage ORDER BY item, site')).rows).toEqual(expected.usage);
    expect((await pool.query('SELECT item, site, page_id, title FROM wikivoyage_articles ORDER BY item, site, page_id')).rows)
      .toEqual(expected.articles);
    // A read that failed would have deleted its copy.
    await expect(stat(join(dumpsDir, `dewikivoyage-${DATE}-page.sql.gz`))).resolves.toBeTruthy();
  });
});
