/**
 * What the world reads of a work (ADR-0055), read back from the year the
 * readership build keeps: the user views over twelve months in every counted
 * edition, English included, which is the measure ADR-0056's door compares
 * against its bar, a percentile of the world tier (ADR-0162 for Art Museums).
 *
 * A (work, edition) pair at 5,000 views a year or more whose phone share is
 * 2.5 or more in log-odds off its edition's yearly share does not count
 * (decision 3): it adds nothing to the work's sum, and it is left out of the
 * series the burst flag reads (decision 4).
 */

import { pool } from '../../../db/index.js';
import { countedEditions } from '../wikipedia/redirectBuild.js';
import { latestReadership, readershipWindow } from './readershipBuild.js';
import { keptMonths } from './readershipMonth.js';

/** ADR-0055 decision 3: a pair is judged on its phone share from this many views a year. */
export const AUTOMATED_FROM_VIEWS = 5_000;
/** ADR-0055 decision 3: how far a pair's phone share may stray from its edition's, in log-odds. */
export const AUTOMATED_LOG_ODDS = 2.5;
/** ADR-0055 decision 4: a week holding this share of the year is a burst. */
export const BURST_WEEK_SHARE = 0.25;
/** ADR-0055 decision 4: a monthly coefficient of variation from this is a burst. */
export const BURST_MONTHLY_CV = 0.5;

/**
 * The year a run reads: its twelve months, the editions counted, and what the
 * twelve were folded with (`fold`: each month's redirects build and when it was
 * kept), which changes as a refold keeps each month again.
 */
export interface ReadershipYear { months: string[]; editions: string[]; fold: string }

/**
 * The year in place, or null where no year is built or a month of the twelve
 * is missing. A year whose months were folded with redirects since moved is
 * read as it was folded while its refold waits (`yearStanding`, #2415).
 */
export async function readershipYear(): Promise<ReadershipYear | null> {
  const latest = await latestReadership();
  if (!latest?.readable) return null;
  const months = readershipWindow(latest.dumpDate);
  const kept = await keptMonths();
  const fold = months.map(month => `${month}:${kept.get(month)?.redirects ?? ''}:${kept.get(month)?.builtAt.getTime() ?? ''}`).join();
  return { months, editions: await countedEditions(), fold };
}

const logOdds = (share: number) => {
  const p = Math.min(Math.max(share, 1e-6), 1 - 1e-6);
  return Math.log(p / (1 - p));
};

/** Whether a pair's phone share keeps it out of every sum (ADR-0055 decision 3). */
export function automated(views: number, mobile: number, editionShare: number | undefined): boolean {
  if (views < AUTOMATED_FROM_VIEWS || editionShare === undefined) return false;
  return Math.abs(logOdds(mobile / views) - logOdds(editionShare)) >= AUTOMATED_LOG_ODDS;
}

/**
 * Each counted edition's phone share over the year: one pass over the year's
 * rows, which a reader of many batches reads once and hands to `readWorks`.
 */
export async function editionShares(year: ReadershipYear): Promise<Map<string, number>> {
  const result = await pool.query<{ site: string; share: number }>(
    `SELECT site, sum(mobile)::float8 / nullif(sum(views), 0) AS share
       FROM readership_months
      WHERE site = ANY($1::text[]) AND month = ANY($2::date[])
      GROUP BY site`,
    [year.editions, year.months],
  );
  return new Map(result.rows.filter(row => row.share !== null).map(row => [row.site, row.share]));
}

/** A work's counted pairs: the editions whose views it sums. */
type CountedPairs = Map<string, Set<string>>;

/**
 * The year's views of each item over the editions a door counts, without the
 * pairs decision 3 sets aside, and the pairs it counted; an item read in no
 * counted edition is absent. `shares` are the year's `editionShares`, read
 * here when the caller has not read them already.
 */
