import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * How the articles about famous people are kept (#3384, ADR-0336), against
 * PostgreSQL, with dumps.wikimedia.org stood in by a host of two small
 * Wikipedias: real bzip2 streams end to end, real indexes and real ranges.
 * Franz Kafka is of the local list, so nobody looks for him.
 */

const PICASSO = 'Q5593';
const DOSTOEVSKY = 'Q991';
const KAFKA = 'Q905';
const LISTS = { [PICASSO]: 'world', [DOSTOEVSKY]: 'world', [KAFKA]: 'local' };

vi.mock('./editions.js', () => ({ PERSON_EDITIONS: ['enwiki', 'ruwiki'] }));
vi.mock('../../famousPeople/people.js', () => ({
  readFamousPeople: () => new Map(Object.entries(LISTS).map(([wikidata, list]) => [wikidata, { wikidata, name: wikidata, list }])),
}));

const { pool } = await import('../../../db/index.js');
const { dumpNamed } = await import('../catalog.js');
const { fetchText } = await import('../fetch.js');
const { CutDownload } = await import('../read.js');
const { buildPersonArticles } = await import('./personBuild.js');
const { latestPersonArticles } = await import('./personTables.js');

interface Page { id: number; title: string; text: string; redirect?: string }
/** The pages of each edition, a list a stream. */
type Wiki = Page[][];

const bzip2 = (text: string) => execFileSync('/usr/bin/bzip2', ['-c'], { input: Buffer.from(text) });
const xmlOf = ({ id, title, text, redirect }: Page) => [
  '  <page>', `    <title>${title}</title>`, '    <ns>0</ns>', `    <id>${id}</id>`, ...(redirect ? [`    <redirect title="${redirect}" />`] : []),
  '    <revision>', `      <id>${id}00000000</id>`, '      <timestamp>2026-11-30T21:04:05Z</timestamp>',
  `      <text bytes="1" xml:space="preserve">${text}</text>`, '    </revision>', '  </page>', '',
].join('\n');

/** An edition's two files: a header's stream, the pages' and the footer's, and the index that says where each page's stream starts. */
function filesOf(wiki: Wiki): { articles: Buffer; index: Buffer } {
  const streams = [bzip2('<mediawiki>\n')];
  const lines: string[] = [];
  for (const pages of wiki) {
    const at = streams.reduce((sum, { length }) => sum + length, 0);
    lines.push(...pages.map(({ id, title }) => `${at}:${id}:${title}\n`));
    streams.push(bzip2(pages.map(xmlOf).join('')));
  }
  return { articles: Buffer.concat([...streams, bzip2('</mediawiki>\n')]), index: bzip2(lines.join('')) };
}

const ENGLISH: Wiki = [
  [{ id: 1, title: 'Anarchism', text: 'An idea.' }],
  [{ id: 24176, title: 'Pablo Picasso', text: '{{Infobox}}He lived at the [[Bateau-Lavoir]] &amp; in Mougins.' }, { id: 2417, title: 'Zoo', text: 'Cages.' }],
  [{ id: 11625, title: 'Fyodor Dostoevsky', text: 'Born in Moscow.' }],
];
const RUSSIAN: Wiki = [
  [{ id: 5, title: 'Пикассо, Пабло', text: 'Жил в Париже.' }, { id: 6, title: 'Кафка, Франц', text: 'Жил в Праге.' }],
  [{ id: 7, title: 'Достоевский, Фёдор Михайлович', text: 'Родился в Москве и умер в Санкт-Петербурге.' }],
];

/** What the host lists: the runs by date, each with its editions, and an edition it is still writing. */
let runs: Record<string, Record<string, Wiki>> = {};
let unfinished: string | null = null;
/** An edition whose articles' second range the network cuts, once; a host that answers a range with the whole file. */
let cut: string | null = null;
let ignoresRanges = false;
/** What the host answers the next ranges with instead of their bytes, one after another. */
let refusals: Response[] = [];
/** Called as a range of the articles is asked for. */
let onRange: () => void = () => undefined;
const asked: string[] = [];

// eslint-disable-next-line sonarjs/hashing -- the host publishes sha1 sums; this checks integrity, not security
const sha1 = (bytes: Buffer) => createHash('sha1').update(bytes).digest('hex');
const nameOf = (wiki: string, dir: string, kind: 'articles' | 'index') => `${wiki}-${dir}-pages-articles-multistream${kind === 'index' ? '-index.txt' : '.xml'}.bz2`;
const bodyOf = (text: string) => new Response(text, { status: 200 });

function statusOf(wiki: string, dir: string, pages: Wiki): Response {
  const files = filesOf(pages);
  return bodyOf(JSON.stringify({ jobs: { articlesmultistreamdumprecombine: {
    status: wiki === unfinished ? 'in-progress' : 'done',
    files: Object.fromEntries((['articles', 'index'] as const).map(kind => [nameOf(wiki, dir, kind), { size: files[kind].length, sha1: sha1(files[kind]) }])),
  } } }));
}

function rangeOf(wiki: string, bytes: Buffer, range: string): Response {
  onRange();
  const refusal = refusals.shift();
  if (refusal) return refusal;
  const [from, to] = range.slice('bytes='.length).split('-').map(Number);
  const nth = asked.filter(name => name.startsWith(`${wiki} `)).length;
  if (cut === wiki && nth === 2) {
    cut = null;
    return new Response(new Uint8Array(bytes.subarray(from, to)), { status: 206 });
  }
  return ignoresRanges ? new Response(new Uint8Array(bytes), { status: 200 }) : new Response(new Uint8Array(bytes.subarray(from, to + 1)), { status: 206 });
}

async function host(url: string, init: RequestInit = {}): Promise<Response> {
  init.signal?.throwIfAborted();
  const [wiki, dir, name] = new URL(url).pathname.slice(1).split('/');
  if (!dir) return bodyOf(Object.keys(runs).map(run => `<a href="${run}/">${run}/</a>`).join('\n'));
  const pages = runs[dir]?.[wiki];
  if (!pages) return new Response(null, { status: 404 });
  if (name === 'dumpstatus.json') return statusOf(wiki, dir, pages);
  const files = filesOf(pages);
  const range = (init.headers as Record<string, string>).Range;
  if (name === nameOf(wiki, dir, 'index')) {
    asked.push(`index of ${wiki}`);
    return new Response(new Uint8Array(files.index), { status: 200 });
  }
  asked.push(`${wiki} ${range}`);
  return rangeOf(wiki, files.articles, range);
}

const TABLES = ['person_articles', 'person_article_builds', 'person_article_parts', 'person_article_staging'];
const ITEMS = Object.keys(LISTS);

async function clear(): Promise<void> {
  await pool.query(`TRUNCATE ${TABLES.join(', ')}`);
  await pool.query("DELETE FROM dump_builds WHERE dump = 'person-articles'");
  await pool.query('DELETE FROM wikidata_sitelinks WHERE id = ANY($1::text[])', [ITEMS]);
}

async function build(controller = new AbortController(), phases: string[] = []) {
  asked.length = 0;
  const { signal } = controller;
  const { rows: [{ id: buildId }] } = await pool.query<{ id: number }>(
    "INSERT INTO dump_builds (dump, mode, status) VALUES ('person-articles', 'stream', 'running') RETURNING id",
  );
  try {
    const own = await dumpNamed('person-articles')!.resolve(url => fetchText(url, signal), async () => null);
    return await buildPersonArticles(own!, { buildId, signal, onPhase: phase => { phases.push(phase); } });
  } finally {
    await pool.query("UPDATE dump_builds SET status = 'failed' WHERE id = $1", [buildId]);
  }
}

const rows = async (sql: string) => (await pool.query(sql)).rows;
const kept = async () => (await rows('SELECT person, wiki FROM person_articles ORDER BY person, wiki')).map(({ person, wiki }) => `${person} ${wiki}`);
const staged = async () => (await Promise.all(TABLES.slice(2).map(table => rows(`SELECT count(*)::int AS n FROM ${table}`)))).map(([{ n }]) => n);
const BOTH = [`${PICASSO} enwiki`, `${PICASSO} ruwiki`, `${DOSTOEVSKY} enwiki`, `${DOSTOEVSKY} ruwiki`];

beforeEach(async () => {
  runs = { 20261201: { enwiki: ENGLISH, ruwiki: RUSSIAN } };
  [unfinished, cut, ignoresRanges, onRange, refusals] = [null, null, false, () => undefined, []];
  vi.stubGlobal('fetch', vi.fn(host));
  await clear();
  await pool.query(
    `INSERT INTO wikidata_sitelinks (id, site, title) VALUES ($1, 'enwiki', 'Pablo Picasso'), ($1, 'ruwiki', 'Пикассо, Пабло'), ($1, 'frwiki', 'Pablo Picasso'),
       ($2, 'enwiki', 'Fyodor Dostoevsky'), ($2, 'ruwiki', 'Достоевский, Фёдор Михайлович'), ($3, 'ruwiki', 'Кафка, Франц')`,
    [PICASSO, DOSTOEVSKY, KAFKA],
  );
});
afterAll(async () => {
  vi.unstubAllGlobals();
  await clear();
  await pool.end();
});

describe('buildPersonArticles (ADR-0336)', () => {
  it('keeps the articles of the people of the world list, from only the streams that hold them', async () => {
    const phases: string[] = [];
    const { summary, checksumActual, ownUnread } = await build(undefined, phases);
    expect(ownUnread).toBeUndefined();
    expect(checksumActual).toMatch(/^[0-9a-f]{40}$/);
    expect(await kept()).toEqual(BOTH);
    expect(await rows(`SELECT title, page_id, revision::text AS revision, revised_at, letters, wikitext FROM person_articles WHERE person = '${PICASSO}' AND wiki = 'enwiki'`)).toEqual([{
      title: 'Pablo Picasso', page_id: 24176, revision: '2417600000000', revised_at: new Date('2026-11-30T21:04:05Z'), letters: 33,
      wikitext: '{{Infobox}}He lived at the [[Bateau-Lavoir]] & in Mougins.',
    }]);
    // Two streams an edition, with neither the header's nor the one of Anarchism.
    expect(asked.map(name => name.replace(/bytes=.*/, 'range'))).toEqual(['index of enwiki', 'enwiki range', 'enwiki range', 'index of ruwiki', 'ruwiki range', 'ruwiki range']);
    expect(summary).toContain('kept 4 articles about 2 of 2 people from the run of 2026-12-01: enwiki 2, ruwiki 2');
    expect(phases).toContain('Reading the articles of ruwiki, Wikipedia 2 of 2...');
    expect(await staged()).toEqual([0, 0]);
    expect(await latestPersonArticles()).toMatchObject({ dumpDate: '2026-12-01', needs: 'nothing', readable: true });
  });

  it('counts a title that only leads to another article, and one no index names, and keeps neither', async () => {
    runs[20261201].enwiki = [[{ ...ENGLISH[1][0], redirect: 'Picasso' }], ENGLISH[2]];
    runs[20261201].ruwiki = [RUSSIAN[0]];
    expect((await build()).summary).toContain('Of 4 titles looked for, 1 lead to another article and 1 are in no index');
    expect(await kept()).toEqual([`${PICASSO} ruwiki`, `${DOSTOEVSKY} enwiki`]);
  });

  it('replaces the whole copy with the next build', async () => {
    await build();
    runs[20270101] = { enwiki: [[{ id: 24176, title: 'Pablo Picasso', text: 'Shorter.' }], ENGLISH[2]], ruwiki: [RUSSIAN[1]] };
    await build();
    expect(await kept()).toEqual([`${PICASSO} enwiki`, `${DOSTOEVSKY} enwiki`, `${DOSTOEVSKY} ruwiki`]);
    expect(await rows(`SELECT wikitext FROM person_articles WHERE person = '${PICASSO}'`)).toEqual([{ wikitext: 'Shorter.' }]);
    expect(await latestPersonArticles()).toMatchObject({ dumpDate: '2027-01-01' });
  });

  it('leaves the copy in place where fewer than nine in ten of the people have an article, and reads all again next time', async () => {
    await build();
    runs[20270101] = { enwiki: [ENGLISH[1]], ruwiki: [RUSSIAN[0]] };
    await expect(build()).rejects.toThrow('Only 1 of the 2 people have an article in the files, so the copy in place stays');
    expect(await kept()).toEqual(BOTH);
    expect(await staged()).toEqual([0, 0]);
  });

  it('leaves the copy in place where an edition gave no article', async () => {
    await build();
    runs[20270101] = { enwiki: ENGLISH, ruwiki: [[{ id: 1, title: 'Анархизм', text: 'Идея.' }]] };
    await expect(build()).rejects.toThrow('The 2027-01-01 run of ruwiki held none of the 2 articles looked for');
    expect(await kept()).toEqual(BOTH);
    expect(await latestPersonArticles()).toMatchObject({ dumpDate: '2026-12-01' });
  });

  it('reads nothing where an edition\'s run is not finished, and names it', async () => {
    unfinished = 'ruwiki';
    await expect(build()).rejects.toThrow('The 2026-12-01 run has not finished the articles of ruwiki');
    expect(asked).toEqual([]);
  });

  it('reads nothing without the Wikidata copy', async () => {
    await pool.query('DELETE FROM wikidata_sitelinks WHERE id = ANY($1::text[])', [ITEMS]);
    await expect(build()).rejects.toThrow('The Wikidata copy names no article of a famous person in enwiki, ruwiki: build it first');
    expect(asked).toEqual([]);
  });

  it('leaves the copy in place where it is cancelled', async () => {
    await build();
    runs[20270101] = { enwiki: [[{ id: 24176, title: 'Pablo Picasso', text: 'Shorter.' }], ENGLISH[2]], ruwiki: RUSSIAN };
    const controller = new AbortController();
    onRange = () => controller.abort(new Error('Cancelled.'));
    await expect(build(controller)).rejects.toThrow('Cancelled.');
    expect(await kept()).toEqual(BOTH);
    expect(await latestPersonArticles()).toMatchObject({ dumpDate: '2026-12-01' });
  });

  it('goes on after a cut with the edition it was at, and reads the others no second time', async () => {
    cut = 'ruwiki';
    const error = await build().catch((thrown: unknown) => thrown);
    expect(error).toMatchObject({ failure: 'closed', file: { fileName: 'ruwiki-20261201-pages-articles-multistream.xml.bz2' } });
    expect(await kept()).toEqual([]);
    const { ownUnread, summary } = await build();
    expect(ownUnread).toBe(true);
    expect(asked.map(name => name.replace(/bytes=.*/, 'range'))).toEqual(['index of ruwiki', 'ruwiki range', 'ruwiki range']);
    expect(await kept()).toEqual(BOTH);
    expect(summary).toContain('kept 4 articles');
  });

  it('reads an edition again after a cut where other articles are looked for in it now', async () => {
    cut = 'ruwiki';
    await expect(build()).rejects.toThrow('was closed');
    await pool.query("UPDATE wikidata_sitelinks SET title = 'Zoo' WHERE id = $1 AND site = 'enwiki'", [PICASSO]);
    await build();
    expect(asked[0]).toBe('index of enwiki');
    expect(await rows(`SELECT title FROM person_articles WHERE person = '${PICASSO}' AND wiki = 'enwiki'`)).toEqual([{ title: 'Zoo' }]);
  });

  it('waits as long as the host asks and then asks for the same part again', async () => {
    refusals = [new Response(null, { status: 429, headers: { 'Retry-After': '1' } })];
    const phases: string[] = [];
    await build(undefined, phases);
    expect(asked[1]).toBe(asked[2]);
    const at = phases.indexOf('Waiting 1 s, as the host asked...');
    expect(phases[at + 1]).toBe('Reading the articles of enwiki, Wikipedia 1 of 2...');
    expect(await kept()).toEqual(BOTH);
  });

  it('stops where the host asks for a longer wait than a build has, or refuses', async () => {
    refusals = [new Response(null, { status: 429, headers: { 'Retry-After': '7200' } })];
    await expect(build()).rejects.toThrow('answered 429');
    expect(asked.filter(name => name.startsWith('enwiki '))).toHaveLength(1);
    refusals = [new Response(null, { status: 403 })];
    await expect(build()).rejects.toThrow('answered 403');
    expect(await kept()).toEqual([]);
  });

  it('takes a 503 that asks for too long a wait for a cut, which the build is started again after', async () => {
    refusals = [new Response(null, { status: 503, headers: { 'Retry-After': '7200' } })];
    const error = await build().catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(CutDownload);
    expect(error).toMatchObject({ failure: 'host-trouble' });
  });

  it('stops waiting where it is cancelled', async () => {
    refusals = [new Response(null, { status: 429, headers: { 'Retry-After': '600' } })];
    const controller = new AbortController();
    onRange = () => { setTimeout(() => controller.abort(new Error('Cancelled.')), 50); };
    await expect(build(controller)).rejects.toThrow('Cancelled.');
  });

  it('refuses a host that answers a range with the whole file', async () => {
    ignoresRanges = true;
    await expect(build()).rejects.toThrow('answered 200 to a range');
    expect(await kept()).toEqual([]);
  });

  it('writes what it keeps through the log, and what it stages with the record of the editions outside it', async () => {
    const { rows: logged } = await pool.query<{ relname: string; logged: boolean }>(
      "SELECT relname, relpersistence = 'p' AS logged FROM pg_class WHERE relnamespace = 'workbench'::regnamespace AND relname = ANY($1::text[])", [TABLES],
    );
    expect(Object.fromEntries(logged.map(({ relname, logged: is }) => [relname, is]))).toEqual({
      person_articles: true, person_article_builds: true, person_article_parts: false, person_article_staging: false,
    });
  });
});
