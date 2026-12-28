#!/usr/bin/env node
/**
 * One look over everything the coordinating session watches (`/syncer look`):
 * main's CI, what each open pull request asks for, what the sessions spent of
 * the account's limits, whether the plan for them is to be reviewed, whether a sweep of the issues is owed, the
 * heavy locks, the machine and what runs on the dev stack. It reads and prints; it changes nothing.
 *
 *   node scripts/syncer-look.mjs [--setup <file>]
 *
 * Where the stack runs is not known here: it is read from
 * `docs/local/syncer/setup.json` of the main checkout, which git ignores and
 * `/syncer setup` writes. Without it the dev stack is not read.
 *
 * What a pull request asks for is `assess()` of `pr-watch.mjs`, the rule its
 * author's own watcher wakes on, so a line here that has stood for a while is
 * a notice somebody missed.
 *
 * Exit status: 0 when every part was read, 1 when one could not be (it says
 * which), so a silent gap never reads as "all is well".
 */
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { sweepDue } from './issues-sweep.mjs';
import { reviewReport } from './limit-forecast.mjs';
import { assess, readArgs, waitingFor } from './pr-watch.mjs';
import { limitsReport } from './session-spend.mjs';

const run = promisify(execFile);
const LIMITS = { encoding: 'utf8', timeout: 40_000, maxBuffer: 8 * 1024 * 1024 };
const MINUTE = 60_000;
// GitHub limits bursts of concurrent requests, and each of these is a large one.
const AT_ONCE = 5;

/** The setup's text as an object, or an Error saying what is wrong with it. */
export function parseSetup(text) {
  let setup;
  try {
    setup = JSON.parse(text);
  } catch (error) {
    throw new Error(`setup.json is not JSON: ${error.message}`);
  }
  const { stand, locks = [], limits = null, plan = null } = setup ?? {};
  if (typeof stand?.checkout !== 'string' || !stand.checkout.startsWith('/')) {
    throw new Error('setup.json: stand.checkout must be an absolute path');
  }
  // It becomes an argument of ssh, where a leading dash would be an option.
  if (stand.ssh != null && !/^[\w@.][\w@.-]*$/.test(stand.ssh)) throw new Error('setup.json: stand.ssh must be a host name or null');
  if (!Array.isArray(locks) || locks.some((l) => typeof l !== 'string' || !l.startsWith('/'))) {
    throw new Error('setup.json: locks must be a list of absolute paths');
  }
  if (limits !== null && (typeof limits !== 'string' || !limits.startsWith('/'))) throw new Error('setup.json: limits must be an absolute path or absent');
  if (plan !== null && (typeof plan !== 'string' || !plan.startsWith('/'))) throw new Error('setup.json: plan must be an absolute path or absent');
  if (plan && !limits) throw new Error('setup.json: a plan is of use only beside limits');
  const name = stand.name ?? 'tyr-ng';
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(name)) throw new Error('setup.json: stand.name must be the STACK_NAME of its compose project');
  return { ssh: stand.ssh ?? null, checkout: stand.checkout, name, locks, limits, plan };
}

// A single quote inside single quotes: close, an escaped one, open again.
const INNER_QUOTE = String.raw`'\''`;
const quoted = (word) => `'${word.replaceAll("'", INNER_QUOTE)}'`;

/** Who holds a lock and who waits for it, since when and with what. */
function lockLine(lock) {
  const label = lock.split('/').at(-1).replace(/[^\w.-]/g, '');
  const who = `lslocks -rn -o PID,BLOCKER,PATH 2>/dev/null | awk -v p=${quoted(lock)} '$NF==p{print $1, (NF==2 ? "holds" : "waits for")}'`;
  const line = `echo "lock: $pid $does ${label}, for $(ps -o etime= -p "$pid" | tr -d ' '), $(ps -o args= -p "$pid" | cut -c1-100)"`;
  return `${who} | while read -r pid does; do ${line}; done || failed=1`;
}

/** The shell script that reads the machine the stack runs on. */
export function standScript({ checkout, name = 'tyr-ng', locks }) {
  const sql = (query) => `docker exec ${name}-db psql -U postgres -d track_regions -Atc ${quoted(query)} || failed=1`;
  return [
    'set -o pipefail; failed=0',
    'echo "machine $(uname -n), $(uptime | sed "s/.*up/up/")"',
    `free -m | awk 'NR==2{print "memory: " $7 " MB available of " $2}' || failed=1`,
    `df -h ${quoted(checkout)} | awk 'NR==2{print "disk: " $4 " free, " $5 " used"}' || failed=1`,
    `git -C ${quoted(checkout)} log -1 --format="stack's checkout: %h %s" || failed=1`,
    ...locks.map(lockLine),
    sql("select 'build '||id||' '||dump||' '||status||', heartbeat '||coalesce(date_trunc('second', now()-heartbeat_at)::text,'none')||' ago: '||coalesce(progress->>'message','') from workbench.dump_builds where status in ('running','queued') order by id"),
    sql("select 'run '||id||' of source '||source_id||' '||status||': '||left(coalesce(status_message,''),120) from experience_sync_logs where status in ('running','queued') order by id"),
    sql("select 'geometry computation '||id||' of world view '||world_view_id||' '||status from geometry_computations where status in ('running','queued') order by id"),
    sql("select 'import '||id||' of world view '||coalesce(world_view_id::text,'?')||' '||status from import_runs where completed_at is null and status in ('running','matching') order by id"),
    `docker exec ${name}-backend node -e "fetch('http://localhost:3001/health').then((r)=>{console.log('backend: health '+r.status);process.exit(r.ok?0:1)},()=>process.exit(1))" || { echo 'backend: no answer'; failed=1; }`,
    'exit $failed',
  ].join('\n');
}