export async function readWorks(
  year: ReadershipYear,
  items: readonly string[],
  shares?: ReadonlyMap<string, number>,
): Promise<{ views: Map<string, number>; counted: CountedPairs }> {
  const phoneShares = shares ?? await editionShares(year);
  const result = await pool.query<{ item: string; site: string; views: string; mobile: string }>(
    `SELECT item, site, sum(views) AS views, sum(mobile) AS mobile
       FROM readership_months
      WHERE item = ANY($1::text[]) AND site = ANY($2::text[]) AND month = ANY($3::date[])
      GROUP BY item, site`,
    [items, year.editions, year.months],
  );
  const views = new Map<string, number>();
  const counted: CountedPairs = new Map();
  for (const row of result.rows) {
    const pairViews = Number(row.views);
    if (automated(pairViews, Number(row.mobile), phoneShares.get(row.site))) continue;
    views.set(row.item, (views.get(row.item) ?? 0) + pairViews);
    const sites = counted.get(row.item) ?? new Set<string>();
    sites.add(row.site);
    counted.set(row.item, sites);
  }
  return { views, counted };
}

/**
 * The year's views of each item's article in each edition the year counts,
 * raw: which of a work's articles its readers read most, for the link a work
 * with no English article and none in its museum's language shows (#2717).
 * Decision 3 sets no pair aside here, since a link is chosen and nothing is
 * admitted by it; an item read in no counted edition is absent.
 */
export async function editionViews(year: ReadershipYear, items: readonly string[]): Promise<Map<string, Map<string, number>>> {
  const out = new Map<string, Map<string, number>>();
  if (!items.length) return out;
  const result = await pool.query<{ item: string; site: string; views: string }>(
    `SELECT item, site, sum(views) AS views
       FROM readership_months
      WHERE item = ANY($1::text[]) AND site = ANY($2::text[]) AND month = ANY($3::date[])
      GROUP BY item, site`,
    [items, year.editions, year.months],
  );
  for (const row of result.rows) {
    const sites = out.get(row.item) ?? new Map<string, number>();
    sites.set(row.site, Number(row.views));
    out.set(row.item, sites);
  }
  return out;
}

/**
 * The items the year reads at least `views` times over the editions a door
 * counts, in fewer than `belowEditions` of them (#1757), with each one's sum:
 * the places under a pool's floor, asked of the readership before anything is
 * asked of Wikidata. An item with fewer Wikipedia editions than the floor is
 * read in fewer than that many, so the edition count only narrows. The sum is
 * the raw one, before decision 3 sets any pair aside, so no item `readWorks`
 * would count at the bar is missed; the door reads every one it returns again.
 */
export async function readAtLeast(year: ReadershipYear, views: number, belowEditions: number): Promise<Map<string, number>> {
  const result = await pool.query<{ item: string; views: string }>(
    `SELECT item, sum(views) AS views FROM readership_months
      WHERE site = ANY($1::text[]) AND month = ANY($2::date[])
      GROUP BY item
     HAVING sum(views) >= $3 AND count(DISTINCT site) < $4`,
    // A door's bar sits between two works' readings and is no whole number;
    // views are. Postgres refuses a fraction for a bigint, and a sum at least
    // the bar is a sum at least the next whole number.
    [year.editions, year.months, Math.ceil(views), belowEditions],
  );
  return new Map(result.rows.map(row => [row.item, Number(row.views)]));
}

/** The ranks asked of a year, each read once per fold of it: the year's sum over every item is half a minute's read. */
const ranksRead = new Map<string, Promise<number | null>>();

/**
 * ADR-0184: the year's readers of the item at `rank` (1 the most read) among
 * every item the year keeps, over the editions a door counts, or null where
 * fewer items are kept. A readers' floor stated as a rank follows the level of
 * readership, as the world tier's quantile bars do, and no class a kind asks
 * by moves it. Read once per year, rank and fold: the key is what the twelve
 * were folded with (`fold`), so a month folded again (#1650, a refold while the
 * year was read as it stood, #2415) reads the floor again over the new sums. The sum is the raw one, before decision 3 sets any pair aside.
 * Decision 3 judges no pair under 5,000 views a year, so the surroundings
 * floor of 3,000 reads the same either way; at the street-art mark of 10,000
 * the raw sum puts the rank's count slightly higher than a filtered one would.
 */
