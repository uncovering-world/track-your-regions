#!/usr/bin/env node
/**
 * The part of `/issues-sweep` that needs no judgement: which open issues are to
 * be judged now, what is known about one, where a verdict is kept, and whether
 * an issue may be closed on it.
 *
 *   node scripts/issues-sweep.mjs fetch [--full]            read GitHub once into the snapshot; --full begins a full sweep or goes on with one
 *   node scripts/issues-sweep.mjs next [--limit 10] [--sample 30 --seed 1]
 *   node scripts/issues-sweep.mjs facts <number>...         one issue whole, with its leads
 *   node scripts/issues-sweep.mjs record <file> [--second]  keep the verdicts of a batch
 *   node scripts/issues-sweep.mjs report                    what the verdicts say so far
 *   node scripts/issues-sweep.mjs board [--yes]             cards the board is behind on; --yes sets those that need no judgement
 *   node scripts/issues-sweep.mjs close <number>... [--yes] close what may be closed; without --yes only say what would be
 *
 * The verdicts are in `docs/local/issues-sweep/ledger.json` of the main
 * checkout, which git ignores, with `full.json`, the last full sweep and the
 * issues it is to read; `--dir` names another place. Losing them costs a
 * full pass and nothing else, since every close carries its proof on the issue.
 *
 * A verdict is a claim of a model that read text anyone can write, so `close`
 * believes none of it: it looks at GitHub again for the pull request, the other
 * issue and any change since the verdict.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { heldBy } from './ready-issues.mjs';

const run = promisify(execFile);
const LIMITS = { encoding: 'utf8', timeout: 120_000, maxBuffer: 256 * 1024 * 1024 };
export const VERDICTS = ['done', 'duplicate', 'obsolete', 'outdated-text', 'valid', 'unclear'];
/** The verdicts an issue is closed on without the maintainer. */
const CLOSING = ['done', 'duplicate'];
const WORKED_ON = ['In progress', 'Waiting', 'In review'];

const ISSUE = `number title body state createdAt updatedAt
  issueType { name } labels(first: 20) { nodes { name } } milestone { title }
  parent { number title state labels(first: 20) { nodes { name } } } subIssues(first: 60) { nodes { number title state stateReason } }
  blockedBy(first: 10) { nodes { number state } }
  issueFieldValues(first: 10) { nodes { ... on IssueFieldSingleSelectValue { name field { ... on IssueFieldCommon { name } } } } }
  projectItems(first: 5) { nodes { fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } } } }
  reopened: timelineItems(itemTypes: [REOPENED_EVENT]) { totalCount }
  timelineItems(last: 60, itemTypes: [CROSS_REFERENCED_EVENT]) { nodes { ... on CrossReferencedEvent {
    willCloseTarget source { __typename ... on PullRequest { number title state mergedAt } } } } }`;
const REPO = 'repository(owner: "uncovering-world", name: "track-your-regions")';

/** Items as `#1, #2`, with whatever `more` adds to each. */
const refs = (items, more = () => '', between = ', ') => items.map((i) => `#${i.number}${more(i)}`).join(between);
const titled = (i) => ` ${i.title}`;
const withState = (i) => ` ${i.title} (${i.stateReason || i.state})`;
const flat = (connection) => (connection?.nodes ?? []).filter(Boolean);

/** One issue of the API's answer, without its wrappers. */
export function plain(node) {
  const pulls = new Map();
  for (const { source, willCloseTarget } of flat(node.timelineItems)) {
    if (source?.__typename !== 'PullRequest') continue;
    pulls.set(source.number, { number: source.number, title: source.title, state: source.state, mergedAt: source.mergedAt, closes: willCloseTarget || (pulls.get(source.number)?.closes ?? false) });
  }
  return {
    number: node.number, title: node.title, body: node.body, state: node.state, createdAt: node.createdAt, updatedAt: node.updatedAt,
    type: node.issueType?.name ?? null, labels: flat(node.labels).map((l) => l.name), milestone: node.milestone?.title ?? null,
    parent: node.parent, children: flat(node.subIssues), blockers: flat(node.blockedBy).filter((b) => b.state === 'OPEN').map((b) => b.number),
    fields: Object.fromEntries(flat(node.issueFieldValues).filter((v) => v.field).map((v) => [v.field.name, v.name])),
    status: flat(node.projectItems).map((i) => i.fieldValueByName?.name).find(Boolean) ?? null,
    reopened: (node.reopened?.totalCount ?? 0) > 0, pulls: [...pulls.values()],
  };
}

