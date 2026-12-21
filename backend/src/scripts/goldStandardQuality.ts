/**
 * The catalogue's quality in a reference city (#3286, ADR-0270 decision 5, the fourth question):
 *
 *   npm run gold:quality -- --city rome draw --sha <main's sha> [--seed N]   draw the review sheet
 *   npm run gold:quality -- --city rome score [--sheet <path>]               score a filled sheet, in Markdown
 *
 * `draw` aligns the gold with the catalogue as gold:compare does and reads the screens as gold:view does: the cards of
 * the gold's found places, and the lists of each region those cards name as their own. Every place on a first screen
 * within the city's survey circle goes on the sheet, with a stratified sample of the tails and of "no longer there";
 * a place the gold holds takes its verdicts from the two reports. The sheet is written to
 * db/catalogue-coverage/quality/<city>/<date>.yaml, never over one already there. The backend serves no commit of its
 * own, so `--sha` names the commit of main it was serving; the seed defaults to one read from that sha.
 *
 * `score` reads a filled sheet, the city's latest by default. Like gold:view, a draw reads the dev stack's public
 * reads, paced, and runs in a slot the stack's keeper gives; neither ever blocks a merge.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { defaultCoverageDir, readCoverageFiles } from '../services/catalogueCoverage/files.js';
import { compareCity } from '../services/goldStandard/compare/report.js';
import { goldApi, reader, readCards } from '../services/goldStandard/publicReads.js';
import { drawStrata, listedPlaces, sheetPlaces } from '../services/goldStandard/quality/draw.js';
import { renderScore, scoreSheet } from '../services/goldStandard/quality/score.js';
import { parseSheet, renderSheet, SheetError, type Sheet } from '../services/goldStandard/quality/sheet.js';
import { viewCity, viewWants } from '../services/goldStandard/view/view.js';
import { cityOrExit, CityReadError, readCity } from './goldStandardCompare.js';
import { listIds, readOwnLists } from './goldStandardView.js';

const USAGE = 'npm run gold:quality -- --city <slug> draw --sha <sha> [--seed N] | score [--sheet <path>]';

/** The value after a flag, or undefined. */
function flag(argv: string[], name: string): string | undefined {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

/** The folder a city's sheets are kept in. */
function sheetsDir(city: string): string {
  return join(defaultCoverageDir(), 'quality', city);
}

/** The seed of a draw: the one asked for, or one read from the sha, so a draw at one commit is the same draw. */
export function seedOf(seed: string | undefined, sha: string): number {
  if (seed === undefined) return Number.parseInt(sha.slice(0, 8), 16);
  if (!/^\d+$/.test(seed) || Number(seed) > 0xffffffff) throw new CityReadError(`--seed takes a whole number below 2^32, not ${seed}.`, 2);
  return Number(seed);
}

/** The commit a draw names, whole: a short sha would read another seed from the same commit. */
export function commitOf(sha: string | undefined): string {
  if (!sha || !/^[0-9a-f]{40}$/.test(sha)) throw new CityReadError(`Name the commit of main the backend serves, all 40 digits: --sha <sha>. ${USAGE}`, 2);
  return sha;
}

async function draw(city: string, argv: string[]): Promise<void> {
  const sha = commitOf(flag(argv, '--sha'));
  const seed = seedOf(flag(argv, '--seed'), sha);
  const region = readCoverageFiles(defaultCoverageDir()).regions.find((entry) => entry.slug === city);
  if (!region) throw new CityReadError(`No survey region ${city} in db/catalogue-coverage/regions.jsonl.`, 2);
  const dir = sheetsDir(city);
  const readAt = new Date().toISOString();
  const file = join(dir, `${readAt.slice(0, 10)}.yaml`);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the repository's quality folder and a date
  if (existsSync(file)) throw new CityReadError(`${file} is there already: a sheet is never drawn over. Move it first.`, 2);

  const read = await readCity(city);
  const log = (line: string): void => console.error(line);
  const api = goldApi();
  const get = reader(api);
  const cards = await readCards(get, viewWants(read.city, read.subjects, read.alignment).places, log);
  const lists = await readOwnLists(get, cards);
  const view = viewCity(read.city, read.subjects, read.registry, read.alignment,
    { cards, lists: new Map([...lists].map(([id, list]) => [id, listIds(list)])), works: new Map() });
  const compare = compareCity(read.city, read.subjects, read.declared, read.registry, read.alignment, read.liveKinds,
    (key) => read.names.get(Number(key.split(':')[1])) ?? key);

  const circle = { lat: region.lat, lon: region.lon, radius_km: region.radius_km };
  const { strata, drawn } = drawStrata(listedPlaces([...lists.values()], circle), seed);
  const unread = drawn.map((place) => place.row.id).filter((id) => !cards.has(id));
  log(`drew ${drawn.length} places; reading the ${unread.length} cards not read yet`);
  for (const [id, card] of await readCards(get, unread, log)) cards.set(id, card);

  const sheet: Sheet = {
    city, sha, api, read_at: readAt, seed, circle,
    regions: [...lists.values()].map((list) => ({ id: list.id, name: list.name })).sort((a, b) => a.id - b.id),
    strata,
    places: sheetPlaces(drawn, cards, { city, alignment: read.alignment, compare, view }),
  };
  const text = renderSheet(sheet);
  parseSheet(text);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the repository's quality folder
  mkdirSync(dir, { recursive: true });
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the repository's quality folder and a date
  writeFileSync(file, text);
  const judged = sheet.places.filter((place) => Object.values(place.checks).some((check) => check.verdict !== null)).length;
  process.stdout.write(`${file}: ${sheet.places.length} places in ${strata.length} strata, ${judged} with a verdict from the gold.\n`);
}

/** The city's latest sheet, by its date. */
function latestSheet(city: string): string {
  const dir = sheetsDir(city);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the repository's quality folder
  const names = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.yaml')).sort() : [];
  if (names.length === 0) throw new CityReadError(`No sheet in ${dir}: draw one first. ${USAGE}`, 2);
  return join(dir, names.at(-1)!);
}

function score(city: string, argv: string[]): void {
  const path = flag(argv, '--sheet') ?? latestSheet(city);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a sheet the person running the command names
  const sheet = parseSheet(readFileSync(path, 'utf8'));
  if (sheet.city !== city) throw new CityReadError(`${path} is ${sheet.city}'s sheet, not ${city}'s.`, 2);
  process.stdout.write(renderScore(sheet, scoreSheet(sheet)));
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const city = cityOrExit(process.argv, 'gold:quality');
  if (argv.includes('draw')) await draw(city, argv);
  else if (argv.includes('score')) score(city, argv);
  else throw new CityReadError(USAGE, 2);
}

// Only run main() when invoked directly, not when imported by a spec.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    if (err instanceof CityReadError) {
      console.error(err.message);
      process.exit(err.exitCode);
    }
    if (err instanceof SheetError) {
      console.error(err.message);
      process.exit(1);
    }
    console.error(err);
    process.exit(1);
  });
}
