import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DumpFile } from '../catalog.js';
import type { DumpConsumer } from '../read.js';

/**
 * How the houses' articles are kept (#3426, ADR-0300), against PostgreSQL, with
 * the index's lines stood in. English Wikipedia's index comes in two files:
 * Finca Vigía is in the second, and Ernest Hemingway, whom it links by the title
 * of a redirect, in the first. Casa Azul is read in Spanish.
 */

const FINCA = 'Q5449801';
const CASA_AZUL = 'Q2663377';
const HEMINGWAY = 'Q23434';
const KAHLO = 'Q5588';

const line = (page: Record<string, unknown>) => JSON.stringify({ namespace: 0, version: 7, redirect: [], outgoing_link: [], text: '', ...page });
const finca = (text = 'Finca Vigía was the home of Papa Hemingway.') => line({
  title: 'Finca Vigía', wikibase_item: FINCA, version: 1234567890123, opening_text: `${text}\n It is  in Cuba.`, text: `${text} ${'x'.repeat(5000)}`,
  outgoing_link: ['Papa_Hemingway', 'Havana', 'Red_link_of_Hemingway'],
});
const FILES: Record<string, string[]> = {
  'enwiki-0': [
    '{"index": {"_id": 1}}',
    line({ title: 'Ernest Hemingway', wikibase_item: HEMINGWAY, redirect: [{ namespace: 0, title: 'Papa Hemingway' }, { namespace: 2, title: 'Havana' }] }),
    line({ title: 'A page of no item' }),
  ],
  'enwiki-1': [
    finca(),
    // The house's item on a page that only leads to it, and on a talk page.
    line({ title: 'Finca Vigia', wikibase_item: FINCA, version: 9_999_999_999_999, redirect_target: { namespace: 0, title: 'Finca Vigía' } }),
    line({ title: 'Talk', wikibase_item: FINCA, version: 9_999_999_999_998, namespace: 1 }),
  ],
  'eswiki-0': [
    line({ title: 'Museo Frida Kahlo', wikibase_item: CASA_AZUL, text: 'La casa de Frida Kahlo.', outgoing_link: ['Frida_Kahlo'] }),
    line({ title: 'Frida Kahlo', wikibase_item: KAHLO }),
    // A title of its own wins over one that redirects.
    line({ title: 'Frida Kahlo (otra)', wikibase_item: 'Q99768003', redirect: [{ namespace: 0, title: 'Frida Kahlo' }] }),
  ],
};
const PARTS: Record<string, number> = { enwiki: 2 };

/** The newest run, and those the host lists; a file the network cuts after its first line, once; an edition the newest run has not finished. */
let run = '2026-12-20';
let listed: string[] = [];
let cut: string | null = null;
let unfinished: string | null = null;
let places: Record<string, string> = {};
const read: string[] = [];

const nameOf = (wiki: string, part: number, date: string) => `${wiki}_content-${date.replaceAll('-', '')}-0000${part}.json.bz2`;
const partsOf = (wiki: string, date = run): DumpFile[] => Array.from({ length: PARTS[wiki] ?? 1 }, (_, i) => ({
  key: 'wikipedia-articles', fileName: nameOf(wiki, i, date), url: `https://dumps.wikimedia.org/other/${nameOf(wiki, i, date)}`, date,
  checksum: null, expectedBytes: 100, compression: 'bzip2',
}));

