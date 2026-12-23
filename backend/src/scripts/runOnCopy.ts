/**
 * The runs a branch's rule reaches, made on a copy of the database (#3459, ADR-0308):
 *
 *   ./scripts/rule-copy.sh run <name> <source id>...
 *   ./scripts/rule-copy.sh make <name>     calls it with --check, which only looks whether a run may start
 *
 * Each source runs as the admin panel starts it (`runSource`), with its pass and the steps after it,
 * one after another, and the command ends when they have. It refuses any database that is not a
 * branch's copy: the stand's runs start from its panel. It refuses a copy too that holds no whole copy
 * of a dump the runs read, as after a crash of the database: its runs would turn places away for what
 * they could not read, and the comparison would show that as the rule's doing. And it refuses while a
 * dump build or a geometry computation works anywhere on the server (`databasesAtWork`). It prints how each run ended and exits 1
 * where one did not end well, left no row, or had a step after it fail.
 */
import { runSource, sourceToRun } from '../controllers/admin/sourceRun.js';
import { pool } from '../db/index.js';
import { databasesAtWork } from '../services/dumps/heavyJobs.js';
import { copiesMissing } from '../services/dumps/runInputs.js';
import { copyToRunOn, sourcesAsked } from './runOnCopyArgs.js';

interface RunRow {
  id: number;
  source_id: number;
  name: string;
  status: string;
  read: string | null;
  minutes: number;
  errors: number;
}

async function newestLog(): Promise<number> {
  const { rows: [row] } = await pool.query<{ id: number }>('SELECT COALESCE(max(id), 0) AS id FROM experience_sync_logs');
  return row!.id;
}

async function runsSince(log: number): Promise<RunRow[]> {
  const { rows } = await pool.query<RunRow>(
    `SELECT l.id, l.source_id, s.name, l.status, (SELECT string_agg(key || ' ' || value, ', ' ORDER BY key) FROM jsonb_each_text(l.copies_read)) AS read,
            round(extract(epoch FROM l.completed_at - l.started_at) / 60)::int AS minutes,
            COALESCE(l.total_errors, 0) AS errors
       FROM experience_sync_logs l JOIN experience_sources s ON s.id = l.source_id
      WHERE l.id > $1 ORDER BY l.id`, [log],
  );
  return rows;
}

/** A run in one line; a record that failed stands as it did before, so the comparison cannot show it. */
function runLine({ id, name, status, minutes, read, errors }: RunRow): string {
  const unwritten = errors > 0 ? `, records that failed and stand as before: ${errors}` : '';
  return `${name}: ${status}, ${minutes} min (log ${id})${unwritten}, read ${read ?? 'no copy'}`;
}

async function main(argv: string[]): Promise<number> {
  // The runs' own code logs what it meets; stdout stays the command's.
  console.log = console.error.bind(console);
  const { rows: [here] } = await pool.query<{ database: string }>('SELECT current_database() AS database');
  copyToRunOn(here!.database);
  const asked = argv[0] === '--check' ? [] : sourcesAsked(argv);
  const missing = await copiesMissing();
  if (missing.length > 0) {
    throw new Error(`No run can be compared on ${here!.database}: it holds no whole copy of ${missing.join(', ')}. Build them on the stand under Public Dumps, then make the base and this copy again.`);
  }
  const working = await databasesAtWork();
  if (working.length > 0) {
    throw new Error(`A dump build or a geometry computation is at work in ${working.join(', ')}, and a run beside it could exhaust the host's memory. Try again when it is over.`);
  }
  if (asked.length === 0) return 0;
  const before = await newestLog();
  const done = new Set<number>();
  const failed: string[] = [];
  for (const sourceId of asked) {
    // A source whose pass has run by another's name has run already.
    if (done.has(sourceId)) continue;
    const { pass } = await sourceToRun(sourceId);
    failed.push(...await runSource(sourceId, null, {}));
    for (const id of pass) done.add(id);
  }
  const runs = await runsSince(before);
  for (const run of runs) process.stdout.write(`${runLine(run)}\n`);
  const unwritten = [...done].filter(id => !runs.some(run => run.source_id === id));
  if (unwritten.length > 0) process.stdout.write(`No run was written of source ${unwritten.join(', ')}: what stopped it is above.\n`);
  if (failed.length > 0) process.stdout.write(`Failed after the runs: ${failed.join('; ')}. The state after is not what the rule makes.\n`);
  const well = runs.every(({ status }) => status === 'success' || status === 'partial');
  return well && unwritten.length === 0 && failed.length === 0 ? 0 : 1;
}

main(process.argv.slice(2)).then(code => process.exit(code), (err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(2);
});
