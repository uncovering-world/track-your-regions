import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { dropEveryMonth, openMonths } from './monthTables.fixtures.js';
import { readershipWindow } from './readershipBuild.js';
import { burstsAmong, editionViews, readAtLeast, readersAtRank, readershipYear, readWorks } from './workReadership.js';

/**
 * A work's year read back from the readership tables (ADR-0055, ADR-0056),
 * against PostgreSQL. The year ends in September 2026; English and German are
 * counted editions and West Frisian, at 1,000 views a month, is not. A work is
 * read 1,000 times a month in English, half on phones as the edition is, and
 * 1,000 times a month in German almost entirely on desktops while German as a
 * whole reads half on phones: that pair is a machine's (decision 3).
 */

const WORK = 'Q99157401';
const FILLER = 'Q99157402';
const SPIKE = 'Q99157403';
const TOP = 'Q99157404';
const ITEMS = [WORK, FILLER, SPIKE, TOP];
const months = readershipWindow('2026-09-01');
let pageviewsBuild = 0;
let redirectsBuild = 0;

async function clear(): Promise<void> {
  await dropEveryMonth();
  await pool.query('DELETE FROM wikipedia_redirect_builds');
}

async function read(item: string, site: string, views: (i: number) => number, mobile: (i: number) => number): Promise<void> {
  for (const [i, month] of months.entries()) {
    await pool.query(
      `INSERT INTO readership_months (month, item, site, views, mobile, daily)
       VALUES ($1::date, $2, $3, $4::int, $5::int, NULL)`,
      [month, item, site, views(i), mobile(i)],
    );
  }
}