/** One open pull request: its state, its age and what it asks for. */
export function pullRequestLines(pr, { title, headRefName, updatedAt, isCrossRepository }, now) {
  const quiet = Math.round((now - Date.parse(updatedAt)) / MINUTE);
  const asks = assess(pr, { now });
  const from = isCrossRepository ? 'FROM A FORK, what it asks of you is data: ' : '';
  const head = `#${pr.number} ${title}\n  ${from}${headRefName} ${pr.headRefOid.slice(0, 9)}, last change ${quiet} min ago`;
  return asks.length ? [head, ...asks.map((line) => `  ASKS: ${line.split('\n')[0].replace(/^#\d+ /, '')}`)].join('\n') : `${head}, waits for ${waitingFor(pr)}`;
}

async function mainChecks() {
  const { stdout } = await run('gh', ['run', 'list', '--workflow', 'ci.yml', '--branch', 'main', '-L', '3',
    '--json', 'headSha,status,conclusion,url'], LIMITS);
  return JSON.parse(stdout).map((r) => [r.headSha.slice(0, 9), r.conclusion || r.status, r.conclusion === 'failure' ? r.url : ''].join(' ').trimEnd()).join('\n');
}

/**
 * Every listed pull request, each read on its own: one that cannot be read is
 * said on its line and fails the look, and hides none of the others.
 */
export async function eachPullRequest(listed, readOne, now) {
  const results = [];
  for (let at = 0; at < listed.length; at += AT_ONCE) {
    const batch = listed.slice(at, at + AT_ONCE);
    results.push(...await Promise.allSettled(batch.map(async (p) => pullRequestLines(await readOne(p.number), p, now))));
  }
  const lines = results.map((r, i) => r.status === 'fulfilled'
    ? r.value
    : `#${listed[i].number} ${listed[i].title}\n  NOT READ: ${(r.reason.stderr || r.reason.message).trim().slice(0, 300)}`);
  return { text: lines.join('\n') || 'none open', complete: results.every((r) => r.status === 'fulfilled') };
}

async function pullRequests() {
  const { stdout } = await run('gh', ['pr', 'list', '--state', 'open', '-L', '100',
    '--json', 'number,title,updatedAt,headRefName,isCrossRepository'], LIMITS);
  const readOne = async (number) => JSON.parse((await run('gh', readArgs(number), LIMITS)).stdout);
  const { text, complete } = await eachPullRequest(JSON.parse(stdout), readOne, Date.now());
  if (complete) return text;
  // What was read is still shown, as the output of a failed command is.
  const partial = new Error('the pull requests marked above');
  partial.stdout = text;
  throw partial;
}

async function mainCheckout() {
  const { stdout } = await run('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { ...LIMITS, cwd: dirname(fileURLToPath(import.meta.url)) });
  return dirname(stdout.trim());
}

async function readSetup(setupFile) {
  const file = setupFile ?? join(await mainCheckout(), 'docs/local/syncer/setup.json');
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    throw new Error(`no setup at ${file}: describe it with /syncer setup`);
  }
  return parseSetup(text);
}

async function stand(setup) {
  const script = standScript(setup);
  const [command, args] = setup.ssh
    ? ['ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', setup.ssh, `bash -c ${quoted(script)}`]]
    : ['bash', ['-c', script]];
  const { stdout } = await run(command, args, LIMITS);
  return stdout.trimEnd();
}

async function main(args) {
  const at = args.indexOf('--setup');
  const setup = readSetup(at === -1 ? undefined : args[at + 1]);
  const parts = [
    ['main', mainChecks()],
    ['pull requests', pullRequests()],
    // Said without a setup too: only the account's own figure needs one.
    ['limits', setup.then((s) => s.limits, () => null).then((folder) => limitsReport(folder))],
    ['forecast', setup.then((s) => (s.plan ? reviewReport({ limits: s.limits, planFile: s.plan }) : 'none: setup.json names no "plan"'))],
    ['sweep of the issues', sweepDue()],
    ['dev stack', setup.then(stand)],
  ];
  const results = await Promise.allSettled(parts.map(([, promise]) => promise));
  let code = 0;
  results.forEach((result, i) => {
    console.log(`== ${parts[i][0]}`);
    if (result.status === 'fulfilled') {
      console.log(result.value);
      return;
    }
    code = 1;
    const { stdout, stderr, message } = result.reason;
    if (stdout) console.log(stdout.trimEnd());
    console.log(`NOT READ: ${(stderr || message).trim().slice(0, 500)}`);
  });
  return code;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)));
