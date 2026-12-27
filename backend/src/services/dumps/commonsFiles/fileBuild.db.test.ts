import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DumpFile } from '../catalog.js';
import type { DumpConsumer } from '../read.js';
import type { Sought } from './keeping.js';

/**
 * How the copy of what Wikimedia Commons says of its pictures is kept (#3463,
 * ADR-0332), against PostgreSQL, with the index's lines stood in. The index comes
 * in two files. Finca Vigía near Havana has a category of its own, José Rizal's
 * house in Wilhelmsfeld is depicted, and the board at Haberlandstraße 8 in Berlin
 * is a marker with no words.
 */

const FINCA = 'Q5449801';
const HABERLAND = { ref: 'node/671785382', lon: 13.34, lat: 52.49 };
const SOUGHT: Sought = { categories: ['Finca Vigía'], items: [FINCA], points: [HABERLAND] };

const line = (title: string, page: Record<string, unknown> = {}) => JSON.stringify({
  title, namespace: 6, category: [], coordinates: [], file_mime: 'image/jpeg', file_width: 4000, file_height: 3000, file_size: 5_000_000_000, ...page,
});
const said = (...statements: string[]) => ({ statement_keywords: statements, statement_count: statements.length });
const at = (lat: number, lon: number) => ({ coordinates: [{ coord: { lat, lon }, globe: 'earth', primary: true }] });
const FILES: Record<string, string[]> = {
  0: [
    '{"index": {"_id": 1}}',
    line('Finca Vigía 01.jpg', { category: ['Finca Vigía', 'CC-BY-SA-4.0'], ...said('P275=Q18199165', 'P6216=Q50423863') }),
    line('Havana.jpg', { category: ['Havana'] }),
  ],
  1: [
    line('Hemingway at home.jpg', said(`P180=${FINCA}[P518=Q1]`)),
    line('Haberlandstr 8.jpg', at(52.49, 13.3401)),
    line('Plaque Rue Claude Bernard.jpg', at(48.84, 2.34)),
    // The same page in both files: it moved while the run was written.
    line('Finca Vigía 01.jpg', { category: ['Finca Vigía'] }),
  ],
};

/** The newest run and those the host lists besides; a file the network cuts after its first line, once. */
let run = '20261220';
let listed: string[] = [];
let finished = true;
let cut: string | null = null;
let sought: Sought = SOUGHT;
const read: string[] = [];

const partsOf = (dir: string): DumpFile[] => ['00000', '00001'].map(part => ({
  key: 'commons-files', fileName: `commonswiki_file-${dir}-${part}.json.bz2`, url: `https://dumps.wikimedia.org/other/${part}`,
  date: `${dir.slice(0, 4)}-${dir.slice(4, 6)}-${dir.slice(6)}`, checksum: null, expectedBytes: 100, compression: 'bzip2',
}));

vi.mock('../read.js', () => ({
  readDump: vi.fn(async (file: DumpFile, consumer: DumpConsumer) => {
    const [, dir, part] = /-(\d+)-0000(\d)/.exec(file.fileName)!;
    read.push(`${dir}-${part}`);
    for (const [i, text] of FILES[part].entries()) {
      if (i > 0 && cut === part) {
        cut = null;
        await consumer.abort();
        throw new Error('The connection was closed');
      }
      await consumer.line(text);
    }
    await consumer.commit();
    return { bytes: 100, lines: FILES[part].length, checksumActual: null };
  }),
}));
// One lane, so a cut in the second file always comes after the first is read.
vi.mock('../lanes.js', () => ({
  inLanes: async (files: DumpFile[], _lanes: number, signal: AbortSignal, work: (file: DumpFile, signal: AbortSignal) => Promise<void>) => {
    for (const file of files) await work(file, signal);
  },
}));
vi.mock('../catalog.js', async importOriginal => ({
  ...await importOriginal<typeof import('../catalog.js')>(),
  searchIndexRuns: vi.fn(async () => [...listed, run].sort().reverse()),
  searchIndexParts: vi.fn(async (_read: unknown, _wiki: string, dir: string) => (finished || dir !== run ? partsOf(dir) : null)),
}));
vi.mock('./sought.js', () => ({ whatIsSought: vi.fn(async () => sought) }));

const { pool } = await import('../../../db/index.js');
const { buildFiles } = await import('./fileBuild.js');
const { latestFiles, stageFiles } = await import('./fileTables.js');

const TABLES = ['commons_files', 'commons_files_sought', 'commons_files_builds', 'commons_files_parts', 'commons_sought_staging', 'commons_files_staging'];

async function clear(): Promise<void> {
  await pool.query(`TRUNCATE ${TABLES.join(', ')}`);
  await pool.query("DELETE FROM dump_builds WHERE dump = 'commons-files'");
}

let phases: string[] = [];
async function build() {
  read.length = 0;
  phases = [];
  const { rows: [{ id: buildId }] } = await pool.query<{ id: number }>(
    "INSERT INTO dump_builds (dump, mode, status) VALUES ('commons-files', 'local', 'running') RETURNING id",
  );
  try {
    return await buildFiles(partsOf(run)[0], { buildId, signal: new AbortController().signal, onPhase: phase => { phases.push(phase); } });
  } finally {
    await pool.query("UPDATE dump_builds SET status = 'failed' WHERE id = $1", [buildId]);
  }
}