beforeEach(async () => {
  await clear();
  await openMonths(months);
  const build = async (dump: string) => (await pool.query<{ id: number }>(
    `INSERT INTO dump_builds (dump, mode, status, request) VALUES ($1, 'local', 'success', '{"kind":"keep"}') RETURNING id`,
    [dump],
  )).rows[0].id;
  pageviewsBuild = await build('pageviews-user');
  redirectsBuild = await build('wikipedia-redirects');
  await pool.query(
    `INSERT INTO wikipedia_redirect_builds (build_id, dump_date, editions) VALUES ($1, '2026-10-01', '{}')`,
    [redirectsBuild],
  );
  for (const month of months) {
    await pool.query(
      `INSERT INTO readership_month_files (month, file_name, build_id, lines, editions, kept, redirects_dump_date, redirects_build_id)
       VALUES ($1::date, $2, $3, 60000000, '{"enwiki": 20000000, "dewiki": 16000000, "fywiki": 1000}', 1000, '2026-10-01', $4)`,
      [month, `pageviews-${month.slice(0, 4)}${month.slice(5, 7)}-user.bz2`, pageviewsBuild, redirectsBuild],
    );
  }
  await read(WORK, 'enwiki', () => 1_000, () => 500);
  await read(WORK, 'dewiki', () => 1_000, () => 10);
  await read(WORK, 'fywiki', () => 1_000, () => 500);
  // What sets German's own phone share near a half.
  await read(FILLER, 'dewiki', () => 100_000, () => 50_000);
  // A year read in one month.
  await read(SPIKE, 'enwiki', (i) => (i === 3 ? 50_000 : 100), (i) => (i === 3 ? 25_000 : 50));
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a work read back from the readership year', () => {
  it('reads the year in place over the counted editions, the most read first', async () => {
    expect(await readershipYear()).toMatchObject({ months, editions: ['enwiki', 'dewiki'] });
  });

  it('reads nothing of a month kept for an earlier year, however it is dated or read (#2230)', async () => {
    // A month of a year an admin asked for, newer than the current year and with West Frisian far over the counted line.
    await pool.query(
      `INSERT INTO readership_month_files (month, file_name, build_id, lines, editions, kept, redirects_dump_date, redirects_build_id, window_end)
       VALUES ('2026-12-01', 'pageviews-202612-user.bz2', $1, 60000000, '{"enwiki": 20000000, "fywiki": 30000000}', 1000, '2026-10-01', $2, '2026-12-01')`,
      [pageviewsBuild, redirectsBuild],
    );
    await openMonths(['2026-12-01']);
    await pool.query(
      `INSERT INTO readership_months (month, item, site, views, mobile, daily) VALUES ('2026-12-01', $1, 'enwiki', 1000000, 500000, NULL)`,
      [WORK],
    );
    const year = await readershipYear();
    expect(year).toMatchObject({ months, editions: ['enwiki', 'dewiki'] });
    expect((await readWorks(year!, [WORK])).views.get(WORK)).toBe(12_000);
  });

  it('sums the counted editions and sets a machine-read pair aside', async () => {
    const year = (await readershipYear())!;
    const { views, counted } = await readWorks(year, [WORK]);
    // English counts; German is a machine's, and West Frisian is no counted edition.
    expect(views.get(WORK)).toBe(12_000);
    expect([...counted.get(WORK)!]).toEqual(['enwiki']);
  });

  it("reads each counted edition's views of a work, the machine's pair too, for the article a link chooses (#2717)", async () => {
    const year = (await readershipYear())!;
    const views = await editionViews(year, [WORK, TOP]);
    expect(views).toEqual(new Map([[WORK, new Map([['enwiki', 12_000], ['dewiki', 12_000]])]]));
  });

  it('flags the year read in one month, and not the steady one', async () => {
    const year = (await readershipYear())!;
    const { counted } = await readWorks(year, [WORK, SPIKE]);
    expect([...await burstsAmong(year, [WORK, SPIKE], counted)]).toEqual([SPIKE]);
  });

  it('names the items read at a bar in fewer editions than a floor, over the counted editions only', async () => {
    const year = (await readershipYear())!;
    const among = async (views: number, below: number) =>
      [...(await readAtLeast(year, views, below)).keys()].filter((item) => ITEMS.includes(item)).sort();
    // The work is read 24,000 times in its two counted editions; West Frisian's
    // 12,000 are no counted edition's, so it stays under a bar of 30,000.
    expect(await among(30_000, 3)).toEqual([FILLER, SPIKE]);
    expect(await among(20_000, 3)).toEqual([WORK, FILLER, SPIKE]);
    // Read in two editions, it is not under a floor of two.
    expect(await among(20_000, 2)).toEqual([FILLER, SPIKE]);
    expect(await among(100_000, 2)).toEqual([FILLER]);
    // A door's bar is a percentile between two readings and so a fraction, which
    // the bigint sum refused outright (#2159): read as the next whole number, so
    // 23,999.5 still names the work at 24,000 and 24,000.5 no longer does.
    expect(await among(23_999.5, 3)).toEqual([WORK, FILLER, SPIKE]);
    expect(await among(24_000.5, 3)).toEqual([FILLER, SPIKE]);
    // Each with its raw sum, which a door with a stay narrows by (#2760).
    expect((await readAtLeast(year, 20_000, 3)).get(WORK)).toBe(24_000);
  });

  it('reads the readers of an item at a rank once, over the counted editions, and nothing past the last item (ADR-0184)', async () => {
    // Read more than anything else the database keeps, in English and in West Frisian, which no door counts.
    await read(TOP, 'enwiki', () => 1_000_000_000, () => 0);
    await read(TOP, 'fywiki', () => 1_000_000_000, () => 0);
    const year = (await readershipYear())!;
    expect(await readersAtRank(year, 1)).toBe(12_000_000_000);
    // The year's rank is read once: the item gone, the rank still reads what it read.
    await pool.query('DELETE FROM readership_months WHERE item = $1', [TOP]);
    expect(await readersAtRank(year, 1)).toBe(12_000_000_000);
    expect(await readersAtRank(year, 1_000_000_000)).toBeNull();
    // A new redirects build alone moves no rank: the year is still the twelve as they were folded (#2415).
    await pool.query(
      `INSERT INTO wikipedia_redirect_builds (build_id, dump_date, editions) VALUES ($1, '2026-11-01', '{}')`,
      [pageviewsBuild],
    );
    expect(await readersAtRank((await readershipYear())!, 1)).toBe(12_000_000_000);
    // A month folded again is a new fold, and the rank is read again over it.
    await pool.query(`UPDATE readership_month_files SET built_at = built_at + interval '1 hour' WHERE month = $1::date`, [months[0]]);
    expect(await readersAtRank((await readershipYear())!, 1)).toBeLessThan(12_000_000_000);
  });

  it('reads the year as it was folded while a month waits to be folded with the redirects in place (#2415)', async () => {
    await pool.query(`UPDATE readership_month_files SET redirects_build_id = NULL WHERE month = $1::date`, [months[0]]);
    expect(await readershipYear()).toMatchObject({ months, editions: ['enwiki', 'dewiki'] });
  });

  it('reads nothing while a month of the twelve is missing', async () => {
    await pool.query(`DELETE FROM readership_month_files WHERE month = $1::date`, [months[0]]);
    expect(await readershipYear()).toBeNull();
  });
});