export async function readersAtRank(year: ReadershipYear, rank: number): Promise<number | null> {
  const key = `${year.fold}|${year.editions.join()}|${rank}`;
  let read = ranksRead.get(key);
  if (!read) {
    read = pool.query<{ views: string }>(
      `SELECT views FROM (SELECT sum(views) AS views FROM readership_months
                           WHERE site = ANY($1::text[]) AND month = ANY($2::date[])
                           GROUP BY item) items
        ORDER BY views DESC OFFSET $3 LIMIT 1`,
      [year.editions, year.months, rank - 1],
    ).then(result => (result.rows.length ? Number(result.rows[0].views) : null));
    // A failed read is asked again, never remembered.
    read.catch(() => ranksRead.delete(key));
    ranksRead.set(key, read);
  }
  return read;
}

/** One month of a work's series: its views and, where the month kept it, the views of each day. */
export interface MonthSeries { views: number; daily: number[] | null }

/**
 * ADR-0055 decision 4 over one work's year, its months in order: a quarter of
 * the year in one week, or a monthly coefficient of variation of 0.5 or more.
 * A month with no daily series still counts in the coefficient.
 */
export function isBurst(months: readonly MonthSeries[]): boolean {
  const total = months.reduce((sum, month) => sum + month.views, 0);
  if (total === 0) return false;
  const mean = total / months.length;
  const variance = months.reduce((sum, month) => sum + (month.views - mean) ** 2, 0) / months.length;
  if (Math.sqrt(variance) / mean >= BURST_MONTHLY_CV) return true;
  const days = months.flatMap(month => month.daily ?? []);
  let week = 0;
  for (let day = 0; day < days.length; day++) {
    week += days[day] - (day >= 7 ? days[day - 7] : 0);
    if (week >= BURST_WEEK_SHARE * total) return true;
  }
  return false;
}

/** Add one day-by-day series onto another, the longer one setting the length. */
function addDaily(into: number[] | null, from: number[] | null): number[] | null {
  if (!from) return into;
  if (!into) return [...from];
  for (let day = 0; day < from.length; day++) into[day] = (into[day] ?? 0) + from[day];
  return into;
}

/** The works among `items` whose year is a burst, read on the pairs `readWorks` counted. */
export async function burstsAmong(
  year: ReadershipYear,
  items: readonly string[],
  counted: CountedPairs,
): Promise<Set<string>> {
  if (items.length === 0) return new Set();
  const result = await pool.query<{ item: string; site: string; month: string; views: number; daily: number[] | null }>(
    `SELECT item, site, to_char(month, 'YYYY-MM-DD') AS month, views, daily
       FROM readership_months
      WHERE item = ANY($1::text[]) AND site = ANY($2::text[]) AND month = ANY($3::date[])`,
    [items, year.editions, year.months],
  );
  const series = new Map<string, Map<string, MonthSeries>>();
  for (const row of result.rows) {
    if (!counted.get(row.item)?.has(row.site)) continue;
    const months = series.get(row.item) ?? new Map<string, MonthSeries>();
    const month = months.get(row.month) ?? { views: 0, daily: null };
    month.views += row.views;
    month.daily = addDaily(month.daily, row.daily);
    months.set(row.month, month);
    series.set(row.item, months);
  }
  const bursts = new Set<string>();
  for (const [item, months] of series) {
    const ordered = year.months.map(month => months.get(month) ?? { views: 0, daily: null });
    if (isBurst(ordered)) bursts.add(item);
  }
  return bursts;
}
