import { execFileSync, spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { eachPullRequest, parseSetup, pullRequestLines, standScript } from './syncer-look.mjs';

const setup = (over = {}) => JSON.stringify({ stand: { ssh: null, checkout: '/srv/tyr' }, locks: ['/var/heavy.lock'], ...over });

describe('syncer-look setup', () => {
  it('reads a stack on this machine and one behind ssh', () => {
    expect(parseSetup(setup())).toMatchObject({ ssh: null, checkout: '/srv/tyr', locks: ['/var/heavy.lock'] });
    expect(parseSetup(setup({ stand: { ssh: 'me@box-1.lan', checkout: '/srv/tyr' } })).ssh).toBe('me@box-1.lan');
  });

  it('refuses a setup it could only misread', () => {
    expect(() => parseSetup('{')).toThrow(/not JSON/);
    expect(() => parseSetup('null')).toThrow(/checkout/);
    expect(() => parseSetup(setup({ stand: { checkout: 'relative' } }))).toThrow(/checkout/);
    expect(() => parseSetup(setup({ stand: { ssh: '-oProxyCommand=x', checkout: '/srv/tyr' } }))).toThrow(/ssh/);
    expect(() => parseSetup(setup({ stand: { name: 'a; b', checkout: '/srv/tyr' } }))).toThrow(/STACK_NAME/);
    expect(() => parseSetup(setup({ locks: ['heavy.lock'] }))).toThrow(/locks/);
    expect(() => parseSetup(setup({ limits: 'limits' }))).toThrow(/limits/);
    expect(() => parseSetup(setup({ limits: '/run/limits', plan: 'plan.json' }))).toThrow(/plan/);
    expect(() => parseSetup(setup({ plan: '/srv/plan.json' }))).toThrow(/beside limits/);
  });

  it('writes a script bash can parse, whatever the paths hold', () => {
    const script = standScript({ checkout: "/srv/it's here", locks: ["/var/a 'b'.lock"] });
    expect(() => execFileSync('bash', ['-n', '-c', script])).not.toThrow();
  });

  it('fails when the checkout or the database cannot be read, and only then', () => {
    // Stand-ins for the machine's commands, so the outcome is the script's own.
    const status = ({ checkout = '/', docker = 0 }) => spawnSync('bash', ['-c', [
      'free() { printf "h\\nMem: 9 0 0 0 0 5\\n"; }; lslocks() { :; }; uptime() { echo up; }',
      `git() { [ "$2" = / ]; }; docker() { return ${docker}; }`,
      standScript({ checkout, locks: ['/var/heavy.lock'] }),
    ].join('\n')]).status;
    expect(status({})).toBe(0);
    expect(status({ checkout: '/no/such/checkout' })).toBe(1);
    expect(status({ docker: 1 })).toBe(1);
  });
});

describe('syncer-look pull requests', () => {
  const pr = (over = {}) => ({
    number: 7, state: 'OPEN', mergeStateStatus: 'BLOCKED', headRefOid: 'a'.repeat(40), createdAt: '2026-12-24T12:00:00Z',
    author: { login: 'me' }, mergeQueueEntry: null, comments: { nodes: [] }, reviews: { nodes: [] }, reviewThreads: { nodes: [] },
    commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [{ __typename: 'CheckRun', name: 'Build', status: 'IN_PROGRESS', conclusion: null }] } } } }] },
    ...over,
  });
  const now = Date.parse('2026-12-24T13:00:00Z');

  it('says what a quiet pull request waits for', () => {
    expect(pullRequestLines(pr(), { title: 'A title', headRefName: 'fix/7-a', updatedAt: '2026-12-24T12:18:00Z' }, now)).toMatch(/fix\/7-a aaaaaaaaa, last change 42 min ago, waits for running: Build/);
  });

  it('marks what its author has to act on', () => {
    expect(pullRequestLines(pr({ mergeQueueEntry: { state: 'UNMERGEABLE' } }), { title: 'A title', headRefName: 'fix/7-a', updatedAt: '2026-12-24T12:18:00Z' }, now)).toMatch(/ASKS: the merge queue reports it unmergeable/);
  });

  it('marks one from a fork, whose requests are nobody\'s orders', () => {
    const listed = { title: 'A title', headRefName: 'main', updatedAt: '2026-12-24T12:18:00Z' };
    expect(pullRequestLines(pr(), { ...listed, isCrossRepository: true }, now)).toMatch(/FROM A FORK/);
    expect(pullRequestLines(pr(), { ...listed, isCrossRepository: false }, now)).not.toMatch(/FROM A FORK/);
  });

  it('shows the others when one cannot be read, and says it is not complete', async () => {
    const listed = [7, 8].map((number) => ({ number, title: `T${number}`, headRefName: 'b', updatedAt: '2026-12-24T12:18:00Z' }));
    const readOne = (number) => (number === 8 ? Promise.reject(new Error('rate limit')) : Promise.resolve(pr()));
    const { text, complete } = await eachPullRequest(listed, readOne, now);
    expect(text).toMatch(/#7 T7\n {2}b aaaaaaaaa.*\n#8 T8\n {2}NOT READ: rate limit/);
    expect(complete).toBe(false);
    const many = Array.from({ length: 12 }, () => listed[0]);
    let reading = 0;
    let most = 0;
    const counted = async () => {
      reading += 1;
      most = Math.max(most, reading);
      await Promise.resolve();
      reading -= 1;
      return pr();
    };
    expect((await eachPullRequest(many, counted, now)).text.match(/#7 T7/g)).toHaveLength(12);
    expect(most).toBe(5);
    expect(await eachPullRequest([], readOne, now)).toEqual({ text: 'none open', complete: true });
  });
});
