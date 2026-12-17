/**
 * Prints which places of other kinds a change to a kind's classes moves in
 * the surroundings tier, before the change merges (#3095,
 * `docs/tech/filling-a-kind.md` § 11.3): the pass's surroundings pool built
 * without the change and with it, by this checkout's code
 * (`services/sync/places/surroundingsDryRun.ts`).
 *
 *   npm --prefix backend run surroundings:dry-run -- --without <source id>
 *       adding a kind: this checkout's pool without the classes of that
 *       source's kind, against the whole pool
 *   npm --prefix backend run surroundings:dry-run -- --save-members <file>
 *       on the base checkout: write its pool's members to <file>
 *   npm --prefix backend run surroundings:dry-run -- --before <file> [--changed <source id>]...
 *       changing a kind's classes: the pool of the members the base saved,
 *       against this checkout's; the places of the changed sources are left out
 *
 * It writes nothing. Every connection takes the role pg_read_all_data, which
 * reads every table and writes none: a read-only transaction would also refuse
 * the session's temporary table the pool is built in. The connection is the
 * checkout's .env, as for every script here; on the development machine
 * that is the dev stack's database. It builds the whole pool twice (19 minutes
 * and 2.3 GB at its peak on 2026-12-17): a heavy run, which a branch asks of the
 * dev stack's keeper (ADR-0223 decision 2).
 */

import { config } from 'dotenv';
import { readFile, writeFile } from 'fs/promises';
import { resolve } from 'path';
import { parseDryRunArgs, type DryRunArgs } from './surroundingsDryRunArgs.js';

// The command line is read before the database is asked anything: a line it cannot read stops here.
let args: DryRunArgs;
try {
  args = parseDryRunArgs(process.argv.slice(2));
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

config({ path: resolve(process.cwd(), '.env') });
config({ path: resolve(process.cwd(), '../.env') });

/** The role every connection takes: it reads every table and is refused any write to one. */
const READER_ROLE = 'pg_read_all_data';
process.env.PGOPTIONS = `-c role=${READER_ROLE}`;
// A read-only preview would replace the role with a read-only transaction, in which no temporary table can be built.
delete process.env.PREVIEW_READ_ONLY;

const { pool } = await import('../db/index.js');
const { savedMembersOf, surroundingsDryRun } = await import('../services/sync/places/surroundingsDryRun.js');

const log = (message: string) => console.error(`[Surroundings dry run] ${message}`);
// The report alone goes to standard output, ready to paste: what the pass's steps log goes with the progress.
const report = (lines: string[]) => process.stdout.write(`${lines.join('\n')}\n`);
console.log = console.error;

try {
  const role = await pool.query<{ current_user: string }>('SELECT current_user');
  if (role.rows[0]?.current_user !== READER_ROLE) throw new Error(`The connection is not the role ${READER_ROLE}: nothing is read`);
  if (args.mode === 'save') {
    const members = await savedMembersOf(log);
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the file the person running it named
    await writeFile(args.file, `${JSON.stringify(members)}\n`);
    log(`Wrote the pool's members to ${args.file}: ${members.classes.length} classes, ${members.items.length} items named beside them`);
  } else {
    const change = args.mode === 'without'
      ? { without: args.sourceId }
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- the file the person running it named
      : { before: JSON.parse(await readFile(args.file, 'utf8')) as Awaited<ReturnType<typeof savedMembersOf>>, changed: args.changed };
    report(await surroundingsDryRun(change, log));
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
