/**
 * Which jobs of `ci.yml` the merge queue has already passed on what a push
 * brings to main (#3640).
 *
 * The queue rebases a pull request onto main, tests that commit and then moves
 * main to it, so the push starts `ci.yml` again on a commit it has answered
 * for. The `Changes` job of a push asks here first, and `gates.mjs` leaves out
 * the jobs named.
 *
 * The proof is the queue's own record. Its branch names the commit it tested
 * from (`gh-readonly-queue/main/pr-3646-<sha>`), so the runs are followed from
 * the pushed head back to main's tip before the push: one run for a pull
 * request merged alone, several where the queue merged a few at once, each
 * having tested its own share. A job counts as passed where every one of them
 * passed it, or skipped it because the map asked nothing of it (ADR-0062), and
 * at least one passed it.
 *
 * Whatever is not proven runs: a commit that reached main past the queue, a
 * job that was red or had not finished, an answer of GitHub that did not come.
 */

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** More than the queue merges at once (`max_entries_to_merge` is 5); a longer chain is not followed. */
const LONGEST_CHAIN = 10;

/** The commit a queue's branch says it was tested from, or null where the name is no such branch. */
export function testedFrom(branch) {
  return /^gh-readonly-queue\/main\/pr-\d+-([0-9a-f]{40})$/.exec(branch ?? '')?.[1] ?? null;
}

/**
 * The name each job reports under, by what the map calls it: the key its `if:`
 * reads (`job_trivy` starts `trivy-image`). A matrix job's name stops where the
 * part begins. The `Changes` job starts every other one and has no such key.
 */
export function jobNames(workflow) {
  const jobs = workflow.slice(workflow.search(/^jobs:$/m)).split(/^(?= {2}[\w-]+:$)/m).slice(1);
  return new Map(jobs.map((job) => [
    /^ {4}if: .*outputs\.job_(\w+) ==/m.exec(job)?.[1].replaceAll('_', '-') ?? /^ {2}([\w-]+):/.exec(job)[1],
    /^ {4}name: (.+)$/m.exec(job)[1].split('${{')[0],
  ]));
}

/** How one queue run answered for a job: `passed`, `skipped`, or null for anything else. */
function answerOf(jobs, name) {
  // A matrix job's parts are read together; a plain job's name is met whole.
  const parts = jobs.filter((job) => (name.endsWith('(') ? job.name.startsWith(name) : job.name === name));
  if (parts.length === 0) return null;
  if (parts.every((job) => job.conclusion === 'success')) return 'passed';
  return parts.every((job) => job.conclusion === 'skipped') ? 'skipped' : null;
}

/** The ids of the jobs that every run of the chain passed or had no reason to run, and one passed. */
export function passedJobs(chain, names) {
  // A `Changes` job that failed ran everything, and one that never ended decided nothing.
  if (chain.length === 0 || chain.some((jobs) => answerOf(jobs, names.get('changes')) !== 'passed')) return [];
  return [...names].filter(([id, name]) => {
    if (id === 'changes') return false;
    const answers = chain.map((jobs) => answerOf(jobs, name));
    return answers.every(Boolean) && answers.includes('passed');
  }).map(([id]) => id);
}

/**
 * The queue runs from `head` back to `before`, as their jobs, or an empty list
 * where they do not lead there. `runOf(sha)` is the queue's run of a commit,
 * `jobsOf(run)` its jobs.
 */
export function chainOf({ head, before, runOf, jobsOf }) {
  const chain = [];
  for (let at = head; at !== before;) {
    const run = chain.length < LONGEST_CHAIN ? runOf(at) : null;
    const from = testedFrom(run?.head_branch);
    if (!from) return [];
    chain.push(jobsOf(run));
    at = from;
  }
  return chain;
}

function main([head, before]) {
  if (![head, before].every((sha) => /^[0-9a-f]{40}$/.test(sha ?? ''))) {
    console.error('usage: queue-passed.mjs <pushed head> <main before the push>   (whole shas)');
    process.exit(2);
  }
  const repo = process.env.GITHUB_REPOSITORY ?? 'uncovering-world/track-your-regions';
  const api = (path) => JSON.parse(execFileSync('gh', ['api', `repos/${repo}/actions/${path}`], { encoding: 'utf8', timeout: 30_000 }));
  const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  try {
    const chain = chainOf({
      head, before,
      runOf: (sha) => api(`workflows/ci.yml/runs?event=merge_group&head_sha=${sha}`).workflow_runs[0],
      jobsOf: (run) => api(`runs/${run.id}/jobs?per_page=100`).jobs,
    });
    console.log(passedJobs(chain, jobNames(workflow)).join(','));
  } catch (error) {
    // Unread is unproven: every job the map asks for runs.
    console.error(`The merge queue's runs were not read, so nothing is left out: ${error.message}`);
    console.log('');
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
