#!/usr/bin/env node
/**
 * Waits on a pull request until something on it asks for action, says what,
 * and exits (#3190).
 *
 *   node scripts/pr-watch.mjs <number> [--since <ISO time>] [--max-minutes N]
 *
 * It is how a session waits on its own pull request (`/pr-create` § 8): run in
 * the background (Claude Code: Bash with `run_in_background`), it costs nothing
 * while it waits and its exit is the one notification. A background command
 * survives a context compaction, but not the end of the session: after a resume
 * it is started again.
 *
 * It wakes on every state a session acts on, never on the happy path alone,
 * since a silent wait reads as "still running":
 *   - the pull request merged or closed, or it left the merge queue unmerged;
 *   - a conflict with main (DIRTY), a check that failed, an unresolved thread
 *     whose last word is not the author's, or is the author's and has stood
 *     unanswered for 30 minutes; while a review round is open these wait for
 *     its end and are listed with it, since the wave that follows a round
 *     covers everything gathered by then (`/pr-create` § 8);
 *   - the review round is over: the claude[bot] summary that names a commit
 *     (`Reviewed <sha>`) is newer than the round's start, and CodeRabbit's status
 *     on the head is not `pending` (or has been for 30 minutes), or there has
 *     been none for five minutes;
 *   - the review run ended with no summary (an error), or a `/review` drew no
 *     answer from the bot within five minutes (the ask was not admitted);
 *   - a comment or review by anyone else, newer than the round's start;
 *   - CLEAN, no check running and no review asked since the last summary;
 *   - BLOCKED, no check running, no unresolved thread and no review asked: a
 *     hold this script does not model, looked at by hand.
 * A pull request in the merge queue wakes only when it merges or leaves it.
 *
 * The round starts at the latest of: the pull request's opening, the author's
 * last `/review` comment, the author's last "Review round N — dispositions"
 * comment, and `--since`. The author is the account that opened it; sessions
 * post as that account. A wake prints the command that waits on from it, with
 * `--since` set to the time of that read: what was read then counts as seen,
 * while a state that still asks for action (a failed check, an open thread)
 * wakes it again.
 *
 * Exit status: 0 on a wake, 3 when --max-minutes (default 55) passed with
 * nothing to act on (it prints what it still waits for; start it again), 2 when
 * GitHub could not be read ten times running or the arguments are wrong.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const OWNER = 'uncovering-world';
const REPO = 'track-your-regions';
const STALE_MS = 30 * 60 * 1000;

const QUERY = `query($n:Int!){repository(owner:"${OWNER}",name:"${REPO}"){pullRequest(number:$n){
 number state mergeStateStatus headRefOid createdAt author{login}
 mergeQueueEntry{state}
 comments(last:100){nodes{author{login} createdAt updatedAt url body}}
 reviews(last:50){nodes{author{login} state submittedAt url body}}
 reviewThreads(first:100){nodes{isResolved path line comments(last:1){nodes{author{login} createdAt url}}}}
 commits(last:1){nodes{commit{statusCheckRollup{contexts(first:100){nodes{
   __typename ... on CheckRun{name status conclusion} ... on StatusContext{context state description createdAt}}}}}}}}}}`;

const FAILED = new Set(['FAILURE', 'TIMED_OUT', 'CANCELLED', 'STARTUP_FAILURE', 'ACTION_REQUIRED', 'ERROR']);
// A review run that fails rewrites its progress comment to this header
// (claude-code-action's updateCommentBody), its job link kept.
const RUN_FAILED = /^\*\*Claude encountered an error/;
const CODERABBIT_ITEMS = /Actionable comments posted: [1-9]|Outside diff range|Nitpick comments|Duplicate comments/;
const VERDICT = /Reviewed [0-9a-f]{40}/;
const ROUND_COMMENT = /^Review round \d+ — dispositions/;

const oneLine = (text, max) => text.replace(/\s+/g, ' ').trim().slice(0, max);
const latest = (...dates) => dates.filter(Boolean).sort().at(-1);

/** The checks on the head: each one's name and whether it runs, failed or passed. */
function checksOf(pr) {
  const nodes = pr.commits.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? [];
  return nodes.map((c) => c.__typename === 'CheckRun'
    ? { name: c.name, running: c.status !== 'COMPLETED', failed: FAILED.has(c.conclusion) }
    : { name: c.context, running: c.state === 'PENDING', failed: FAILED.has(c.state), status: c });
}

const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');
const MINUTE = 60 * 1000;

