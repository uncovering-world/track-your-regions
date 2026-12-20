import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// scripts/adr-issues.sh against a decisions directory of two ADRs and a `gh`
// that answers from a file of issues, so the spec needs no network. The fake
// answers `issue view N` with that issue's body, `issue list --state open`
// with the open ones, and any other list with all of them (the search only
// narrows; the Built to line decides).
const script = join(dirname(fileURLToPath(import.meta.url)), 'adr-issues.sh');

const adr = (number, fields) => `# ADR-${number}: A title\n\n**Date:** 2026-11-16\n**Status:** Draft\n${fields}\n---\n\n## Context\n\nIt follows #77 and mentions #9 and #10 in passing.\n`;

const fakeGh = `#!/usr/bin/env bash
[[ -n "\${GH_FAIL:-}" ]] && exit 1
case " $* " in
  *" view "*) jq -e --argjson n "$3" '.[] | select(.number == $n) | {body}' "$GH_FAKE" || exit 1 ;;
  *" --state open "*) jq '[.[] | select(.state == "OPEN")]' "$GH_FAKE" ;;
  *) cat "$GH_FAKE" ;;
esac
`;

const issues = [
  { number: 10, state: 'OPEN', title: 'Ten', body: '## Description\r\n\r\n**Built to:** ADR-0001 decisions 1 to 3\r\n' },
  { number: 11, state: 'CLOSED', title: 'Eleven', body: 'A note first.\n**Built to:** ADR-0001 decision 2, ADR-0002' },
  { number: 12, state: 'OPEN', title: 'Twelve', body: '**Built to:** ADR-0002' },
  // It quotes ADR-0001 in prose and is built to nothing.
  { number: 99, state: 'OPEN', title: 'Ninety-nine', body: 'It quotes ADR-0001 and is not built to it.' },
];

describe('adr-issues.sh', () => {
  let dir;
  const env = (extra = {}) => ({ ...process.env, PATH: `${dir}:${process.env.PATH}`, ADR_ISSUES_DIR: dir, GH_FAKE: join(dir, 'issues.json'), ...extra });
  const run = (list, ...args) => {
    writeFileSync(join(dir, 'issues.json'), JSON.stringify(list));
    return spawnSync(script, args, { encoding: 'utf8', env: env() });
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'adr-issues-'));
    writeFileSync(join(dir, 'gh'), fakeGh);
    chmodSync(join(dir, 'gh'), 0o755);
    writeFileSync(join(dir, '0001-first.md'), adr('0001', '**Issue:** #5\n'));
    writeFileSync(join(dir, '0002-second.md'), adr('0002', '**Issue:** #12\n'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('shows the issues whose line names an ADR, open before closed, and none that only quote it', () => {
    const result = run(issues, 'show', 'ADR-0001', 'ADR-0003');
    expect(result.stdout).toBe(
      'ADR-0001 is built by:\n  #10  open  Ten\n  #11  closed  Eleven\n'
      + "ADR-0003 is built by:\n  no issue's Built to line names it\n",
    );
    expect(result.status).toBe(0);
  });

  it("tells the ADRs an issue's line names from those that only mention it, with each Status", () => {
    const out = run(issues, 'for', '10', '#99').stdout;
    expect(out).toMatch(/#10 is built to:\n {2}ADR-0001 {2}Status: Draft\n {6}docs\/decisions\/0001-first\.md\n#10 is mentioned, and not named as built to it, by:\n {2}ADR-0002 {2}Status: Draft\n/);
    expect(out).toMatch(/#99 is built to:\n {2}no ADR: its body has no Built to line\n/);
  });

  it('names a missing ADR an issue is built to, and goes on to the next issue', () => {
    const result = run([...issues, { number: 13, state: 'OPEN', title: '', body: '**Built to:** ADR-0003' }], 'for', '13', '10');
    expect(result.stdout).toMatch(/#13 is built to:\n {2}ADR-0003 {2}\(docs\/decisions\/ holds no ADR-0003\)\n/);
    expect(result.stdout).toContain('#10 is built to:\n  ADR-0001');
    expect(result.status).toBe(0);
  });

  it('passes when every open line names an ADR that exists and no ADR keeps a list', () => {
    const result = run(issues, 'check');
    expect(result.stdout).toContain('no ADR keeps a list (2 link(s) read)');
    expect(result.status).toBe(0);
  });

  it('fails on a line that names a missing ADR, and on an ADR that keeps a Built by list', () => {
    writeFileSync(join(dir, '0002-second.md'), adr('0002', '**Built by:** #12\n'));
    const result = run([...issues, { number: 13, state: 'OPEN', title: '', body: '**Built to:** ADR-0001; ADR-0003' }], 'check');
    expect(result.stdout).toContain('#13 names ADR-0003, and docs/decisions/ holds no ADR-0003');
    expect(result.stdout).toContain('ADR-0002 carries a Built by list');
    expect(result.stdout).toContain('2 mismatch(es)');
    expect(result.status).toBe(1);
  });

  it('asks a closed issue nothing, and counts only the mismatches that involve an argument', () => {
    const list = [{ number: 14, state: 'CLOSED', title: '', body: '**Built to:** ADR-0004' }, { number: 15, state: 'OPEN', title: '', body: '**Built to:** ADR-0005' }, ...issues];
    expect(run(list, 'check').stdout).toContain('1 mismatch(es)');
    expect(run(list, 'check', '#15').status).toBe(1);
    expect(run(list, 'check', '#10', 'ADR-0002').status).toBe(0);
  });

  it('refuses a zero-padded issue number, which would match no key GitHub sends', () => {
    expect(run(issues, 'check', '#010').status).toBe(2);
    expect(run(issues, 'for', '010').status).toBe(2);
    expect(run(issues, 'show', 'ADR-1').status).toBe(2);
  });

  it('exits 2, never 0, when GitHub could not be read', () => {
    expect(run([], 'check').status).toBe(2);
    writeFileSync(join(dir, 'issues.json'), JSON.stringify(issues));
    for (const args of [['check'], ['show', 'ADR-0001'], ['for', '10']]) {
      expect(spawnSync(script, args, { encoding: 'utf8', env: env({ GH_FAIL: '1' }) }).status).toBe(2);
    }
    expect(spawnSync(script, ['for', '404'], { encoding: 'utf8', env: env() }).status).toBe(2);
  });
});
