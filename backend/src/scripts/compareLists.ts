/**
 * What the catalogue holds of the hand-made lists, kept in a file, and what two such files differ in
 * (#3459, ADR-0308):
 *
 *   ./scripts/catalogue-coverage.sh state <file>                    keep what the active database holds now
 *   ./scripts/catalogue-coverage.sh state <file> --database <name>  the same of another one, a branch's copy
 *   ./scripts/catalogue-coverage.sh diff <before> <after> [--whole] [--other-data]   print the difference in Markdown
 *
 * `state` reads the database and writes nothing to it. `diff` reads the two files alone; a list of
 * more than twenty lines is cut, as a pull request's description takes it, unless `--whole` is given.
 * Two states over other lists or another copy of Wikidata are refused, since a difference would not be
 * the rule's; `--other-data` compares what both ask alike, to see what the data did.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PoolClient } from 'pg';
import { listsDiff, NotComparableError } from '../controllers/admin/catalogueCoverage/listsDiff.js';
import { renderListsDiff } from '../controllers/admin/catalogueCoverage/listsDiffText.js';
import { listsState, STATE_VERSION, type ListsState, type StateOrigin } from '../controllers/admin/catalogueCoverage/listsState.js';
import { readLoadedLists } from '../controllers/admin/catalogueCoverage/listQueries.js';
import { readOffered } from '../controllers/admin/catalogueCoverage/offeredQueries.js';
import { coverageReport } from '../controllers/admin/catalogueCoverage/report.js';
import { copiesAreHeld } from '../services/dumps/swapGuard.js';
import { defaultCoverageDir } from '../services/catalogueCoverage/files.js';
import { CityReadError, readCityWith, readGold, readOnly, reportOf } from './goldStandardCompare.js';

const USAGE = 'scripts/catalogue-coverage.sh state <file> [--database <name>] | diff <before> <after> [--whole] [--other-data]';

// eslint-disable-next-line sonarjs/no-os-command-from-path -- a developer's command run by hand, and git is wherever their machine keeps it
const git = (args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();

/** The commit of the code that reads, with `+` where the checkout holds changes that commit does not. */
function commitRead(): string {
  return git(['rev-parse', '--short=9', 'HEAD']) + (git(['status', '--porcelain', '--untracked-files=no']) === '' ? '' : '+');
}

async function originOf(client: PoolClient): Promise<StateOrigin> {
  // The first statement of the snapshot: what those steps wrote is in it whole, or the lock is held still.
  if (await copiesAreHeld(client)) throw new CityReadError('A run or the steps after one are at work: read it once they are over.', 1);
  const { rows: [row] } = await client.query<{ database: string; running: number[] | null; last_run: number | null; wikidata: string | null }>(`
    SELECT current_database() AS database,
           (SELECT array_agg(id ORDER BY id) FROM experience_sync_logs WHERE status = 'running') AS running,
           (SELECT max(id) FROM experience_sync_logs WHERE status <> 'running' AND mode = 'live') AS last_run,
           (SELECT to_char(max(dump_date), 'YYYY-MM-DD') FROM wikidata_subset_builds) AS wikidata`);
  if (row!.running) throw new CityReadError(`Run ${row!.running.join(', ')} is writing the catalogue: read it once the run is over.`, 1);
  return {
    at: new Date().toISOString(), commit: commitRead(), command: './scripts/catalogue-coverage.sh state',
    database: row!.database, lastRun: row!.last_run, wikidata: row!.wikidata,
  };
}

/** The client with its statements put one after another: the report asks several at once, and a client answers one. */
function oneAtATime(client: PoolClient): Pick<PoolClient, 'query'> {
  let last: Promise<unknown> = Promise.resolve();
  const query = (text: string, values?: unknown[]) => {
    const answer = last.then(() => client.query(text, values));
    last = answer.catch(() => undefined);
    return answer;
  };
  return { query: query as PoolClient['query'] };
}

/** A city's gold as one digest of its files, by name. */
function goldAsks(city: string): string {
  const dir = join(defaultCoverageDir(), 'gold', city);
  const digest = createHash('sha256');
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a folder of the repository's own gold standard
  for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(name => name.endsWith('.yaml')).sort()) {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a file of that folder
    digest.update(`${file}\n`).update(readFileSync(join(dir, file)));
  }
  return digest.digest('hex').slice(0, 12);
}

async function save(file: string): Promise<void> {
  // The reading's own code logs what it meets; stdout stays the command's.
  console.log = console.error.bind(console);
  const gold = readGold();
  const state = await readOnly(async client => {
    const origin = await originOf(client);
    const report = await coverageReport(undefined, oneAtATime(client));
    if (report.regions.length === 0) throw new CityReadError('No surveyed region is loaded: run scripts/catalogue-coverage.sh load first.', 1);
    const names = [...gold.gold.declared.keys()].sort();
    const lists = { ...await readLoadedLists(client), gold: Object.fromEntries(names.map(city => [city, goldAsks(city)])) };
    const cities = [];
    for (const city of names) cities.push(reportOf(await readCityWith(client, gold, city)));
    return listsState(origin, lists, report, cities, await readOffered(client));
  });
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the file the person who runs the command names
  writeFileSync(file, JSON.stringify(state));
  console.error(`kept ${state.surveys.length} survey entries, ${state.misses.length} tops not offered, ${Object.keys(state.gold).length} gold cities and ${state.offered.length} offered rows in ${file}`);
}

function readState(file: string): ListsState {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the file the person who runs the command names
  const state = JSON.parse(readFileSync(file, 'utf8')) as ListsState;
  if (state.version !== STATE_VERSION) throw new NotComparableError(`${file} is a state of version ${state.version}, and this checkout reads ${STATE_VERSION}: read it again.`);
  return state;
}

async function main(argv: string[]): Promise<void> {
  const [whole, otherData] = [argv.includes('--whole'), argv.includes('--other-data')];
  const [command, ...files] = argv.filter(arg => !['--whole', '--other-data'].includes(arg));
  if (command === 'state' && files.length === 1) return save(files[0]!);
  if (command === 'diff' && files.length === 2) {
    const [before, after] = files.map(readState) as [ListsState, ListsState];
    process.stdout.write(renderListsDiff(listsDiff(before, after, otherData), before, after, whole));
    return undefined;
  }
  throw new CityReadError(`Usage: ${USAGE}`, 2);
}

main(process.argv.slice(2)).catch((err) => {
  if (!(err instanceof CityReadError || err instanceof NotComparableError)) console.error(err);
  else console.error(err.message);
  process.exit(err instanceof CityReadError ? err.exitCode : 1);
});