/** The round as the comments tell it: when it started, the asks, the last summary. */
function roundOf(pr, since) {
  const me = pr.author.login;
  const comments = pr.comments.nodes.filter((c) => c.author);
  const mine = comments.filter((c) => c.author.login === me);
  const asks = mine.filter((c) => c.body.trim() === '/review').map((c) => c.createdAt);
  const rounds = mine.filter((c) => ROUND_COMMENT.test(c.body)).map((c) => c.createdAt);
  const verdict = comments.filter((c) => c.author.login === 'claude' && VERDICT.test(c.body)).at(-1);
  // What opened the round: the pull request's opening, a `/review`, or the
  // round comment (on a `review-on-push` pull request the push that follows it
  // asks, and no `/review` is posted).
  const opened = latest(pr.createdAt, asks.at(-1), rounds.at(-1));
  return {
    me, comments, asks, verdict, opened,
    start: latest(opened, since),
    askedSinceVerdict: asks.some((at) => !verdict || at > verdict.createdAt),
    summarised: Boolean(verdict) && verdict.createdAt > opened,
  };
}

/** A conflict, a failed check, a thread waiting on the author or gone quiet. */
function stateWakes(pr, n, checks, me, now) {
  const wakes = [];
  if (pr.mergeStateStatus === 'DIRTY') wakes.push(`${n} conflicts with main: rebase`);
  const failed = checks.filter((c) => c.failed).map((c) => c.name);
  if (failed.length) wakes.push(`${n} failed checks: ${failed.join(', ')}`);
  for (const t of pr.reviewThreads.nodes.filter((x) => !x.isResolved)) {
    const last = t.comments.nodes[0];
    if (last.author?.login !== me) wakes.push(`${n} unanswered thread ${t.path}:${t.line ?? ''} by ${last.author?.login} ${last.url}`);
    else if (now - Date.parse(last.createdAt) > STALE_MS) wakes.push(`${n} thread with the author's reply last for 30 min: resolve it if /pr-create § 8 allows, or ask again ${last.url}`);
  }
  return wakes;
}

/** The review round over, its run ended without a summary, or its ask unanswered. */
function roundWakes(n, round, coderabbit, coderabbitDone, now) {
  const { comments, verdict, start } = round;
  const wakes = [];
  if (verdict && verdict.createdAt > start && coderabbitDone) {
    const said = coderabbit ? `CodeRabbit ${coderabbit.state.toLowerCase()} (${coderabbit.description})` : 'no CodeRabbit status';
    wakes.push(`${n} review round over, ${said}: ${verdict.url}\n    ${oneLine(verdict.body, 400)}`);
  }
  const ended = comments.filter((c) => c.author.login === 'claude' && c.updatedAt > start && RUN_FAILED.test(c.body.trim()));
  for (const c of ended) wakes.push(`${n} the review run ended with no summary: ${c.url}`);
  const ask = round.asks.at(-1);
  if (ask && now - Date.parse(ask) > 5 * MINUTE && !comments.some((c) => c.author.login === 'claude' && c.createdAt >= ask)) {
    wakes.push(`${n} the /review of ${ask} drew no answer in five minutes: read the review workflow's if: before asking again`);
  }
  return wakes;
}

/**
 * Anyone else's comment or review since the round started. The bots' own
 * notices (CodeRabbit's walkthrough and rate-limit comments, a review with no
 * items, code scanning's review) ask nothing; their findings arrive as threads,
 * a CodeRabbit review with items, a check or the summary.
 */
function otherWakes(pr, n, round) {
  const bots = new Set([round.me, 'claude', 'coderabbitai', 'github-advanced-security']);
  const said = (r) => !bots.has(r.author.login) || (r.author.login === 'coderabbitai' && CODERABBIT_ITEMS.test(r.body));
  return [
    ...round.comments.filter((c) => !bots.has(c.author.login)).map((c) => ({ who: c.author.login, at: c.updatedAt, url: c.url })),
    ...pr.reviews.nodes.filter((r) => r.author && said(r)).map((r) => ({ who: r.author.login, at: r.submittedAt, url: r.url })),
  ].filter((e) => e.at > round.start).map((e) => `${n} new from ${e.who}: ${e.url}`);
}

/** Nothing running and nothing asked since the last summary: ready, or held by what this does not model. */
function settledWakes(pr, n, verdict) {
  if (pr.mergeStateStatus === 'CLEAN') {
    const on = verdict.body.includes(`Reviewed ${pr.headRefOid}`) ? 'the head' : 'an earlier head: check the diff since it';
    return [`${n} CLEAN, the last summary names ${on}; read it, then the sweep (/pr-create § 8 Done)`];
  }
  if (pr.mergeStateStatus === 'BLOCKED' && !pr.reviewThreads.nodes.some((t) => !t.isResolved)) {
    return [`${n} BLOCKED with no check running and no open thread: look by hand`];
  }
  return [];
}

/**
 * What on this pull request asks for action now: one line each, or none while
 * it is right to keep waiting. `since` counts what came before it as seen;
 * `wasQueued` says an earlier read found it in the merge queue.
 */
