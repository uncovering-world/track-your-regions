/** What a push to main need not run again (#3640), on merges of 2026-12-26. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chainOf, jobNames, passedJobs, testedFrom } from './queue-passed.mjs';
import { decide, GATES, githubOutputs, withoutPassed } from './gates.mjs';
import { repoFile } from './repo-root.mjs';

const names = jobNames(readFileSync(repoFile('.github/workflows/ci.yml'), 'utf8'));
const sha = (letter) => letter.repeat(40);
const queued = (from) => ({ head_branch: `gh-readonly-queue/main/pr-3646-${from}` });
const PARTS = ['curator-1-of-3', 'curator-2-of-3'];

/** One queue run's jobs: every lane passed, but for the conclusions given. */
const run = (changed = {}) => [
  ...[...names].filter(([id]) => id !== 'api-contract').map(([id, name]) => ({ name, conclusion: changed[id] ?? 'success' })),
  ...PARTS.map((part) => ({ name: `API Contract (${part})`, conclusion: changed[part] ?? 'success' })),
];

describe('the merge queue’s runs behind a push', () => {
  it('reads the tested base off the queue’s branch, and off nothing else', () => {
    expect(testedFrom(queued(sha('a')).head_branch)).toBe(sha('a'));
    expect(testedFrom(`feature/gh-readonly-queue/main/pr-1-${sha('a')}`)).toBeNull();
    expect(testedFrom(undefined)).toBeNull();
  });

  it('follows two pull requests merged at once back to main as it was', () => {
    const runs = { [sha('c')]: queued(sha('b')), [sha('b')]: queued(sha('a')) };
    const chain = (before) => chainOf({ head: sha('c'), before, runOf: (at) => runs[at], jobsOf: (r) => r.head_branch.slice(-1) });
    expect(chain(sha('a'))).toEqual(['b', 'a']);
    // Main stood elsewhere: a commit the queue never tested is among them.
    expect(chain(sha('9'))).toEqual([]);
  });

  it('proves nothing for a commit that reached main past the queue', () => {
    expect(chainOf({ head: sha('c'), before: sha('b'), runOf: () => undefined, jobsOf: () => run() })).toEqual([]);
    expect(passedJobs([], names)).toEqual([]);
  });

  it('gives up on runs that lead in a circle', () => {
    expect(chainOf({ head: sha('c'), before: sha('b'), runOf: () => queued(sha('c')), jobsOf: () => run() })).toEqual([]);
  });
});

describe('the jobs the queue passed', () => {
  it('names every job of the workflow the map gives a gate to', () => {
    const ciJobs = new Set(GATES.filter((gate) => gate.tier !== 'stack').map((gate) => gate.job));
    expect([...ciJobs].filter((job) => !names.has(job))).toEqual([]);
  });

  it('leaves a red part of the API contract to main', () => {
    const passed = passedJobs([run({ 'curator-2-of-3': 'failure' })], names);
    expect(passed).toContain('smoke');
    expect(passed).not.toContain('api-contract');
  });

  it.each([null, 'cancelled', 'timed_out'])('does not count a job that ended as %s', (conclusion) => {
    const jobs = run().map((job) => (job.name === names.get('smoke') ? { ...job, conclusion } : job));
    expect(passedJobs([jobs], names)).not.toContain('smoke');
  });

  it('counts a lane one of two runs had no reason to run, and not one both skipped', () => {
    const passed = passedJobs([run({ 'python-tests': 'skipped', trivy: 'skipped' }), run({ trivy: 'skipped' })], names);
    expect(passed).toContain('python-tests');
    expect(passed).not.toContain('trivy');
  });

  it('counts nothing where the queue’s own decision failed', () => {
    expect(passedJobs([run({ changes: 'failure' })], names)).toEqual([]);
  });
});

describe('the decision without them', () => {
  const lines = (jobs, paths = ['cv-python/requirements.txt']) => githubOutputs(withoutPassed(decide({ paths }), jobs));

  it('does not ask for a passed lane again, and fills the Python lane’s caches', () => {
    expect(lines([])).toEqual(expect.arrayContaining(['job_python_tests=true', 'job_python_caches=false']));
    expect(lines(['python-tests'])).toEqual(expect.arrayContaining(['job_python_tests=false', 'job_python_caches=true']));
    expect(lines(['python-tests'])).toEqual(lines(['python-tests', '']));
  });

  it('fills no cache where the change does not touch the Python lane', () => {
    expect(lines(['python-tests'], ['frontend/src/App.tsx'])).toContain('job_python_caches=false');
  });
});
