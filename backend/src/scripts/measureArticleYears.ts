/**
 * How well a place's English Wikipedia article says in which year the place was finished (#3477, ADR-0362),
 * against the gold standard of the reference cities in db/catalogue-coverage/gold/:
 *
 *   npm run article-years:measure                       judge the answers already kept, asking nothing
 *   npm run article-years:measure -- --ask              read the articles and ask Jev about what is not kept yet
 *   npm run article-years:measure -- --answers <file>   take the answers from a file, a line each:
 *                                                       {"qid": "Q80541", "year": "y1617", "conf": 0.98, "filed": [1616]},
 *                                                       the last the years of the article's categories, where known
 *   npm run article-years:measure -- --starts <file>    take the source's starts from a file of tab-separated lines,
 *                                                       an item, its place's id and a year or \N, not from Wikidata's copy
 *
 * The answers and the articles are kept in the database, so `--ask` spends the AI budget once for each version of the question.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { userAgent } from '../config/userAgent.js';
import { pool } from '../db/index.js';
import { defaultCoverageDir, readCoverageFiles } from '../services/catalogueCoverage/files.js';
import { goldRegistry } from '../services/goldStandard/registry.js';
import { validateGold } from '../services/goldStandard/validate.js';
import { FINISHED_AT } from '../services/jev/articleYearQuestion.js';
import {
  goldPlaces, halves, measure, type GoldPlace, type MeasuredAnswer, type SourceStarts, type Verdicts,
} from '../services/sync/articleYears/measure.js';
import { readArticleYears } from '../services/sync/articleYears/reading.js';
import { databaseArticleYears } from '../services/sync/articleYears/readingStore.js';
import { EARLIER_THAN_FINISHED } from '../services/sync/articleYears/rule.js';
import { wholeArticlesOfRun, type Openings } from '../services/sync/places/articleOpenings.js';
import { readLifetimes } from '../services/sync/places/lifetime.js';
import { WaitBudget } from '../services/sync/sourceRetry.js';
import { subsetRunner } from '../services/sync/subset/reader.js';
import { fetchWikipediaArticles } from '../services/sync/wikidataQueries.js';

const LINES = [0.5, 0.7, 0.8, 0.9, 0.95];

/** The value after a flag, or undefined. */
function flag(argv: string[], name: string): string | undefined {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

/** The lines of a file the person running the command names. */
// eslint-disable-next-line security/detect-non-literal-fs-filename -- a file the person running the command names
const linesOf = (file: string): string[] => readFileSync(file, 'utf8').split('\n').filter((line) => line !== '');

/** The answers of a file, those the client refused left out. */
function answersIn(file: string): Map<string, MeasuredAnswer> {
  const rows = linesOf(file).map((line) => JSON.parse(line) as { qid: string; year: string | null; conf: number; filed?: number[] });
  return new Map(rows.flatMap(({ qid, year, conf, filed }) => (year === null ? [] : [[qid, { answer: year, sure: conf, filed }] as const])));
}

/** The starts of a file, by item; `\N` is a place with no start. */
const startsIn = (file: string): SourceStarts => new Map(linesOf(file).map((line) => {
  const [item, , year] = line.split('\t');
  return [item, year === '\\N' ? null : Number(year)] as const;
}));

/** The run's own door to the articles; without `ask` the articles not kept yet are left unread. */
const articleDoor = (ask: boolean): Openings => wholeArticlesOfRun({
  userAgent: userAgent({ bot: true }), budget: new WaitBudget(300_000),
  pause: () => new Promise((resolve) => setTimeout(resolve, 1000)),
  ...(ask ? {} : { fetchImpl: () => Promise.reject(new Error('not asked without --ask')) }),
});

/** The answers kept of the places' articles, and with `ask` of those not kept yet. */
async function answersHeld(places: readonly GoldPlace[], ask: boolean): Promise<ReadonlyMap<string, MeasuredAnswer>> {
  const items = places.map(({ item }) => item);
  const articles = await fetchWikipediaArticles(subsetRunner().sparql, items);
  const titles = new Map(items.flatMap((item) => {
    const title = articles.get(item)?.enwiki;
    return title ? [[item, title] as const] : [];
  }));
  const { byItem, unread, why } = await readArticleYears(titles, { door: articleDoor(ask), store: databaseArticleYears });
  const reason = why ? `: ${why}` : '';
  console.log(`${titles.size} places with an English article, ${unread.size} not read${reason}.\n`);
  return byItem;
}

/** The start each built place's item gives its standing open today, as a run reads it. */
async function startsStated(places: readonly GoldPlace[]): Promise<SourceStarts> {
  const views = await readLifetimes(subsetRunner().sparql, places.map(({ item }) => ({ key: item, qid: item })));
  return new Map([...views].flatMap(([item, { built, asked, place }]) => {
    const open = place.stood?.at(-1);
    return built && !asked && !open?.ended ? [[item, open?.from?.year ?? null] as const] : [];
  }));
}

const row = (cells: ReadonlyArray<string | number>): string => `| ${cells.join(' | ')} |`;
const COLUMNS = ['answers', 'right, or within 2 years', 'another stage of the building', 'wrong', 'of them the year its works began'];

/** A table row of verdicts: each count with its share. */
function verdictRow(name: string, { right, near, stage, began, wrong }: Verdicts): string {
  const all = right + near + stage + began + wrong;
  const share = (count: number) => (all === 0 ? '0' : `${count} (${Math.round((100 * count) / all)} %)`);
  return row([name, all, share(right + near), share(stage), share(wrong + began), began]);
}

function report(title: string, places: readonly GoldPlace[], answers: ReadonlyMap<string, MeasuredAnswer>, starts: SourceStarts): string {
  const { asked, all, noStart, earlier } = measure(places, answers, starts);
  return [
    `## ${title}: ${asked} places asked about, sure to ${FINISHED_AT}`, '',
    row(['', ...COLUMNS]), row(['', ...COLUMNS].map(() => '---')),
    verdictRow('all the places it answers', all),
    verdictRow('the source gives no year', noStart),
    verdictRow(`the source's year is 1 to ${EARLIER_THAN_FINISHED} earlier: the article's`, earlier.article),
    verdictRow("the same places: the source's", earlier.source), '',
  ].join('\n');
}

async function main(argv: string[]): Promise<void> {
  const ask = argv.includes('--ask');
  if (!ask) delete process.env.JEV_API_KEY;
  const dir = defaultCoverageDir();
  const gold = goldPlaces(validateGold(join(dir, 'gold'), goldRegistry(), readCoverageFiles(dir)).subjects.values());
  const [answersFile, startsFile] = [flag(argv, '--answers'), flag(argv, '--starts')];
  const answers = answersFile ? answersIn(answersFile) : await answersHeld(gold, ask);
  const starts = startsFile ? startsIn(startsFile) : await startsStated(gold);
  const { chosen, judged } = halves(gold, (item) => answers.has(item));
  console.log(report('The half of the cities the question was chosen on', chosen, answers, starts));
  console.log(report('The half it is judged on', judged, answers, starts));
  console.log(['## The half it is judged on, at each line', '', row(['line', ...COLUMNS]), row(['line', ...COLUMNS].map(() => '---')),
    ...LINES.map((line) => verdictRow(String(line), measure(judged, answers, starts, line).all)), ''].join('\n'));
}

// Only run main() when invoked directly, not when imported by a spec.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(() => pool.end()).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
