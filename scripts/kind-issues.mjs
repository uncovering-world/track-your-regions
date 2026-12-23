#!/usr/bin/env node
/**
 * Holds the kinds the catalogue lacks and their issues to each other (ADR-0307,
 * docs/tech/catalogue-coverage.md § The order of the missing kinds).
 *
 *   node scripts/kind-issues.mjs check   # what does not agree; exit 1 where anything
 *   node scripts/kind-issues.mjs order   # put the epic's sub-issues in the ranking's order
 *
 * Exit 2 is "GitHub was not read", never "nothing wrong". It reads GitHub, so it is no
 * gate in scripts/gates.mjs, where a gate answers from the change's own files:
 * `/coverage-check kinds` and `/docs-sweep` run it.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { RANKING_FILE, rankedKinds } from '../packages/shared/src/missingKinds.ts';

const OWNER = 'uncovering-world';
const NAME = 'track-your-regions';
/** The one epic every missing kind stands under. */
export const EPIC = 599;

const root = new URL('../', import.meta.url);

/**
 * The epic's open issues in the order they should stand in: the ranked kinds', then those of
 * kinds the ranking does not hold, as they stand now.
 */
export function wantedOrder(kinds, ranking, open) {
  const issueOf = new Map(kinds.map(({ slug, issue }) => [slug, issue]));
  const ranked = [...new Set(ranking.map(slug => issueOf.get(slug)))].filter(issue => open.includes(issue));
  return [...ranked, ...open.filter(issue => !ranked.includes(issue))];
}

/** A kind that waits for a closed issue can be built, or waits for something else by now. */
const waitFindings = (kinds, states) => kinds
  .filter(({ waits_for: model }) => model !== undefined && states.get(model) !== 'OPEN')
  .map(({ slug, waits_for: model }) => `${slug} waits for #${model}, which ${states.has(model) ? 'is closed' : 'does not exist'}: name what it waits for now, or nothing`);

/**
 * `states`: each issue the register names, `waits_for` included, OPEN or CLOSED, absent where there is none.
 * `open`: the epic's open sub-issues in their order.
 */
export function kindIssueFindings(kinds, ranking, states, open) {
  const findings = waitFindings(kinds, states);
  for (const { slug, status, issue } of kinds) {
    if (issue === null) {
      if (ranking.includes(slug)) findings.push(`${slug} is in the ranking and has no issue`);
    } else if (!states.has(issue)) findings.push(`${slug} names #${issue}, which does not exist`);
    // A live kind keeps the closed issue that built it.
    else if (status === 'proposed' && states.get(issue) === 'CLOSED') findings.push(`${slug} is only proposed and names #${issue}, which is closed`);
    else if (ranking.includes(slug) && !open.includes(issue)) findings.push(`${slug}'s #${issue} is not under #${EPIC}`);
  }
  // A live kind's issue and that of a kind left off have no place in the order, so none under the epic.
  const named = new Set(kinds.filter(({ slug }) => ranking.includes(slug)).map(({ issue }) => issue));
  for (const issue of open) if (!named.has(issue)) findings.push(`#${issue} is under #${EPIC} and no kind of the ranking names it`);
  if (wantedOrder(kinds, ranking, open).join() !== open.join()) findings.push(`the issues under #${EPIC} are not in the ranking's order: node scripts/kind-issues.mjs order`);
  return findings;
}

/** GitHub answers a query that asks for a missing issue with the rest of the data and an error, which `missing` lets through. */
function graphql(query, { variables = {}, missing = false } = {}) {
  const args = ['api', 'graphql', '-f', `query=${query}`, ...Object.entries(variables).flatMap(([key, value]) => ['-f', `${key}=${value}`])];
  let said;
  try {
    said = execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    said = error.stdout;
    if (!said) throw error;
  }
  const answer = JSON.parse(said);
  const wrong = (answer.errors ?? []).filter(({ type }) => !(missing && type === 'NOT_FOUND'));
  if (wrong.length > 0 || !answer.data) throw new Error(wrong.map(({ message }) => message).join('; ') || 'no data');
  return answer.data;
}

function readGitHub(kinds) {
  const issues = [...new Set(kinds.flatMap(({ issue, waits_for: model }) => [issue, model]).filter(Number.isInteger))];
  const states = issues.map(issue => `i${issue}: issue(number: ${issue}) { state }`).join('\n');
  const { repository } = graphql(`{ repository(owner: "${OWNER}", name: "${NAME}") {
    epic: issue(number: ${EPIC}) { id subIssues(first: 100) { totalCount nodes { id number state } } }
    ${states}
  } }`, { missing: true });
  const { id, subIssues } = repository.epic;
  if (subIssues.totalCount > subIssues.nodes.length) throw new Error(`#${EPIC} has more than ${subIssues.nodes.length} sub-issues, and only those were read`);
  const open = subIssues.nodes.filter(({ state }) => state === 'OPEN');
  return {
    epic: id,
    ids: new Map(open.map(node => [node.number, node.id])),
    open: open.map(({ number }) => number),
    states: new Map(issues.flatMap(issue => (repository[`i${issue}`] ? [[issue, repository[`i${issue}`].state]] : []))),
  };
}

function putInOrder({ epic, ids, open }, wanted) {
  if (wanted.join() === open.join()) return console.log('already in the ranking\'s order');
  for (let at = 1; at < wanted.length; at += 1) {
    graphql(`mutation($epic: ID!, $issue: ID!, $after: ID!) {
      reprioritizeSubIssue(input: { issueId: $epic, subIssueId: $issue, afterId: $after }) { issue { id } }
    }`, { variables: { epic, issue: ids.get(wanted[at]), after: ids.get(wanted[at - 1]) } });
  }
  const order = wanted.map(issue => `#${issue}`).join(' ');
  return process.stdout.write(`The order under #${EPIC} is now ${order}\n`);
}

function main([command]) {
  if (command !== 'check' && command !== 'order') {
    console.error('usage: kind-issues.mjs check | order');
    return 2;
  }
  const kinds = readFileSync(new URL('db/catalogue-coverage/kinds.jsonl', root), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
  const ranking = rankedKinds(readFileSync(new URL(RANKING_FILE, root), 'utf8'));
  let github;
  try {
    github = readGitHub(kinds);
  } catch (error) {
    console.error(`kind-issues.mjs: GitHub was not read: ${error.stderr || error.message}`);
    return 2;
  }
  if (command === 'order') {
    putInOrder(github, wantedOrder(kinds, ranking, github.open));
    return 0;
  }
  const findings = kindIssueFindings(kinds, ranking, github.states, github.open);
  for (const finding of findings) console.error(finding);
  if (findings.length === 0) console.log('the kinds and their issues agree');
  return findings.length === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
