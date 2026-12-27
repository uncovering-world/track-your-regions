import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  contentDirectories, datedDirectories, dumpNamed, md5Of, NotOnHost, sha1Of, sha256Of, wikipediaTableFile, wikiRunFile, type TextReader,
  multistreamFiles,
  searchIndexPartOf,
  searchIndexParts,
  searchIndexRuns,
} from './catalog.js';

/**
 * Finding the newest complete file of each dump (ADR-0101): a dated directory
 * whose checksum is published, never a `latest-` link, against listings shaped
 * as dumps.wikimedia.org answered them on 2026-10-13.
 */

const SHA = 'a'.repeat(40);
const pages = (map: Record<string, string>): TextReader => async (url) => {
  if (!(url in map)) throw new Error(`404 ${url}`);
  return map[url];
};
const noSize = async () => 1234;

describe('the dump catalog', () => {
  it('reads the dated directories of a listing, newest first', () => {
    expect(datedDirectories('<a href="../">..</a><a href="20261007/">x</a><a href="20261012/">y</a><a href="latest-all.json.gz">z</a>'))
      .toEqual(['20261012', '20261007']);
  });

  it("reads a file's sha1 from a sums file, and nothing for a file it does not list", () => {
    const sums = `${SHA}  wikidata-20261012-all.json.gz\n${'b'.repeat(40)}  wikidata-20261012-all.json.bz2\n`;
    expect(sha1Of(sums, 'wikidata-20261012-all.json.gz')).toBe(SHA);
    expect(sha1Of(sums, 'wikidata-20261012-lexemes.json.gz')).toBeNull();
  });

  it('takes the newest dated Wikidata directory whose sums list the file, passing over one still being written', async () => {
    const base = 'https://dumps.wikimedia.org/wikidatawiki/entities';
    const read = pages({
      [`${base}/`]: '<a href="20261005/">a</a><a href="20261012/">b</a>',
      [`${base}/20261012/wikidata-20261012-sha1sums.txt`]: '',
      [`${base}/20261005/wikidata-20261005-sha1sums.txt`]: `${SHA}  wikidata-20261005-all.json.gz\n`,
    });
    expect(await dumpNamed('wikidata-entities')!.resolve(read, noSize)).toEqual({
      key: 'wikidata-entities', fileName: 'wikidata-20261005-all.json.gz',
      url: `${base}/20261005/wikidata-20261005-all.json.gz`, date: '2026-10-05',
      checksum: { kind: 'sha1', value: SHA }, expectedBytes: 1234, compression: 'gzip',
    });
  });

  it("takes an English Wikipedia table from the newest run whose dumpstatus says it is done", async () => {
    const base = 'https://dumps.wikimedia.org/enwiki';
    const status = (state: string) => JSON.stringify({ jobs: { pagepropstable: { status: state, files: {
      'enwiki-20261001-page_props.sql.gz': { size: 483959463, sha1: SHA },
    } } } });
    const read = pages({
      [`${base}/`]: '<a href="20260920/">a</a><a href="20261001/">b</a>',
      [`${base}/20261001/dumpstatus.json`]: status('done'),
    });
    expect(await dumpNamed('enwiki-page-props')!.resolve(read, noSize)).toMatchObject({
      fileName: 'enwiki-20261001-page_props.sql.gz', date: '2026-10-01', expectedBytes: 483959463, checksum: { value: SHA },
    });
    const running = pages({ [`${base}/`]: '<a href="20261001/">b</a>', [`${base}/20261001/dumpstatus.json`]: status('in-progress') });
    expect(await dumpNamed('enwiki-page-props')!.resolve(running, noSize)).toBeNull();
  });

  it("says a newer run is being written where its dumpstatus has the job waiting or running: English Wikipedia's of 1 December (#2716)", async () => {
    const base = 'https://dumps.wikimedia.org/enwiki';
    const run = (state: string) => pages({
      [`${base}/`]: '<a href="20261101/">a</a><a href="20261201/">b</a>',
      [`${base}/20261201/dumpstatus.json`]: JSON.stringify({ jobs: { pagepropstable: { status: state } } }),
    });
    const props = dumpNamed('enwiki-page-props')!;
    expect(await props.writing!(run('waiting'))).toBe('2026-12-01');
    expect(await props.writing!(run('in-progress'))).toBe('2026-12-01');
    // A run that wrote the job, or failed it, is not being written.
    expect(await props.writing!(run('done'))).toBeNull();
    expect(await props.writing!(run('failed'))).toBeNull();
    // A status file not yet out says nothing.
    expect(await props.writing!(pages({ [`${base}/`]: '<a href="20261201/">b</a>' }))).toBeNull();
    // Wikidata's weekly directories state no job, so its card says nothing of a run.
    expect(dumpNamed('wikidata-entities')!.writing).toBeUndefined();
  });

  it("takes English Wikivoyage's item usage from the newest run that has finished it (#1768)", async () => {
    const base = 'https://dumps.wikimedia.org/enwikivoyage';
    const status = (state: string) => JSON.stringify({ jobs: { wbcentityusagetable: { status: state, files: {
      'enwikivoyage-20261001-wbc_entity_usage.sql.gz': { size: 8857077, sha1: SHA },
    } } } });
    const read = pages({
      [`${base}/`]: '<a href="20260920/">a</a><a href="20261001/">b</a>',
      [`${base}/20261001/dumpstatus.json`]: status('done'),
    });
    const usage = dumpNamed('wikivoyage-usage')!;
    expect(await usage.resolve(read, noSize)).toMatchObject({
      fileName: 'enwikivoyage-20261001-wbc_entity_usage.sql.gz', date: '2026-10-01', expectedBytes: 8857077,
      checksum: { value: SHA }, compression: 'gzip',
    });
    const running = pages({ [`${base}/`]: '<a href="20261001/">b</a>', [`${base}/20261001/dumpstatus.json`]: status('in-progress') });
    expect(await usage.resolve(running, noSize)).toBeNull();
    expect(usage.isFileName('enwikivoyage-20261001-wbc_entity_usage.sql.gz')).toBe(true);
    expect(usage.isFileName('dewikivoyage-20261001-wbc_entity_usage.sql.gz')).toBe(false);
  });

  it("takes English Wikivoyage's articles from the newest content export whose SHA256SUMS is out, read as bzip2 (#2355)", async () => {
    const base = 'https://dumps.wikimedia.org/other/mediawiki_content_current/enwikivoyage';
    const SHA256 = 'c'.repeat(64);
    const part = 'enwikivoyage-2026-10-01-p1p221280.xml.bz2';
    const listing = '<a href="2026-09-01/">a</a><a href="2026-10-01/">b</a><a href="2026-11-01/">c</a>';
    const sums = { [`${base}/2026-10-01/xml/bzip2/SHA256SUMS`]: `${SHA256}  ${part}\n` };
    // The November export is still being written: its SHA256SUMS is not out yet.
    const writing: TextReader = async (url) => {
      if (url === `${base}/2026-11-01/xml/bzip2/SHA256SUMS`) throw new NotOnHost(url);
      return pages({ [`${base}/`]: listing, ...sums })(url);
    };
    const sizes = async (url: string) => (url === `${base}/2026-10-01/xml/bzip2/${part}` ? 193141695 : null);
    const articles = dumpNamed('wikivoyage-pages')!;
    expect(await articles.resolve(writing, sizes)).toEqual({
      key: 'wikivoyage-pages', fileName: part, url: `${base}/2026-10-01/xml/bzip2/${part}`, date: '2026-10-01',
      expectedBytes: 193141695, checksum: { kind: 'sha256', value: SHA256 }, compression: 'bzip2',
    });
    expect(articles.isFileName(part)).toBe(true);
    expect(articles.isFileName('enwikivoyage-20261001-pages-articles.xml.bz2')).toBe(false);
    expect(articles.isFileName('dewikivoyage-2026-10-01-p1p9000.xml.bz2')).toBe(false);
  });

  describe('the search index of the Wikipedias (ADR-0300)', () => {
    const base = 'https://dumps.wikimedia.org/other/cirrus_search_index';
    const part = (n: number, wiki = 'enwiki') => `${wiki}_content-20261220-0000${n}.json.bz2`;
    const row = (name: string, size: string | number) => `<a href="${name}">${name}</a>      20-Dec-2026 09:05   ${size}`;
    const listing = (...rows: string[]) => ['<h1>Index</h1><pre><a href="../">../</a>', ...rows, '</pre>'].join('\n');

    it('takes the first file of the newest run that has finished English Wikipedia', async () => {
      // The run of 27 December has no directory for the edition yet, and that of 3 January is writing it.
      const read: TextReader = async (url) => {
        if (url === `${base}/20261227/index_name=enwiki_content/`) throw new NotOnHost(url);
        return pages({
          [`${base}/`]: '<a href="20261220/">a</a><a href="20261227/">b</a><a href="20270103/">c</a>',
          [`${base}/20270103/index_name=enwiki_content/`]: listing(row('enwiki_content-20270103-00000.json.bz2', 5)),
          [`${base}/20261220/index_name=enwiki_content/`]: listing(row('_SUCCESS', 0), row(part(0), 630123456), row(part(1), 98500613)),
        })(url);
      };
      const articles = dumpNamed('wikipedia-articles')!;
      expect(await articles.resolve(read, noSize)).toEqual({
        key: 'wikipedia-articles', fileName: part(0), url: `${base}/20261220/index_name=enwiki_content/${part(0)}`, date: '2026-12-20',
        checksum: null, expectedBytes: 630123456, compression: 'bzip2',
      });
      expect(articles.isFileName(part(0))).toBe(true);
      expect(articles.isFileName(part(1))).toBe(false);
      expect(articles.readsAlso!(part(3, 'lbwiki'))).toBe(true);
      expect(articles.readsAlso!('commonswiki_file-20261220-00000.json.bz2')).toBe(false);
    });

    const parts = (...rows: string[]) => searchIndexParts(pages({
      [`${base}/20261220/index_name=lbwiki_content/`]: listing(row('_SUCCESS', 0), ...rows),
    }), 'lbwiki', '20261220');

    it('knows the wiki and the run of a part by its name, and lists the runs newest first', async () => {
      expect(searchIndexPartOf(part(1, 'lbwiki'))).toEqual({ wiki: 'lbwiki', index: 'content', dir: '20261220' });
      expect(searchIndexPartOf('enwiki-20261220-page.sql.gz')).toBeNull();
      expect(await searchIndexRuns(pages({ [`${base}/`]: '<a href="20261213/">a</a><a href="20261220/">b</a>' }))).toEqual(['20261220', '20261213']);
    });

    it('lists the files in order, and refuses a listing that lacks one or its size', async () => {
      expect((await parts(row(part(1, 'lbwiki'), 7), row(part(0, 'lbwiki'), 9)))!.map(({ fileName, expectedBytes }) => [fileName, expectedBytes]))
        .toEqual([[part(0, 'lbwiki'), 9], [part(1, 'lbwiki'), 7]]);
      await expect(parts(row(part(0, 'lbwiki'), 9), row(part(2, 'lbwiki'), 7))).rejects.toThrow('where part 1 is due');
      await expect(parts(row(part(0, 'lbwiki'), '-'))).rejects.toThrow('gives no size');
      await expect(parts()).rejects.toThrow('lists no part');
      await expect(searchIndexParts(pages({}), '../enwiki', '20261220')).rejects.toThrow('Refusing');
    });
  });

  it('takes the joined index of English Wikipedia\'s articles, and pairs each edition\'s index with its articles (ADR-0336)', async () => {
    const host = 'https://dumps.wikimedia.org';
    const [index, articles] = ['pages-articles-multistream-index.txt.bz2', 'pages-articles-multistream.xml.bz2'];
    // As enwiki's status file of 2026-12-01 gives them: the parts in one job, the joined pair in the next.
    const status = (wiki: string, joined: string) => JSON.stringify({ jobs: {
      articlesmultistreamdump: { status: 'done', files: { [`${wiki}-20261201-pages-articles-multistream1.xml-p1p41242.bz2`]: { size: 301862734, sha1: SHA } } },
      articlesmultistreamdumprecombine: { status: joined, files: {
        [`${wiki}-20261201-${articles}`]: { size: 27131096080, sha1: SHA }, [`${wiki}-20261201-${index}`]: { size: 286507574, sha1: SHA },
      } },
    } });
    const read = pages({
      [`${host}/enwiki/`]: '<a href="20261201/">a</a>', [`${host}/enwiki/20261201/dumpstatus.json`]: status('enwiki', 'done'),
      [`${host}/ukwiki/20261201/dumpstatus.json`]: status('ukwiki', 'in-progress'),
    });
    const people = dumpNamed('person-articles')!;
    const own = await people.resolve(read, noSize);
    expect(own).toEqual({
      key: 'person-articles', fileName: `enwiki-20261201-${index}`, url: `${host}/enwiki/20261201/enwiki-20261201-${index}`, date: '2026-12-01',
      checksum: { kind: 'sha1', value: SHA }, expectedBytes: 286507574, compression: 'bzip2',
    });
    expect(await multistreamFiles(read, 'enwiki', '20261201')).toMatchObject({ index: own, articles: { fileName: `enwiki-20261201-${articles}`, expectedBytes: 27131096080 } });
    expect(await multistreamFiles(read, 'ukwiki', '20261201')).toBeNull();
    expect(people.isFileName(`enwiki-20261201-${index}`)).toBe(true);
    expect(people.isFileName(`ruwiki-20261201-${index}`)).toBe(false);
    expect(people.readsAlso!(`ruwiki-20261201-${index}`)).toBe(true);
    // The articles are never held, only read by ranges.
    expect(people.readsAlso!(`ruwiki-20261201-${articles}`)).toBe(false);
  });

  it('takes the first file of the newest run that has finished the files of Wikimedia Commons (ADR-0332)', async () => {
    const base = 'https://dumps.wikimedia.org/other/cirrus_search_index';
    const part = (n: string, dir = '20261220') => `commonswiki_file-${dir}-${n}.json.bz2`;
    const row = (name: string, size: number) => `<a href="${name}">${name}</a>      20-Dec-2026 09:05   ${size}`;
    // The run of 27 December is still being written.
    const read = pages({
      [`${base}/`]: '<a href="20261220/">a</a><a href="20261227/">b</a>',
      [`${base}/20261227/index_name=commonswiki_file/`]: row(part('00000', '20261227'), 5),
      [`${base}/20261220/index_name=commonswiki_file/`]: [row('_SUCCESS', 0), row(part('00000'), 1144533246), row(part('00001'), 9)].join('\n'),
    });
    const files = dumpNamed('commons-files')!;
    expect(await files.resolve(read, noSize)).toEqual({
      key: 'commons-files', fileName: part('00000'), url: `${base}/20261220/index_name=commonswiki_file/${part('00000')}`, date: '2026-12-20',
      checksum: null, expectedBytes: 1144533246, compression: 'bzip2',
    });
    expect(files.isFileName(part('00000'))).toBe(true);
    expect(files.isFileName(part('00132'))).toBe(false);
    expect(files.readsAlso!(part('00132'))).toBe(true);
    expect(files.readsAlso!('enwiki_content-20261220-00001.json.bz2')).toBe(false);
    expect(searchIndexPartOf(part('00132'))).toEqual({ wiki: 'commonswiki', index: 'file', dir: '20261220' });
  });

  it("refuses an export the host split into parts rather than read one of them", async () => {
    const base = 'https://dumps.wikimedia.org/other/mediawiki_content_current/enwikivoyage';
    const read = pages({
      [`${base}/`]: '<a href="2026-10-01/">b</a>',
      [`${base}/2026-10-01/xml/bzip2/SHA256SUMS`]:
        `${'c'.repeat(64)}  enwikivoyage-2026-10-01-p1p100000.xml.bz2\n${'d'.repeat(64)}  enwikivoyage-2026-10-01-p100001p221280.xml.bz2\n`,
    });
    await expect(dumpNamed('wikivoyage-pages')!.resolve(read, noSize)).rejects.toThrow('in 2 parts');
  });

  it('fails on a host error other than a missing file, which is no answer about which export is newest', async () => {
    const base = 'https://dumps.wikimedia.org/other/mediawiki_content_current/enwikivoyage';
    const read: TextReader = async (url) => {
      if (url === `${base}/`) return '<a href="2026-10-01/">b</a>';
      throw new Error('503 Service Unavailable');
    };
    await expect(dumpNamed('wikivoyage-pages')!.resolve(read, noSize)).rejects.toThrow('503');
  });

  it('names the other files each build reads beside its own, which its local copy keeps and retires (#2419)', () => {
    const reads = (key: string, name: string) => dumpNamed(key)!.readsAlso?.(name) ?? false;
    expect(reads('wikipedia-redirects', 'dewiki-20261101-redirect.sql.gz')).toBe(true);
    expect(reads('wikipedia-redirects', 'be_x_oldwiki-20261101-page.sql.gz')).toBe(true);
    expect(reads('wikipedia-redirects', 'dewiki-20261101-categorylinks.sql.gz')).toBe(false);
    expect(reads('wikidata-redirects', 'wikidatawiki-20261101-page.sql.gz')).toBe(true);
    expect(reads('wikivoyage-usage', 'dewikivoyage-20261101-wbc_entity_usage.sql.gz')).toBe(true);
    expect(reads('wikivoyage-usage', 'enwikivoyage-20261101-page.sql.gz')).toBe(true);
    expect(reads('wikivoyage-pages', 'enwikivoyage-20261101-page_props.sql.gz')).toBe(true);
    // A dump read on its own names nothing else.
    expect(reads('wikidata-entities', 'wikidatawiki-20261101-page.sql.gz')).toBe(false);
  });

  it("reads a file's sha256 from a SHA256SUMS, and nothing for a file it does not list", () => {
    const sums = `${'c'.repeat(64)}  a.xml.bz2\n${'d'.repeat(63)}  b.xml.bz2\n`;
    expect(sha256Of(sums, 'a.xml.bz2')).toBe('c'.repeat(64));
    expect(sha256Of(sums, 'b.xml.bz2')).toBeNull();
    expect(contentDirectories('<a href="../">..</a><a href="2026-09-01/">x</a><a href="2026-10-01/">y</a><a href="SHA256SUMS">z</a>'))
      .toEqual(['2026-10-01', '2026-09-01']);
  });

  it('refuses a wiki name that is not a database name before building a URL from it', async () => {
    await expect(wikiRunFile(pages({}), 'wikivoyage-usage', '../enwikivoyage', '20261001', 'wbcentityusagetable', 'wbc_entity_usage.sql.gz', 'gzip'))
      .rejects.toThrow('Refusing');
    await expect(wikipediaTableFile(pages({}), 'wikipedia-redirects', 'enwikivoyage', '20261001', 'redirecttable', 'redirect'))
      .rejects.toThrow('Refusing');
  });

  it('takes the newest monthly pageview file the host answers a size for, with no checksum', async () => {
    const base = 'https://dumps.wikimedia.org/other/pageview_complete/monthly';
    const read = pages({
      [`${base}/`]: '<a href="2025/">a</a><a href="2026/">b</a>',
      [`${base}/2026/`]: '<a href="2026-08/">a</a><a href="2026-09/">b</a><a href="2026-10/">c</a>',
    });
    const size = async (url: string) => (url.includes('2026-10') ? null : 6326820535);
    expect(await dumpNamed('pageviews-user')!.resolve(read, size)).toMatchObject({
      fileName: 'pageviews-202609-user.bz2', date: '2026-09-01', checksum: null, expectedBytes: 6326820535, compression: 'bzip2',
    });
  });

  it('finds a month asked for by name in its own directory, in any year the host lists, reading no year\'s listing (#2230)', async () => {
    const base = 'https://dumps.wikimedia.org/other/pageview_complete/monthly';
    const read = pages({ [`${base}/`]: '<a href="2023/">a</a><a href="2024/">b</a><a href="2025/">c</a><a href="2026/">d</a>' });
    const asked: string[] = [];
    const size = async (url: string) => { asked.push(url); return 5_900_000_000; };
    expect(await dumpNamed('pageviews-user')!.resolve(read, size, name => name === 'pageviews-202311-user.bz2')).toMatchObject({
      fileName: 'pageviews-202311-user.bz2', url: `${base}/2023/2023-11/pageviews-202311-user.bz2`, date: '2023-11-01',
    });
    expect(asked).toEqual([`${base}/2023/2023-11/pageviews-202311-user.bz2`]);
    // A month of a year the host no longer lists is not found.
    expect(await dumpNamed('pageviews-user')!.resolve(read, size, name => name === 'pageviews-202211-user.bz2')).toBeNull();
  });

  describe("OpenStreetMap's planet (ADR-0134)", () => {
    const base = 'https://planet.openstreetmap.org/pbf';
    const MD5 = 'c51bb08eb9fc486d010aaa1a3424cabc';
    afterEach(() => vi.useRealTimers());

    it("reads a file's md5 from its .md5, and nothing for a file it does not name", () => {
      expect(md5Of(`${MD5}  planet-261012.osm.pbf\n`, 'planet-261012.osm.pbf')).toBe(MD5);
      expect(md5Of(`${MD5}  planet-latest.osm.pbf\n`, 'planet-261012.osm.pbf')).toBeNull();
      expect(md5Of('', 'planet-261012.osm.pbf')).toBeNull();
    });

    it("takes the most recent Monday's planet whose md5 is published, without reading a listing", async () => {
      // Thursday 2026-10-22: the planet of Monday the 19th is not out yet.
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-10-22T08:00:00Z'));
      const asked: string[] = [];
      const read: TextReader = async (url) => {
        asked.push(url);
        if (url === `${base}/planet-261012.osm.pbf.md5`) return `${MD5}  planet-261012.osm.pbf\n`;
        throw new NotOnHost(`${url} answered 404`);
      };
      const size = async () => 95380942829;
      expect(await dumpNamed('osm-planet')!.resolve(read, size)).toEqual({
        key: 'osm-planet', fileName: 'planet-261012.osm.pbf', url: `${base}/planet-261012.osm.pbf`, date: '2026-10-12',
        checksum: { kind: 'md5', value: MD5 }, expectedBytes: 95380942829, compression: 'none',
      });
      expect(asked).toEqual([`${base}/planet-261019.osm.pbf.md5`, `${base}/planet-261012.osm.pbf.md5`]);
    });

    it('fails on a host that is down or limiting rather than take an older planet', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-10-22T08:00:00Z'));
      const read: TextReader = async (url) => {
        if (url.endsWith('planet-261019.osm.pbf.md5')) throw new Error(`${url} answered 429`);
        return `${MD5}  planet-261012.osm.pbf\n`;
      };
      await expect(dumpNamed('osm-planet')!.resolve(read, async () => null)).rejects.toThrow('answered 429');
      const garbled: TextReader = async () => '<html>maintenance</html>';
      await expect(dumpNamed('osm-planet')!.resolve(garbled, async () => null)).rejects.toThrow('gives no md5 for planet-261019.osm.pbf');
    });

    it('resolves a local copy by its own name, and answers none past the weeks it looks back', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-10-19T00:30:00Z'));
      const read: TextReader = async (url) => {
        const name = /planet-(\d{6})\.osm\.pbf\.md5$/.exec(url)?.[1];
        return `${MD5}  planet-${name}.osm.pbf\n`;
      };
      const planet = dumpNamed('osm-planet')!;
      expect(await planet.resolve(read, async () => null, name => name === 'planet-261005.osm.pbf'))
        .toMatchObject({ fileName: 'planet-261005.osm.pbf', date: '2026-10-05', expectedBytes: null });
      // Six weeks before Monday 2026-10-19 is 2026-09-07, the last Monday it looks at.
      expect(await planet.resolve(read, async () => null, name => name === 'planet-260907.osm.pbf')).toMatchObject({ date: '2026-09-07' });
      expect(await planet.resolve(read, async () => null, name => name === 'planet-260831.osm.pbf')).toBeNull();
    });
  });

  it('tells a dump\'s own dated files from anything else in the dumps directory (#1456)', () => {
    const entities = dumpNamed('wikidata-entities')!;
    expect(entities.isFileName('wikidata-20261005-all.json.gz')).toBe(true);
    expect(entities.isFileName('wikidata-20261005-lexemes.json.gz')).toBe(false);
    expect(entities.isFileName('wikidata-2026100-all.json.gz')).toBe(false);
    expect(entities.isFileName('wikidata-20261005-all.json.gz.part')).toBe(false);
    expect(dumpNamed('enwiki-page')!.isFileName('enwiki-20261001-page.sql.gz')).toBe(true);
    expect(dumpNamed('enwiki-page')!.isFileName('enwiki-20261001-page_props.sql.gz')).toBe(false);
    expect(dumpNamed('pageviews-user')!.isFileName('pageviews-202609-user.bz2')).toBe(true);
    expect(dumpNamed('osm-planet')!.isFileName('planet-261012.osm.pbf')).toBe(true);
    expect(dumpNamed('osm-planet')!.isFileName('planet-latest.osm.pbf')).toBe(false);
    expect(dumpNamed('osm-planet')!.isFileName('planet-261012.osm.pbf.md5')).toBe(false);
    expect(dumpNamed('gadm')!.isFileName('gadm-20220716-gadm_410-gpkg.zip')).toBe(true);
    expect(dumpNamed('gadm')!.isFileName('gadm_410.gpkg')).toBe(false);
    expect(dumpNamed('unesco-whc001')!.isFileName('unesco-20261208-whc001.json')).toBe(true);
    expect(dumpNamed('unesco-whc001')!.isFileName('unesco-20261208-whc001.json.part')).toBe(false);
  });

  describe("GADM's GeoPackage and UNESCO's export, which publish no checksum (#2075)", () => {
    afterEach(() => vi.useRealTimers());
    /** A host that must not be asked: resolving either reads nothing of it. */
    const asked = vi.fn(async (url: string): Promise<string> => { throw new Error(`asked ${url}`); });
    const sized = vi.fn(async () => 1);

    it("resolves GADM's one version without a request, its sha256 to be recorded on its first fetch", async () => {
      const gadm = dumpNamed('gadm')!;
      expect(gadm.checksumRecorded).toBe(true);
      expect(await gadm.resolve(asked, sized)).toEqual({
        key: 'gadm', fileName: 'gadm-20220716-gadm_410-gpkg.zip', url: 'https://geodata.ucdavis.edu/gadm/gadm4.1/gadm_410-gpkg.zip',
        date: '2022-07-16', checksum: null, expectedBytes: null, compression: 'none',
      });
      expect(await gadm.resolve(asked, sized, name => name === 'gadm-20220101-gadm_410-gpkg.zip')).toBeNull();
      expect(asked).not.toHaveBeenCalled();
      expect(sized).not.toHaveBeenCalled();
    });

    it("dates UNESCO's export by the day it is taken, and finds a copy by its own name, asking the portal nothing", async () => {
      vi.useFakeTimers({ now: new Date('2026-12-08T10:00:00Z') });
      const whc001 = dumpNamed('unesco-whc001')!;
      expect(whc001).toMatchObject({ checksumRecorded: true, resumes: false });
      const today = await whc001.resolve(asked, sized);
      expect(today).toMatchObject({ fileName: 'unesco-20261208-whc001.json', date: '2026-12-08', checksum: null, expectedBytes: null });
      expect(decodeURIComponent(today!.url)).toMatch(/^https:\/\/data\.unesco\.org\/api\/explore\/v2\.1\/catalog\/datasets\/whc001\/exports\/json\?select=id_no,.*criteria_txt/);
      expect(await whc001.resolve(asked, sized, name => name === 'unesco-20261130-whc001.json')).toMatchObject({ date: '2026-11-30' });
      expect(asked).not.toHaveBeenCalled();
      expect(sized).not.toHaveBeenCalled();
    });
  });
});