/** The database's disk, as the check before a build reads it. */
const disk = { free: Number.MAX_SAFE_INTEGER };
vi.mock('../localCopies.js', async importOriginal => ({
  ...await importOriginal<typeof import('../localCopies.js')>(),
  diskOf: vi.fn(async () => ({ device: 1, blocks: 1, bsize: 1, free: disk.free })),
}));
vi.mock('../read.js', () => ({
  readDump: vi.fn(async (file: DumpFile, consumer: DumpConsumer) => {
    const [, wiki, part] = /^(\w+)_content-\d+-0000(\d)/.exec(file.fileName)!;
    const lines = FILES[`${wiki}-${part}`] ?? [];
    read.push(`${wiki}-${part}`);
    for (const [i, text] of lines.entries()) {
      if (i > 0 && cut === `${wiki}-${part}`) {
        cut = null;
        await consumer.abort();
        throw new Error('The connection was closed');
      }
      await consumer.line(text);
    }
    await consumer.commit();
    return { bytes: 100, lines: lines.length, checksumActual: null };
  }),
}));
vi.mock('../catalog.js', async importOriginal => ({
  ...await importOriginal<typeof import('../catalog.js')>(),
  searchIndexRuns: vi.fn(async () => [...listed, run].map(date => date.replaceAll('-', '')).sort().reverse()),
  searchIndexParts: vi.fn(async (_read: unknown, wiki: string, dir: string) => {
    const date = `${dir.slice(0, 4)}-${dir.slice(4, 6)}-${dir.slice(6)}`;
    return wiki === unfinished && date === run ? null : partsOf(wiki, date);
  }),
}));
vi.mock('../../sync/lifeHomes/pool.js', () => ({
  heldHomes: async () => new Map(),
  candidateHomes: async () => Object.entries(places).map(([item, wiki]) => ({ item, titles: { [wiki]: item }, tomb: false, museum: false, statements: [] })),
}));

const { pool } = await import('../../../db/index.js');
const { buildArticles } = await import('./articleBuild.js');
const { latestArticles, recordFile, staged: stagedFiles } = await import('./articleTables.js');
const { HOUSE_EDITIONS } = await import('./editions.js');

const TABLES = ['house_articles', 'house_article_links', 'house_article_editions', 'house_article_parts', 'house_article_staging', 'house_title_staging'];

async function clear(): Promise<void> {
  await pool.query(`TRUNCATE ${TABLES.join(', ')}`);
  await pool.query("DELETE FROM dump_builds WHERE dump = 'wikipedia-articles'");
}

/** What the last build said it was doing. */
let phases: string[] = [];

async function build() {
  read.length = 0;
  phases = [];
  const { rows: [{ id: buildId }] } = await pool.query<{ id: number }>(
    "INSERT INTO dump_builds (dump, mode, status) VALUES ('wikipedia-articles', 'local', 'running') RETURNING id",
  );
  try {
    return await buildArticles(partsOf('enwiki')[0], { buildId, signal: new AbortController().signal, onPhase: phase => { phases.push(phase); } });
  } finally {
    // As its runner closes it: one build of a dump runs at a time.
    await pool.query("UPDATE dump_builds SET status = 'failed' WHERE id = $1", [buildId]);
  }
}

const rows = async (sql: string) => (await pool.query(sql)).rows;
const kept = () => rows('SELECT item, wiki, title FROM house_articles ORDER BY item');
const staged = async () => (await Promise.all(TABLES.slice(3).map(table => rows(`SELECT count(*)::int AS n FROM ${table}`)))).map(([{ n }]) => n);

beforeEach(async () => {
  run = '2026-12-20';
  listed = [];
  cut = null;
  unfinished = null;
  places = { [FINCA]: 'enwiki', [CASA_AZUL]: 'eswiki' };
  FILES['enwiki-1'][0] = finca();
  await clear();
});
afterAll(async () => {
  await clear();
  await pool.end();
});

