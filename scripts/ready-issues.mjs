#!/usr/bin/env node
/**
 * What the standing Agent-ready session may take next (`/agentic-ready`): the
 * open issues marked Agent-ready that no open issue blocks and no open queue
 * holds, most urgent first and small before large.
 *
 *   node scripts/ready-issues.mjs
 *
 * The mark says that somebody thought the issue ready when it was filed.
 * Whether it still is, the session finds out by reading it.
 */
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const LIMITS = { encoding: 'utf8', timeout: 60_000, maxBuffer: 64 * 1024 * 1024 };
const PRIORITIES = ['Urgent', 'High', 'Medium', 'Low'];
const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'X-Large'];

const QUERY = `query($endCursor: String) {
  repository(owner: "uncovering-world", name: "track-your-regions") {
    issues(first: 100, after: $endCursor, states: OPEN) {
      pageInfo { hasNextPage endCursor }
      nodes {
        number title
        issueType { name }
        labels(first: 20) { nodes { name } }
        issueDependenciesSummary { blockedBy }
        issueFieldValues(first: 10) { nodes { ... on IssueFieldSingleSelectValue {
          name field { ... on IssueFieldCommon { name } } } } }
      }
    }
  }
}`;

/** The issues the unfinished items of a queue's body stand for, each with its state. */
export function heldBy(queue, body) {
  return body.split('\n').flatMap((line) => {
    const [, number] = /^- \[ \] (?:detour: )?#(\d+)\b/.exec(line) ?? [];
    if (!number) return [];
    const [, state = 'no state'] = /\*\*(next|in progress|waiting|deferred)\*\*/.exec(line) ?? [];
    return [{ number: Number(number), queue, state }];
  });
}

const field = (issue, name) => issue.issueFieldValues.nodes.find((v) => v?.field?.name === name)?.name;
const rank = (list, value) => (list.includes(value) ? list.indexOf(value) : list.length);

/** The issues free to take in the order to take them, and those a queue holds. */
export function sortReady(issues, held) {
  const holder = new Map(held.map((h) => [h.number, h]));
  const ready = issues.filter((i) => field(i, 'AI fit') === 'Agent-ready' && i.issueType?.name !== 'Epic'
    && i.issueDependenciesSummary.blockedBy === 0 && !i.labels.nodes.some((l) => l.name === 'queue'))
    .map((i) => ({
      number: i.number, title: i.title, type: i.issueType?.name ?? 'no type',
      priority: field(i, 'Priority') ?? 'no priority', size: field(i, 'Size') ?? 'no size',
      check: i.labels.nodes.some((l) => l.name === 'maintainer-check'), holder: holder.get(i.number),
    }))
    .sort((a, b) => rank(PRIORITIES, a.priority) - rank(PRIORITIES, b.priority)
      || (b.type === 'Bug') - (a.type === 'Bug') || rank(SIZES, a.size) - rank(SIZES, b.size) || a.number - b.number);
  return { free: ready.filter((i) => !i.holder), held: ready.filter((i) => i.holder) };
}

const line = (i) => `#${i.number} ${i.priority}, ${i.type}, ${i.size}: ${i.title}${i.check ? ' [maintainer-check]' : ''}`;

/** Both lists as text. */
export function report({ free, held }) {
  return [`== free to take (${free.length})`, ...free.map(line),
    `== held by a queue (${held.length})`, ...held.map((i) => `${line(i)} (#${i.holder.queue}, ${i.holder.state})`)].join('\n');
}

async function main() {
  const [issues, queues] = await Promise.all([
    run('gh', ['api', 'graphql', '--paginate', '--slurp', '-f', `query=${QUERY}`], LIMITS),
    run('gh', ['issue', 'list', '--label', 'queue', '--state', 'open', '-L', '100', '--json', 'number,body'], LIMITS),
  ]);
  const open = JSON.parse(issues.stdout).flatMap((page) => page.data.repository.issues.nodes);
  const held = JSON.parse(queues.stdout).flatMap((q) => heldBy(q.number, q.body));
  console.log(report(sortReady(open, held)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