export function assess(pr, { now, since, wasQueued = false }) {
  const n = `#${pr.number}`;
  if (pr.state !== 'OPEN') return [`${n} ${pr.state.toLowerCase()}`];
  if (pr.mergeQueueEntry) {
    return pr.mergeQueueEntry.state === 'UNMERGEABLE' ? [`${n} the merge queue reports it unmergeable`] : [];
  }
  if (wasQueued) return [`${n} left the merge queue unmerged: read why (a failed merge-group run, a conflict)`];

  const round = roundOf(pr, since);
  const checks = checksOf(pr);
  const coderabbit = checks.find((c) => c.name === 'CodeRabbit')?.status;
  // No status five minutes into the round: CodeRabbit is not reviewing this head.
  const coderabbitDone = coderabbit
    ? coderabbit.state !== 'PENDING' || now - Date.parse(coderabbit.createdAt) > STALE_MS
    : now - Date.parse(round.opened) > 5 * MINUTE;
  // Until both bots have finished, a thread or a red check waits for the
  // round's end: the wave that follows covers everything gathered by then
  // (/pr-create § 8). A wake of the round itself (its end, a failed run, an
  // unanswered ask) lets them through.
  const roundOpen = !(round.summarised && coderabbitDone);
  const roundWakesNow = roundWakes(n, round, coderabbit, coderabbitDone, now);
  const wakes = [
    ...(roundOpen && !roundWakesNow.length ? [] : stateWakes(pr, n, checks, round.me, now)),
    ...roundWakesNow,
    ...otherWakes(pr, n, round),
  ];
  const running = checks.some((c) => c.running && c.name !== 'CodeRabbit');
  if (wakes.length || running || !coderabbitDone || round.askedSinceVerdict || !round.verdict) return wakes;
  return settledWakes(pr, n, round.verdict);
}

/** What a pull request with nothing to act on is still waiting for. */
export function waitingFor(pr) {
  if (pr.mergeQueueEntry) return `the merge queue (${pr.mergeQueueEntry.state.toLowerCase()})`;
  const running = checksOf(pr).filter((c) => c.running).map((c) => c.name);
  return running.length ? `running: ${running.join(', ')}` : `the review summary (merge state ${pr.mergeStateStatus.toLowerCase()})`;
}

/** gh's arguments for the one read `assess()` needs. */
export function readArgs(number) {
  return ['api', 'graphql', '-F', `n=${number}`, '-f', `query=${QUERY}`, '--jq', '.data.repository.pullRequest'];
}

function read(number) {
  const out = execFileSync('gh', readArgs(number),
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return JSON.parse(out);
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** The arguments, or null when they are not a pull request number and valid options. */
function parse(args) {
  const option = (name) => { const at = args.indexOf(name); return at === -1 ? undefined : args[at + 1]; };
  const number = Number(args[0]);
  const maxMinutes = Number(option('--max-minutes') ?? 55);
  const since = option('--since');
  const valid = Number.isInteger(number) && number >= 1 && maxMinutes > 0 && (since === undefined || !Number.isNaN(Date.parse(since)));
  return valid ? { number, maxMinutes, since: since && iso(Date.parse(since)) } : null;
}

/** One read: the pull request, or null when GitHub did not answer. */
function tryRead(number) {
  try {
    return read(number);
  } catch {
    return null;
  }
}

function nextLine(number, at) {
  return at ? `next: node scripts/pr-watch.mjs ${number} --since ${at}` : `next: node scripts/pr-watch.mjs ${number}`;
}

/** One read and its verdict: the exit and what to print, or null to keep waiting. */
function poll(number, since, seen) {
  const at = iso(Date.now());
  const pr = tryRead(number);
  if (!pr) {
    seen.failures += 1;
    return seen.failures >= 10
      ? { code: 2, out: `#${number} could not be read from GitHub ten times running (network, or gh auth status)` }
      : null;
  }
  seen.failures = 0;
  const wakes = assess(pr, { now: Date.parse(at), since, wasQueued: seen.wasQueued });
  seen.last = pr;
  seen.wasQueued ||= Boolean(pr.mergeQueueEntry);
  if (!wakes.length) return null;
  if (pr.state === 'OPEN') wakes.push(nextLine(number, at));
  return { code: 0, out: wakes.join('\n') };
}

/**
 * Reads the pull request once a minute until something asks for action (exit
 * 0), the time is up (3) or GitHub failed ten reads running (2).
 */
async function watch({ number, maxMinutes, since }) {
  const until = Date.now() + maxMinutes * MINUTE;
  const seen = { wasQueued: false, failures: 0, last: null };
  for (;;) {
    const result = poll(number, since, seen);
    if (result) {
      console.log(result.out);
      return result.code;
    }
    if (Date.now() >= until) {
      const what = seen.last ? waitingFor(seen.last) : 'a first read';
      console.log(`#${number} nothing to act on after ${maxMinutes} min; still waiting for ${what}.\n${nextLine(number, since)}`);
      return 3;
    }
    await sleep(MINUTE);
  }
}

async function main(args) {
  const options = parse(args);
  if (options) return watch(options);
  console.error('usage: node scripts/pr-watch.mjs <number> [--since <ISO time>] [--max-minutes N]');
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)));