describe('buildArticles (ADR-0300)', () => {
  it('keeps each place\'s article as it is sent, and the items of the links its text names', async () => {
    const { summary, ownUnread } = await build();
    expect(ownUnread).toBeUndefined();
    expect(await kept()).toEqual([
      { item: CASA_AZUL, wiki: 'eswiki', title: 'Museo Frida Kahlo' }, { item: FINCA, wiki: 'enwiki', title: 'Finca Vigía' },
    ]);
    const [article] = await rows(`SELECT opening, length(further) AS further, revision::text AS revision, links FROM house_articles WHERE item = '${FINCA}'`);
    expect(article).toEqual({
      opening: 'Finca Vigía was the home of Papa Hemingway. It is in Cuba.', further: 4000, revision: '1234567890123',
      // Havana is linked and not named; the red link is named and has no article.
      links: ['Papa Hemingway', 'Red link of Hemingway'],
    });
    expect(await rows('SELECT wiki, title, item FROM house_article_links ORDER BY wiki')).toEqual([
      { wiki: 'enwiki', title: 'Papa Hemingway', item: HEMINGWAY }, { wiki: 'eswiki', title: 'Frida Kahlo', item: KAHLO },
    ]);
    expect(summary).toContain('enwiki 1 of 1');
    expect(await staged()).toEqual([0, 0, 0]);
    expect(await latestArticles()).toMatchObject({ dumpDate: '2026-12-20', needs: 'nothing' });
  });

  it('writes what it keeps through the log, and what it stages with the record of the files outside it', async () => {
    // A crash of the database empties the unlogged ones, all together.
    const { rows: logged } = await pool.query<{ relname: string; logged: boolean }>(
      `SELECT relname, relpersistence = 'p' AS logged FROM pg_class
        WHERE relnamespace = 'workbench'::regnamespace AND relname = ANY($1::text[])`,
      [TABLES],
    );
    expect(Object.fromEntries(logged.map(({ relname, logged }) => [relname, logged]))).toEqual({
      house_articles: true, house_article_links: true, house_article_editions: true,
      house_article_parts: false, house_article_staging: false, house_title_staging: false,
    });
  });

  it('says which Wikipedia of those it reads it is at', async () => {
    await build();
    const reading = phases.filter(phase => phase.startsWith('Reading the search index'));
    expect(reading).toHaveLength(HOUSE_EDITIONS.length);
    expect(reading[0]).toMatch(new RegExp(`^Reading the search index of ${HOUSE_EDITIONS[0]}, Wikipedia 1 of ${HOUSE_EDITIONS.length}: `));
    expect(reading.at(-1)).toContain(`, Wikipedia ${HOUSE_EDITIONS.length} of ${HOUSE_EDITIONS.length}: `);
  });

  it('goes on after a cut from the file it was at, and keeps nothing of that file twice', async () => {
    cut = 'enwiki-1';
    await expect(build()).rejects.toThrow('The connection was closed');
    expect(await kept()).toEqual([]);
    expect(await latestArticles()).toBeNull();
    await build();
    expect(read).toHaveLength(HOUSE_EDITIONS.length);
    expect(read).not.toContain('enwiki-0');
    expect(await rows("SELECT title, item FROM house_article_links WHERE wiki = 'enwiki'")).toEqual([{ title: 'Papa Hemingway', item: HEMINGWAY }]);
  });

  it('goes on after a cut with the run it began with, though a newer one is out and a house more is looked for', async () => {
    cut = 'enwiki-1';
    await expect(build()).rejects.toThrow('The connection was closed');
    [listed, run, unfinished] = [['2026-12-20'], '2026-12-27', 'fawiki'];
    places = { ...places, Q99768010: 'enwiki' };
    await build();
    expect(read).not.toContain('enwiki-0');
    expect(await kept()).toHaveLength(2);
    expect(await latestArticles()).toMatchObject({ dumpDate: '2026-12-20', needs: 'nothing' });
  });

  it('starts an edition again where the host no longer lists the run it was begun from', async () => {
    cut = 'enwiki-1';
    await expect(build()).rejects.toThrow('The connection was closed');
    run = '2027-01-24';
    await build();
    expect(read.slice(0, 2)).toEqual(['enwiki-0', 'enwiki-1']);
    expect(await rows("SELECT title, item FROM house_article_links WHERE wiki = 'enwiki'")).toEqual([{ title: 'Papa Hemingway', item: HEMINGWAY }]);
  });

  it('forgets that a file was read with what was staged of it', async () => {
    await recordFile('enwiki_content-20261220-00000.json.bz2', [FINCA]);
    await stagedFiles.drop('enwiki_content-20261220-00000.json.bz2');
    expect(await staged()).toEqual([0, 0, 0]);
  });

  it('keeps the editions read before a cut, and says the copy is not whole', async () => {
    cut = 'eswiki-0';
    await expect(build()).rejects.toThrow('The connection was closed');
    expect(await kept()).toEqual([{ item: FINCA, wiki: 'enwiki', title: 'Finca Vigía' }]);
    expect(await latestArticles()).toMatchObject({ needs: 'rebuild', readable: false });
    // The host has a newer run by then: what was kept a week ago stands.
    run = '2026-12-27';
    await build();
    expect(read[0]).toBe('eswiki-0');
    expect(read).not.toContain('enwiki-0');
    expect(await latestArticles()).toMatchObject({ dumpDate: '2026-12-20', needs: 'nothing' });
  });

  it('reads again an edition where more than a few places are looked for that were not, and one kept long ago', async () => {
    await build();
    // The card asks for a newer run only once a build would read it.
    expect((await latestArticles())?.servesUntil).toBe('2027-01-17');
    run = '2027-01-17';
    expect(await build()).toEqual({ bytes: 0, lines: 0, checksumActual: null, ownUnread: true, summary: 'nothing to read: every edition kept is recent enough' });
    expect(read).toEqual([]);
    run = '2026-12-20';
    places = { ...places, [HEMINGWAY]: 'enwiki' };
    await build();
    expect(read).toEqual([]);
    places = { ...places, ...Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`Q9976802${i}`, 'enwiki'])) };
    await build();
    expect(read).toEqual(['enwiki-0', 'enwiki-1']);
    run = '2027-03-21';
    await build();
    expect(read).toHaveLength(HOUSE_EDITIONS.length + 1);
  });

  it('moves a place to the edition it is read in now', async () => {
    places = { [CASA_AZUL]: 'eswiki' };
    await build();
    FILES['frwiki-0'] = [line({ title: 'Maison bleue', wikibase_item: CASA_AZUL })];
    places = { [CASA_AZUL]: 'frwiki' };
    run = '2027-03-21';
    await build();
    expect(await kept()).toEqual([{ item: CASA_AZUL, wiki: 'frwiki', title: 'Maison bleue' }]);
    delete FILES['frwiki-0'];
  });

  it('reads nothing where no run has finished every edition, and the newest that has where one did', async () => {
    unfinished = 'fawiki';
    await expect(build()).rejects.toThrow('it lacks fawiki in that of 2026-12-20');
    expect(read).toEqual([]);
    listed = ['2026-12-06', '2026-12-13'];
    await build();
    expect(await latestArticles()).toMatchObject({ dumpDate: '2026-12-13', needs: 'nothing' });
  });

  it('reads nothing where the database\'s disk has no room for it', async () => {
    disk.free = 23 * 1024 ** 3;
    vi.stubEnv('DB_DISK_DIR', '/disk');
    try {
      await expect(build()).rejects.toThrow('Keeping the articles would write about 4 GB to the disk of /disk and keep 20 GB free, but it has 23 GB');
      expect(read).toEqual([]);
      // A build with nothing to read writes nothing, whatever the disk holds.
      disk.free = Number.MAX_SAFE_INTEGER;
      await build();
      disk.free = 0;
      expect(await build()).toMatchObject({ ownUnread: true });
    } finally {
      disk.free = Number.MAX_SAFE_INTEGER;
      vi.unstubAllEnvs();
    }
  });

  it('leaves an edition as it was where its files hold almost none of the places', async () => {
    await build();
    places = { ...places, ...Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`Q9976801${i}`, 'enwiki'])) };
    await expect(build()).rejects.toThrow('held 1 of the 7 articles looked for');
    expect(await kept()).toHaveLength(2);
  });

  it('refuses an index whose pages name their text otherwise', async () => {
    FILES['enwiki-1'][0] = finca().replace('"outgoing_link"', '"links_out"');
    await expect(build()).rejects.toThrow('links or redirects are not where the build reads them');
    expect(await kept()).toEqual([]);
  });
});