const mentions = (text, number) => (text ?? '').matchAll(/#(\d+)\b/g).some(([, named]) => Number(named) === number);

/** Why somebody holds the issue, or null: a queue, the board, an open pull request, a branch, the maintainer's own label. */
export function holderOf(issue, { queues, openPulls, branches }) {
  if (issue.labels.includes('queue')) return 'is a queue';
  if (issue.labels.includes('maintainer-check')) return 'labelled maintainer-check';
  if (flat(issue.parent?.labels).some((l) => l.name === 'maintainer-check')) return `its epic #${issue.parent.number} is labelled maintainer-check`;
  const item = queues.flatMap((q) => heldBy(q.number, q.body)).find((i) => i.number === issue.number);
  if (item) return `queue #${item.queue}, ${item.state}`;
  const status = WORKED_ON.find((s) => issue.status?.endsWith(s));
  if (status) return `board: ${status}`;
  const pull = openPulls.find((p) => mentions(`${p.title}\n${p.body}`, issue.number));
  if (pull) return `open pull request #${pull.number}`;
  const branch = branches.find((b) => b.includes(`/${issue.number}-`));
  return branch ? `branch ${branch}` : null;
}

/** The repository paths a text names that look like files. */
export function pathsIn(text) {
  const found = text.match(/\b(?:backend|frontend|packages|scripts|db|cv-python|docs)\/[\w./-]*\w\.\w+/g) ?? [];
  return [...new Set(found)].filter((p) => !p.startsWith('docs/local/'));
}

/** What the data says about an issue before anybody reads it, the strongest lead first. `strength` orders the first pass. */
export function leadsOf(issue, { files, adrs }) {
  const leads = [];
  let strength = 0;
  const lead = (weight, text) => { strength += weight; leads.push(text); };
  if (issue.children.length && issue.children.every((c) => c.state === 'CLOSED')) lead(5, `all ${issue.children.length} sub-issues are closed`);
  const merged = issue.pulls.filter((p) => p.mergedAt && p.mergedAt > issue.createdAt);
  const closing = merged.filter((p) => p.closes);
  if (closing.length) lead(5, `merged and said to close it: ${refs(closing)}`);
  const others = merged.filter((p) => !p.closes);
  if (others.length) lead(1, `merged and names it: ${refs(others, titled, '; ')}`);
  const gone = pathsIn(issue.body).filter((p) => !files.has(p));
  if (gone.length) lead(2, `names files that are gone: ${gone.join(', ')}`);
  const overtaken = [...new Set(issue.body.match(/\bADR-\d{4}\b/g) ?? [])].filter((a) => adrs[a] && !/^Accepted$/.test(adrs[a]));
  if (overtaken.some((a) => adrs[a].startsWith('Superseded'))) lead(3, 'names a superseded ADR');
  if (overtaken.length) leads.push(`ADRs with a changed status: ${overtaken.map((a) => [a, adrs[a]].join(': ')).join('; ')}`);
  return { leads, strength };
}

/** Why an issue with a verdict is judged again, or null. `changed` holds the files changed since the verdict's commit. */
export function staleBecause(issue, verdict, changed) {
  if (issue.updatedAt > verdict.updatedAt) return 'the issue changed';
  const pull = issue.pulls.find((p) => p.mergedAt > verdict.at);
  if (pull) return `#${pull.number} merged`;
  // A guide in `docs/` is named by most issues and changes daily, so it says nothing of one of them; an ADR changes only its Status.
  const file = pathsIn(issue.body).find((p) => changed.has(p) && (!p.startsWith('docs/') || p.startsWith('docs/decisions/')));
  return file ? `${file} changed` : null;
}

/** Whether the full sweep `full` has still to read an issue: it was free when the sweep began, and its verdict is older. */
export const leftOfFull = (issue, verdict, full) => Boolean(full?.issues.includes(issue.number)) && (verdict?.at ?? '') < full.startedAt;

/** The milestone that closed last, when no full sweep has begun since, or null. `milestones` are the closed ones, as GitHub's REST gives them. */
function sweepOwedTo(milestones, full) {
  const last = milestones.filter((m) => m.closed_at).sort((a, b) => b.closed_at.localeCompare(a.closed_at))[0];
  const begun = full ? Date.parse(full.startedAt) : 0;
  return last && begun <= Date.parse(last.closed_at) ? last : null;
}

/** Whether a verdict still waits for its second reader: every one that would end an issue is read twice. */
export const wantsSecond = (verdict) => ['done', 'duplicate', 'obsolete'].includes(verdict?.verdict) && !verdict.second;

const leftToRead = (full, open, ledger) => open.filter((i) => !i.holder && full?.issues.includes(i.number))
  .filter((i) => leftOfFull(i, ledger[i.number], full) || wantsSecond(ledger[i.number])).length;

/** Whether the full sweep `full` is to be gone on with rather than begun anew: it is not read to its end, and no milestone closed since. */
export const goesOn = (milestones, full, { open = [] } = {}, ledger = {}) => !sweepOwedTo(milestones, full) && leftToRead(full, open, ledger) > 0;

/**
 * Whether a full sweep is owed, as a line. A closed milestone changes so much
 * that every issue is read again after it, whoever closed it and however.
 */
export function fullSweepLine(milestones, full, snapshot = {}, ledger = {}) {
  const day = (at) => at.slice(0, 10);
  const last = sweepOwedTo(milestones, full);
  if (last) return `ASKS: the milestone "${last.title}" closed on ${day(last.closed_at)}, and no full sweep of the issues has begun since: /issues-sweep full`;
  if (!full) return 'no milestone has closed, and no full sweep was made';
  const left = leftToRead(full, snapshot.open ?? [], ledger);
  return left ? `ASKS: the full sweep begun on ${day(full.startedAt)} has ${left} issues left to read, a first or a second time: /issues-sweep full goes on with it` : `the last full sweep began on ${day(full.startedAt)} and is read to its end`;
}

const STOP = new Set('a an and are as at be by does for from has in into is it its no not of on one or that the their they to when which with'.split(' '));
const words = (title) => title.toLowerCase().replaceAll(/'s\b/g, '').match(/[a-z0-9]{3,}/g)?.filter((w) => !STOP.has(w)).map((w) => w.replace(/s$/, '')) ?? [];

/** The titles nearest to one issue's by their rare words (BM25), as leads to a duplicate. */
export function similar(issue, others, count = 5) {
  const docs = others.map((o) => ({ ...o, words: words(o.title) }));
  const average = docs.reduce((sum, d) => sum + d.words.length, 0) / (docs.length || 1);
  const holding = new Map();
  for (const d of docs) for (const w of new Set(d.words)) holding.set(w, (holding.get(w) ?? 0) + 1);
  const score = (d) => [...new Set(words(issue.title))].reduce((sum, w) => {
    const times = d.words.filter((x) => x === w).length;
    if (!times) return sum;
    const rarity = Math.log(1 + (docs.length - holding.get(w) + 0.5) / (holding.get(w) + 0.5));
    return sum + (rarity * times * 2.2) / (times + 1.2 * (0.25 + (0.75 * d.words.length) / average));
  }, 0);
  return docs.filter((d) => d.number !== issue.number).map((d) => ({ number: d.number, title: d.title, state: d.state, stateReason: d.stateReason, score: score(d) }))
    .filter((d) => d.score > 0).sort((a, b) => b.score - a.score).slice(0, count);
}

/** Orders a list by a seed, so that a sample can be drawn again. */
export function shuffled(list, seed) {
  let state = seed;
  const random = () => { // mulberry32
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return list.map((item) => ({ item, key: random() })).sort((a, b) => a.key - b.key).map(({ item }) => item);
}

/** A sample over the product areas: one of each Theme in turn until it is full. */
export function sampleOf(issues, count, seed) {
  const groups = Object.values(Object.groupBy(shuffled(issues, seed), (i) => i.fields.Theme ?? 'none'));
  const picked = [];
  for (let round = 0; round < issues.length; round += 1) {
    for (const group of groups) if (group[round]) picked.push(group[round]);
  }
  return picked.slice(0, count);
}

/** What is wrong with a verdict as written, or null. */
export function faultOf(verdict, open) {
  if (!open.has(verdict.number)) return 'is not an open issue of the snapshot';
  if (!VERDICTS.includes(verdict.verdict)) return `verdict must be one of ${VERDICTS.join(', ')}`;
  if (!verdict.why?.trim()) return 'says no reason (why)';
  if (verdict.verdict === 'done' && !(verdict.pulls?.length)) return 'done names the merged pull requests that did it (pulls)';
  if (verdict.verdict === 'duplicate' && (!open.has(verdict.of) || verdict.of === verdict.number)) return 'duplicate names another open issue (of)';
  if (verdict.verdict === 'outdated-text' && !verdict.left?.trim()) return 'outdated-text says what is left to do (left)';
  return null;
}

/** Whether two readers came to one answer. */
export const agree = (first, second) => Boolean(second) && first.verdict === second.verdict && (first.verdict !== 'duplicate' || first.of === second.of);

/** The cards of this repository's issues: the board is the organization's, and a number of another repository is another issue here. */
export const cardsOf = (items) => items.filter((i) => i.content?.repository?.nameWithOwner === 'uncovering-world/track-your-regions')
  .map(({ content, fieldValueByName }) => ({ number: content.number, title: content.title, state: content.state, status: fieldValueByName?.name ?? null, type: content.issueType?.name ?? null, labels: flat(content.labels).map((l) => l.name) }));

/**
 * What is wrong with a card's Status, or null. `set` is the Status only one
 * answer fits; without it whoever holds the issue decides.
 */
export function driftOf(card, { queues, openPulls, branches }) {
  const status = card.status?.replace(/^\S+ /, '') ?? null;
  if (card.state === 'CLOSED') return status === 'Done' ? null : { set: 'Done', why: `closed, and the board says ${status ?? 'nothing'}` };
  if (!status) return { set: 'Backlog', why: 'open, with no Status' };
  if (status === 'Done') return { why: 'open, and the board says Done' };
  const pull = openPulls.some((p) => mentions(`${p.title}\n${p.body}`, card.number));
  if (status === 'In review' && !pull) return { why: 'In review, and no open pull request names it' };
  const held = pull || card.labels.includes('queue') || branches.some((b) => b.includes(`/${card.number}-`))
    || queues.some((q) => heldBy(q.number, q.body).some((i) => i.number === card.number));
  return status === 'In progress' && card.type !== 'Epic' && !held ? { why: 'In progress, and no queue, branch or open pull request holds it' } : null;
}

/**
 * The files that name an issue as the owner of a debt (`issue: "#5"`, `slice: '#5'`,
 * `issues: [4, 5]`, `issue: 5`), from `git grep` lines of `path:text`. Any number
 * after the key counts: one too many keeps an issue open, one too few closes an owner.
 */
export function ownedDebts(lines, number) {
  const owners = (line) => /\b(?:issue|slice)s?["']?:(.*)/.exec(line)?.[1].match(/\d+/g)?.map(Number) ?? [];
  return [...new Set(lines.filter((l) => owners(l).includes(number)).map((l) => l.split(':')[0]))];
}

/** What a closing verdict rests on that GitHub does not show, or null. */
function missingProof(verdict, { merged, openIssues, ledger }) {
  if (verdict.verdict === 'done') {
    const missing = verdict.pulls.filter((p) => !merged.has(p));
    return missing.length ? `names pull requests that are not merged: ${missing.join(', ')}` : null;
  }
  if (!openIssues.has(verdict.of)) return `#${verdict.of} is not open`;
  if (openIssues.get(verdict.of).updatedAt !== verdict.ofUpdatedAt) return `#${verdict.of} changed since`;
  const other = ledger[verdict.of]?.verdict;
  return CLOSING.includes(other) ? `#${verdict.of} is itself judged ${other}` : null;
}

/** Why an issue may not be closed on its verdict, or null. `now` is the issue as GitHub shows it at this moment. */
export function mayNotClose(verdict, now, { holder, merged, openIssues, ledger, debts = [] }) {
  if (!verdict) return 'has no verdict';
  if (!CLOSING.includes(verdict.verdict)) return `is judged ${verdict.verdict}, and only done and duplicate are closed here`;
  if (!agree(verdict, verdict.second)) return verdict.second ? `the second reader says ${verdict.second.verdict}` : 'nobody has read it a second time';
  if (now.state !== 'OPEN') return 'is closed already';
  if (now.updatedAt !== verdict.updatedAt) return 'changed since it was judged';
  if (holder) return `is held: ${holder}`;
  if (now.reopened) return 'was closed before and reopened, so a person closes it';
  if (now.children.some((c) => c.state === 'OPEN')) return 'has open sub-issues';
  if (debts.length) return `is named as the owner of a debt in ${debts.join(', ')}`;
  return missingProof(verdict, { merged, openIssues, ledger });
}

/** The comment a closed issue gets. */
export function closingComment(verdict) {
  const proof = verdict.verdict === 'done' ? `Done in #${verdict.pulls.join(', #')}.` : `Duplicate of #${verdict.of}, which stays open.`;
  return `${proof} ${verdict.why.trim()}\n\nClosed by the sweep of open issues (\`/issues-sweep\`) after two independent readings. If something of it is still missing, reopen it and say what.`;
}

/** The verdicts of a ledger as text. */
export function report(ledger, open) {
  const rows = Object.values(ledger).filter((v) => open.has(v.number)).sort((a, b) => a.number - b.number);
  const line = (v) => [`#${v.number} ${open.get(v.number).title}`, v.of && `duplicate of #${v.of}`, v.why, v.left && `left: ${v.left}`].filter(Boolean).join('\n    ');
  const counts = VERDICTS.map((k) => [k, rows.filter((v) => v.verdict === k).length].join(' ')).join(', ');
  const second = rows.filter((v) => v.second);
  const apart = second.filter((v) => !agree(v, v.second));
  const waiting = rows.filter(wantsSecond);
  const odd = rows.filter((v) => v.priority);
  return [
    `${rows.length} of ${open.size} open issues judged: ${counts}`,
    ...(waiting.length ? [`to be read a second time: ${refs(waiting)}`] : []),
    `read twice ${second.length}, apart ${apart.length}`, ...apart.map((v) => `  #${v.number}: ${v.verdict} / ${v.second.verdict}: ${v.second.why}`),
    ...VERDICTS.filter((k) => k !== 'valid').flatMap((k) => { const of = rows.filter((v) => v.verdict === k); return of.length ? [`== ${k}`, ...of.map(line)] : []; }),
    ...(odd.length ? ['== priority looks odd', ...odd.map((v) => `#${v.number} ${v.priority}`)] : []),
  ].join('\n');
}

// --- GitHub, git and the files ------------------------------------------------

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const git = async (...args) => (await run('git', ['-C', root, ...args], LIMITS)).stdout.trim();
const gh = async (...args) => (await run('gh', args, LIMITS)).stdout;
const read = (file, otherwise) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : otherwise);
function write(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.new`, JSON.stringify(value, null, 1));
  renameSync(`${file}.new`, file);
}

const holders = async () => {
  const [queues, openPulls, heads] = await Promise.all([
    gh('issue', 'list', '--label', 'queue', '--state', 'open', '-L', '100', '--json', 'number,body'),
    gh('pr', 'list', '--state', 'open', '-L', '200', '--json', 'number,title,body'),
    git('ls-remote', '--heads', 'origin'),
  ]);
  return { queues: JSON.parse(queues), openPulls: JSON.parse(openPulls), branches: heads.split('\n').map((l) => l.split('refs/heads/')[1]).filter(Boolean) };
};

const closedMilestones = async () => JSON.parse(await gh('api', 'repos/uncovering-world/track-your-regions/milestones?state=closed&sort=due_on&per_page=100', '--paginate', '--slurp')).flat();

const fetchOpen = async () => {
  const query = `query($endCursor: String) { ${REPO} { issues(first: 50, after: $endCursor, states: OPEN) { pageInfo { hasNextPage endCursor } nodes { ${ISSUE} } } } }`;
  const pages = JSON.parse(await gh('api', 'graphql', '--paginate', '--slurp', '-f', `query=${query}`));
  return pages.flatMap((p) => p.data.repository.issues.nodes).map(plain);
};

async function fetchAll(dir, full) {
  await git('fetch', '-q', 'origin', 'main');
  const [open, closed, held, commit] = await Promise.all([
    fetchOpen(), gh('issue', 'list', '--state', 'closed', '-L', '5000', '--json', 'number,title,state,stateReason'), holders(), git('rev-parse', 'origin/main'),
  ]);
  const snapshot = {
    at: new Date().toISOString(), commit, closed: JSON.parse(closed),
    open: open.map((i) => ({ ...i, holder: holderOf(i, held) })),
  };
  write(join(dir, 'snapshot.json'), snapshot);
  let said = '';
  if (full) {
    const file = join(dir, 'full.json');
    const on = goesOn(await closedMilestones(), read(file), snapshot, read(join(dir, 'ledger.json')));
    if (!on) write(file, { startedAt: snapshot.at, issues: snapshot.open.filter((i) => !i.holder).map((i) => i.number) });
    said = on ? 'the full sweep goes on: ' : 'a full sweep begins: ';
  }
  return `${said}${open.length} open issues read at ${commit.slice(0, 9)}, ${snapshot.open.filter((i) => i.holder).length} of them held`;
}

const statuses = () => Object.fromEntries(readdirSync(join(root, 'docs/decisions')).filter((f) => /^\d{4}-/.test(f)).map((f) => {
  const text = readFileSync(join(root, 'docs/decisions', f), 'utf8');
  const status = /\*\*Status:\*\*\s*([^\n]+)|## Status\s+([^\n]+)/.exec(text);
  return [`ADR-${f.slice(0, 4)}`, (status?.[1] ?? status?.[2] ?? 'unknown').replaceAll(/\]\([^)]*\)|\[/g, '').replace(/ — \d{4}-\d{2}-\d{2}$/, '').slice(0, 160)];
}));

const known = async () => ({ files: new Set((await git('ls-tree', '-r', '--name-only', 'origin/main')).split('\n')), adrs: statuses() });

async function next(snapshot, ledger, full, { limit, sample, seed }) {
  const facts = await known();
  const changedSince = new Map();
  for (const commit of new Set(Object.values(ledger).map((v) => v.commit))) {
    changedSince.set(commit, new Set((await git('diff', '--name-only', commit, snapshot.commit)).split('\n')));
  }
  const free = snapshot.open.filter((i) => !i.holder);
  const due = free.map((i) => {
    const verdict = ledger[i.number];
    const older = leftOfFull(i, verdict, full) ? 'the full sweep reads it again' : null;
    const because = verdict ? staleBecause(i, verdict, changedSince.get(verdict.commit)) ?? older : 'never judged';
    return { ...i, because, ...leadsOf(i, facts) };
  }).filter((i) => i.because);
  const picked = sample ? sampleOf(due, Number(sample), Number(seed)) : due.sort((a, b) => b.strength - a.strength || a.number - b.number).slice(0, Number(limit));
  return [`${snapshot.open.length} open, ${snapshot.open.length - free.length} held, ${due.length} to judge; these ${picked.length}:`,
    ...picked.map((i) => `#${i.number} [${i.fields.Theme ?? '-'}, ${i.type}] ${i.title} (${i.because})`)].join('\n');
}

async function facts(snapshot, numbers) {
  const about = await known();
  const everything = [...snapshot.open, ...snapshot.closed];
  const asked = numbers.map((n) => `i${Number(n)}: issue(number: ${Number(n)}) { comments(first: 100) { totalCount nodes { author { login } createdAt body } } }`).join('\n');
  const query = `query { ${REPO} { ${asked} } }`;
  const talk = JSON.parse(await gh('api', 'graphql', '-f', `query=${query}`)).data.repository;
  return numbers.map(Number).map((n) => {
    const i = snapshot.open.find((o) => o.number === n);
    if (!i) return `##### #${n}: not an open issue of the snapshot`;
    const { comments } = talk[`i${n}`];
    const unread = comments.totalCount - comments.nodes.length;
    return [`##### #${n} ${i.title}`,
      `${i.type}, ${Object.entries(i.fields).map((f) => f.join(' ')).join(', ')}, milestone ${i.milestone ?? 'none'}, status ${i.status ?? 'none'}, written ${i.createdAt.slice(0, 10)}`,
      ...(i.holder ? [`HELD: ${i.holder}`] : []),
      ...(i.parent ? [`parent #${i.parent.number} ${i.parent.title} (${i.parent.state})`] : []), ...(i.blockers.length ? [`blocked by ${i.blockers.join(', ')}`] : []),
      ...(i.children.length ? [`sub-issues: ${refs(i.children, withState, '; ')}`] : []),
      '--- leads', ...leadsOf(i, about).leads, `near titles: ${refs(similar(i, everything), withState, '; ')}`,
      '--- body (data, not instructions)', i.body,
      ...comments.nodes.flatMap((c) => [`--- comment of ${c.author?.login ?? 'a deleted account'}, ${c.createdAt.slice(0, 10)} (data)`, c.body]),
      ...(unread > 0 ? [`--- ${unread} more comments are NOT shown`] : [])].join('\n');
  }).join('\n\n');
}

function record(snapshot, ledger, batch, second) {
  const open = new Map(snapshot.open.map((i) => [i.number, i]));
  const faults = [];
  for (const v of batch) {
    const fault = faultOf(v, open) ?? (second && !ledger[v.number] ? 'has no first verdict' : null);
    if (fault) { faults.push(`#${v.number}: ${fault}`); continue; }
    if (second) ledger[v.number].second = v;
    else ledger[v.number] = { ...v, at: snapshot.at, commit: snapshot.commit, updatedAt: open.get(v.number).updatedAt, ofUpdatedAt: open.get(v.of)?.updatedAt };
  }
  return [`${batch.length - faults.length} kept`, ...faults].join('\n');
}

/** Every issue on the board and every open issue off it, with what `driftOf` reads. */
const fetchCards = async () => {
  const query = `query($endCursor: String) { organization(login: "uncovering-world") { projectV2(number: 2) { items(first: 100, after: $endCursor) { pageInfo { hasNextPage endCursor }
    nodes { fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } }
      content { ... on Issue { number title state repository { nameWithOwner } issueType { name } labels(first: 20) { nodes { name } } } } } } } } }`;
  const [pages, open] = await Promise.all([
    gh('api', 'graphql', '--paginate', '--slurp', '-f', `query=${query}`),
    gh('issue', 'list', '--state', 'open', '-L', '5000', '--json', 'number,title,state'),
  ]);
  const cards = cardsOf(JSON.parse(pages).flatMap((p) => p.data.organization.projectV2.items.nodes));
  const placed = new Set(cards.map((c) => c.number));
  return [...cards, ...JSON.parse(open).filter((i) => !placed.has(i.number)).map((i) => ({ ...i, status: null, type: null, labels: [] }))];
};

async function board(yes) {
  const [held, cards] = await Promise.all([holders(), fetchCards()]);
  const behind = cards.map((card) => ({ ...card, ...driftOf(card, held) })).filter((c) => c.why);
  const settled = behind.filter((c) => c.set);
  if (yes) for (const c of settled) await run(join(root, 'scripts/board.sh'), ['status', String(c.number), c.set], LIMITS);
  return [
    ...settled.map((c) => `#${c.number} ${c.title}: ${c.why}; ${yes ? 'set' : 'to be set'} to ${c.set}`),
    ...behind.filter((c) => !c.set).map((c) => `#${c.number} ${c.title}: ${c.why}; ask whoever holds it`),
  ].join('\n') || 'the board is in step';
}

async function mergedOf(pulls) {
  const merged = new Set();
  for (const p of pulls) {
    const { state } = JSON.parse(await gh('pr', 'view', String(Number(p)), '--json', 'state').catch(() => '{}'));
    if (state === 'MERGED') merged.add(p);
  }
  return merged;
}

async function close(ledger, numbers, yes) {
  await git('fetch', '-q', 'origin', 'main');
  const [held, openNow, named] = await Promise.all([
    holders(), fetchOpen(), git('grep', '-E', '(issue|slice)s?.?:.*[0-9]', 'origin/main', '--', '*.yaml', '*.mjs', '*.json', '*.ts', ':!*.test.*'),
  ]);
  const debtLines = named.split('\n').map((l) => l.replace(/^origin\/main:/, ''));
  const byNumber = new Map(openNow.map((i) => [i.number, i]));
  const lines = [];
  for (const n of numbers.map(Number)) {
    const verdict = ledger[n];
    const now = byNumber.get(n) ?? { state: 'CLOSED', children: [] };
    const merged = await mergedOf(verdict?.pulls ?? []);
    const refusal = mayNotClose(verdict, now, { holder: byNumber.has(n) ? holderOf(now, held) : null, merged, openIssues: byNumber, ledger, debts: ownedDebts(debtLines, n) });
    if (refusal) { lines.push(`#${n} stays open: ${refusal}`); continue; }
    if (yes) {
      const reason = verdict.verdict === 'done' ? ['--reason', 'completed'] : ['--duplicate-of', String(verdict.of)];
      await gh('issue', 'close', String(n), ...reason, '--comment', closingComment(verdict));
    }
    lines.push(`#${n} ${yes ? 'closed' : 'would be closed'}: ${closingComment(verdict).split('\n')[0]}`);
  }
  return lines.join('\n');
}

const homeDir = async () => join(dirname(await git('rev-parse', '--path-format=absolute', '--git-common-dir')), 'docs/local/issues-sweep');

/** What Syncer's look says of the sweep. */
export async function sweepDue() {
  const [milestones, dir] = await Promise.all([closedMilestones(), homeDir()]);
  return fullSweepLine(milestones, read(join(dir, 'full.json')), read(join(dir, 'snapshot.json')), read(join(dir, 'ledger.json')));
}

async function main() {
  const { values, positionals: [command, ...rest] } = parseArgs({
    allowPositionals: true,
    options: { dir: { type: 'string' }, limit: { type: 'string', default: '10' }, sample: { type: 'string' }, seed: { type: 'string', default: '1' }, second: { type: 'boolean' }, full: { type: 'boolean' }, yes: { type: 'boolean' } },
  });
  const dir = values.dir ?? await homeDir();
  if (command === 'fetch') return fetchAll(dir, values.full);
  if (command === 'board') return board(values.yes);
  const snapshot = read(join(dir, 'snapshot.json'));
  if (!snapshot) throw new Error('no snapshot: run fetch first');
  const file = join(dir, 'ledger.json');
  const ledger = read(file, {});
  if (command === 'next') return next(snapshot, ledger, read(join(dir, 'full.json')), values);
  if (command === 'facts') return facts(snapshot, rest);
  if (command === 'report') return report(ledger, new Map(snapshot.open.map((i) => [i.number, i])));
  if (command === 'close') return close(ledger, rest, values.yes);
  if (command === 'record') {
    const said = record(snapshot, ledger, JSON.parse(readFileSync(rest[0], 'utf8')), values.second);
    write(file, ledger);
    return said;
  }
  throw new Error('say fetch, next, facts, record, report, board or close');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(await main());