const rows = async (sql: string) => (await pool.query(sql)).rows;
const kept = () => rows('SELECT title, kept_for FROM commons_files ORDER BY title');
const staged = async () => (await Promise.all(TABLES.slice(3).map(table => rows(`SELECT count(*)::int AS n FROM ${table}`)))).map(([{ n }]) => n);

const KEPT = [
  { title: 'Finca Vigía 01.jpg', kept_for: ['category'] }, { title: 'Haberlandstr 8.jpg', kept_for: ['near'] },
  { title: 'Hemingway at home.jpg', kept_for: ['depicts'] }, { title: 'Plaque Rue Claude Bernard.jpg', kept_for: ['plaque'] },
];

beforeEach(async () => {
  [run, listed, finished, cut, sought] = ['20261220', [], true, null, SOUGHT];
  await clear();
});
afterAll(async () => {
  await clear();
  await pool.end();
});

describe('buildFiles (ADR-0332)', () => {
  it('keeps each picture once with what Commons says of it, and what it was looked through for', async () => {
    const { summary, ownUnread } = await build();
    expect(ownUnread).toBeUndefined();
    expect(await kept()).toEqual(KEPT);
    expect(await rows(`SELECT categories, point, depicts, mime, width, height, bytes::text AS bytes, licences, copyright_status
                         FROM commons_files WHERE title = 'Finca Vigía 01.jpg'`)).toEqual([{
      categories: ['Finca Vigía', 'CC-BY-SA-4.0'], point: null, depicts: [], mime: 'image/jpeg', width: 4000, height: 3000, bytes: '5000000000',
      licences: ['Q18199165'], copyright_status: 'Q50423863',
    }]);
    expect(await rows("SELECT ST_X(point) AS lon, ST_Y(point) AS lat FROM commons_files WHERE title = 'Haberlandstr 8.jpg'")).toEqual([{ lon: 13.3401, lat: 52.49 }]);
    expect(await rows('SELECT what, name, lon, lat FROM commons_files_sought ORDER BY what')).toEqual([
      { what: 'category', name: 'Finca Vigía', lon: null, lat: null }, { what: 'item', name: FINCA, lon: null, lat: null },
      { what: 'point', name: HABERLAND.ref, lon: HABERLAND.lon, lat: HABERLAND.lat },
    ]);
    expect(summary).toContain('kept 4 pictures of the run of 2026-12-20');
    expect(await staged()).toEqual([0, 0, 0]);
    expect(await latestFiles()).toMatchObject({ dumpDate: '2026-12-20', servesUntil: '2027-03-20', needs: 'nothing', readable: true });
  });

  it('says which file of the index it is at, as one step', async () => {
    await build();
    expect(phases.filter(phase => phase.startsWith('Reading'))).toEqual([1, 2].map(n => `Reading what Commons says of its files: file ${n} of 2...`));
  });

  it('goes on after a cut from the file it was at, for the places it began with and from the run it began with', async () => {
    cut = '1';
    await expect(build()).rejects.toThrow('The connection was closed');
    expect(await kept()).toEqual([]);
    expect(await latestFiles()).toBeNull();
    // A stopped worker leaves the rows of a file it did not finish.
    await stageFiles('commonswiki_file-20261220-00001.json.bz2', [{
      title: 'Half read.jpg', categories: [], point: null, depicts: [], mime: 'image/jpeg', width: 1, height: 1, bytes: 1, licences: [], copyrightStatus: null, keptFor: ['plaque'],
    }]);
    [listed, run, sought] = [['20261220'], '20261227', { ...SOUGHT, categories: ['Havana'] }];
    expect(await build()).toMatchObject({ ownUnread: true });
    expect(read).toEqual(['20261220-1']);
    expect(phases).toContain('Reading what Commons says of its files: file 2 of 2...');
    expect(await kept()).toEqual(KEPT);
    expect(await latestFiles()).toMatchObject({ dumpDate: '2026-12-20' });
  });

  it('starts again where the host no longer lists the run it began with', async () => {
    cut = '1';
    await expect(build()).rejects.toThrow('The connection was closed');
    [run, sought] = ['20270124', { ...SOUGHT, categories: ['Finca Vigía', 'Havana'] }];
    await build();
    expect(read).toEqual(['20270124-0', '20270124-1']);
    expect(await kept()).toHaveLength(5);
  });

  it('replaces the whole copy with the next build, and leaves it where that one is cut', async () => {
    await build();
    run = '20270321';
    sought = { ...SOUGHT, categories: ['Havana'] };
    cut = '1';
    await expect(build()).rejects.toThrow('The connection was closed');
    expect(await kept()).toEqual(KEPT);
    await build();
    expect((await kept()).map(({ title }) => title)).toEqual(['Haberlandstr 8.jpg', 'Havana.jpg', 'Hemingway at home.jpg', 'Plaque Rue Claude Bernard.jpg']);
    expect(await latestFiles()).toMatchObject({ dumpDate: '2027-03-21' });
  });

  it('keeps the copy in place where one reason kept nothing, and reads the index again next time', async () => {
    await build();
    sought = { ...SOUGHT, items: ['Q99768030'] };
    await expect(build()).rejects.toThrow('held no picture depicting a place, so its form has changed');
    expect(await kept()).toEqual(KEPT);
    expect(await staged()).toEqual([0, 0, 0]);
  });

  it('reads an older run where the host is still writing the newest, and nothing where none is finished', async () => {
    finished = false;
    await expect(build()).rejects.toThrow('No run on the host has finished');
    listed = ['20261213'];
    await build();
    expect(await latestFiles()).toMatchObject({ dumpDate: '2026-12-13' });
  });
});
