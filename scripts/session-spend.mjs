#!/usr/bin/env node
/**
 * What each Claude Code session on this machine spent lately, and how much of
 * the account's limits is used: the "limits" part of `scripts/syncer-look.mjs`.
 *
 *   node scripts/session-spend.mjs [<folder of saved limit figures>]
 *
 * It reads the sessions' transcripts for their names, models and token counts
 * only. The weight is what the tokens would cost at list price: good for
 * comparing sessions, and no bill. Sessions on other machines are not seen.
 *
 * The limits themselves are not in the transcripts. Claude Code hands them to
 * its status line (`rate_limits`), so they are known only where a status line
 * saves them as `<folder>/<limit>/<session>`, one JSON object each with
 * `used_percentage` and `resets_at`.
 *
 * It also says when the models and effort of the agents' roles are to be
 * checked again, since the transcripts are where a new model is seen first.
 */
import { createReadStream, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export const HOUR = 3_600_000;
export const WINDOWS = [1, 5, 24];
// A day's work is at a transcript's end, and some grow past a gigabyte.
const TAIL_BYTES = 150_000_000;
const SHOWN = 8;
export const WEEK = 'seven_day';
// A figure is a whole per cent, so a pace over fewer hours says little.
const PACE_HOURS = 5;

// USD for a million tokens: input, output, cache read. A cache write is priced
// from the input: 1.25 of it for five minutes, twice for an hour.
const PRICES = { fable: [8, 40, 0.2], opus: [4, 20, 0.2], sonnet: [2, 10, 0.1], haiku: [0.1, 0.5, 0.01] };

// The models the levels of the roles were checked for, and the day. The older ones are here so that an old
// session, resumed, asks for nothing. docs/tech/agent-roles.md § When a model changes says when to edit it.
export const LEVELS_CHECKED = {
  on: '2026-12-26',
  models: ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-opus-5-5', 'claude-sonnet-5-5'],
};
const LEVELS_LAST_DAYS = 92;

/** What one answer weighs in USD at list price, or null for a model with no price here. */
export function weightOf(model, usage) {
  const price = Object.entries(PRICES).find(([family]) => model.includes(family))?.[1];
  if (!price) return null;
  const [input, output, read] = price;
  const hour = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const written = usage.cache_creation_input_tokens ?? 0;
  return ((usage.input_tokens ?? 0) * input + (written - hour) * input * 1.25 + hour * input * 2
    + (usage.cache_read_input_tokens ?? 0) * read + (usage.output_tokens ?? 0) * output) / 1e6;
}

/**
 * The name and the answers of one transcript. An answer is written once per
 * content block, each time with the usage so far, so the last one counts.
 * `opened` are the pull requests it links, each with the first moment it did.
 */
export async function readTranscript(lines) {
  let name = null;
  const answers = new Map();
  const opened = new Map();
  for await (const line of lines) {
    if (!line.includes('"customTitle"') && !line.includes('"usage"') && !line.includes('"pr-link"')) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue; // the first line of a tail, or one still being written
    }
    if (entry.type === 'pr-link' && !opened.has(entry.prUrl)) opened.set(entry.prUrl, Date.parse(entry.timestamp));
    if (entry.customTitle) name = entry.customTitle;
    const { usage, model } = entry.message ?? {};
    if (entry.type === 'assistant' && usage) answers.set(entry.requestId ?? entry.uuid, { at: Date.parse(entry.timestamp), model: model ?? '', usage });
  }
  return { name, answers: [...answers.values()], opened: [...opened].map(([url, at]) => ({ url, at })) };
}

/** What the answers since a moment weigh, and how many have no price here. */
function weigh(answers, since) {
  const recent = answers.filter(({ at, model }) => at > since && model !== '<synthetic>');
  const weights = recent.map(({ model, usage }) => weightOf(model, usage));
  return { weight: weights.reduce((sum, w) => sum + (w ?? 0), 0), unpriced: weights.filter((w) => w === null).length };
}

/** Each session's weight in the last hours, the heaviest first. */
export function spendIn(transcripts, hours, now) {
  const sessions = new Map();
  let unpriced = 0;
  for (const { session, helper, name, answers } of transcripts) {
    const sum = sessions.get(session) ?? { name: null, weight: 0, helpers: 0 };
    if (name && !helper) sum.name = name;
    const own = weigh(answers, now - hours * HOUR);
    sum.weight += own.weight;
    sum.helpers += helper ? own.weight : 0;
    unpriced += own.unpriced;
    sessions.set(session, sum);
  }
  const rows = [...sessions].map(([id, s]) => ({ ...s, id, name: s.name ?? id.slice(0, 8) }))
    .filter((s) => s.weight > 0).sort((a, b) => b.weight - a.weight);
  return { rows, total: rows.reduce((sum, s) => sum + s.weight, 0), unpriced };
}

/**
 * What each session took of the week's limit since it was reset, as a line. The
 * limit's own figure is shared out by weight, so it is a near guess: a session
 * on another machine is not seen, and its part falls to those that are. `cut`
 * names the sessions whose transcript was too long to be read from the reset.
 */
export function weekLine({ rows, total }, used, cut = new Set()) {
  // A session started anew goes on under its name, and so does its share.
  const byName = Map.groupBy(rows, (s) => s.name);
  const shares = [...byName].map(([name, own]) => ({ name: shortName({ name }), own, share: own.reduce((sum, s) => sum + (used * s.weight) / total, 0) }));
  const each = shares.filter(({ share }) => share >= 0.1).sort((a, b) => b.share - a.share)
    .map(({ name, own, share }) => `${name} ${share.toFixed(1)}%${own.some((s) => cut.has(s.id)) ? ' or more' : ''}`);
  return `of the week's limit since the reset, about: ${each.join(', ') || 'nothing'}`;
}

/** Says that the roles' levels are to be checked again: for a model they were not checked for, or by age. */
export function levelsLine(transcripts, now, { on, models } = LEVELS_CHECKED) {
  const used = transcripts.flatMap(({ answers }) => answers).filter(({ at }) => at > now - Math.max(...WINDOWS) * HOUR);
  const known = (model) => models.some((m) => model === m || model.startsWith(`${m}-20`) || model.startsWith(`${m}[`));
  const fresh = [...new Set(used.map(({ model }) => model))].filter((m) => m && m !== '<synthetic>' && !known(m));
  const days = Math.floor((now - Date.parse(on)) / (24 * HOUR));
  const where = 'docs/tech/agent-roles.md § When a model changes';
  if (fresh.length) return `levels: not checked for ${fresh.join(', ')}, see ${where}`;
  return days > LEVELS_LAST_DAYS ? `levels: last checked ${days} days ago, see ${where}` : null;
}

const shortName = ({ name }) => name.replace(/\s+/g, ' ').slice(0, 40);
const percent = (part, whole) => Math.round((100 * part) / whole);

function shareLine(session, total) {
  const { weight, helpers } = session;
  const ofHelpers = percent(helpers, weight);
  const note = ofHelpers ? ` (its helpers ${ofHelpers}% of that)` : '';
  return `${shortName(session)} ${percent(weight, total)}%${note}`;
}

/** One window as a line. */
export function spendLine(hours, { rows, total, unpriced }) {
  const each = rows.slice(0, SHOWN).map((s) => shareLine(s, total));
  const left = rows.length > SHOWN ? [`${rows.length - SHOWN} more`] : [];
  const missed = unpriced ? `; ${unpriced} answers of a model with no price in session-spend.mjs are not counted` : '';
  return `last ${hours} h, weight ${total.toFixed(0)}: ${[...each, ...left].join(', ') || 'nothing'}${missed}`;
}

/** One limit as a line: how much is used, how old the figure is, when it resets. */
export function limitLine(name, { used_percentage: used, resets_at: resets }, savedAt, now) {
  const left = (resets * 1000 - now) / HOUR;
  if (left <= 0) return `${name}: has reset since its last figure`;
  return `${name}: ${used}% used, told ${Math.round((now - savedAt) / 60_000)} min ago, resets in ${left.toFixed(1)} h`;
}

const two = (n) => String(n).padStart(2, '0');
const moment = (at) => { const d = new Date(at); return `${two(d.getDate())}.${two(d.getMonth() + 1)} ${two(d.getHours())}:${two(d.getMinutes())}`; };

/**
 * Whether the week's limit lasts until it resets, as lines: at the pace since
 * the reset, and at the pace of the last hours. A session's file keeps the
 * figure it was last told, so the files of idle sessions are the past figures.
 * `figures` are `{ used, resets, at }`, times in milliseconds.
 */
export function paceLines(figures, now) {
  const last = figures.reduce((a, b) => (b.at > a.at ? b : a));
  const week = figures.filter((f) => f.resets === last.resets);
  const past = week.filter((f) => f.at <= last.at - PACE_HOURS * HOUR).reduce((a, b) => (!a || b.at > a.at ? b : a), null);
  const lines = [['since the reset', { at: last.resets - 7 * 24 * HOUR, used: 0 }], ...(past ? [[`since ${moment(past.at)}`, past]] : [])];
  if (last.resets <= now || last.at - lines[0][1].at < PACE_HOURS * HOUR || last.used >= 100) return [];
  const lasting = (100 - last.used) / ((last.resets - last.at) / HOUR);
  return lines.map(([since, from]) => {
    const hours = (last.at - from.at) / HOUR;
    const pace = (last.used - from.used) / hours;
    // Between two figures in whole per cents, one point may be rounding: it asks only when the pace is too high without it.
    const sure = pace - 1 / hours > lasting;
    const says = `at ${pace.toFixed(2)}% an hour ${since} it`;
    const ends = last.at + ((100 - last.used) / pace) * HOUR;
    if (pace <= lasting) return `  ${says} lasts until the reset on ${moment(last.resets)}`;
    return `  ${sure ? 'ASKS: ' : ''}${says} ends on ${moment(ends)}, before the reset on ${moment(last.resets)}; ${lasting.toFixed(2)}% an hour would last`;
  });
}

/** The saved figures of each limit: `[name, figures]`, a figure with the time it was saved. */
export function savedLimits(folder) {
  return readdirSync(folder).sort().map((name) => [name, readdirSync(join(folder, name)).map((f) => join(folder, name, f))
    .map((f) => ({ ...JSON.parse(readFileSync(f, 'utf8')), at: statSync(f).mtimeMs }))]);
}

const newest = (figures) => figures.reduce((a, b) => (b.at > a.at ? b : a));

function limitLines([name, figures], now) {
  if (!figures.length) return [`${name}: no figure saved`];
  const last = newest(figures);
  const pace = name === WEEK ? paceLines(figures.map((f) => ({ at: f.at, used: f.used_percentage, resets: f.resets_at * 1000 })), now) : [];
  return [limitLine(name, last, last.at, now), ...pace];
}

/** The week's last figure while its week runs, with the hours since the reset, or null. */
function weekOf(limits, now) {
  const figures = limits.find(([name]) => name === WEEK)?.[1] ?? [];
  if (!figures.length) return null;
  const { used_percentage: used, resets_at: resets } = newest(figures);
  return resets * 1000 > now ? { used, hours: 7 * 24 - (resets * 1000 - now) / HOUR } : null;
}

/** The transcripts written to within so many hours, of each at most the last `tail` bytes. */
export async function transcripts(now, hours, tail = TAIL_BYTES) {
  const root = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude'), 'projects');
  const recent = readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.jsonl')).map((f) => join(root, f))
    .map((file) => ({ file, stat: statSync(file) })).filter(({ stat }) => stat.mtimeMs > now - hours * HOUR);
  return Promise.all(recent.map(async ({ file, stat }) => {
    // <project>/<session>.jsonl, and a helper's under <project>/<session>/subagents/
    const [, session, ...inside] = relative(root, file).split(sep);
    const lines = createInterface({ input: createReadStream(file, { start: Math.max(0, stat.size - tail) }), crlfDelay: Infinity });
    return { session: session.replace(/\.jsonl$/, ''), helper: inside.length > 0, whole: stat.size <= tail, ...await readTranscript(lines) };
  }));
}

/** The whole part as text. */
export async function limitsReport(folder, now = Date.now()) {
  const limits = folder ? savedLimits(folder) : [];
  const week = weekOf(limits, now);
  const read = await transcripts(now, Math.max(...WINDOWS, week?.hours ?? 0));
  const told = folder ? limits.flatMap((limit) => limitLines(limit, now)) : ['the account\'s figure: unknown, setup.json names no "limits" folder'];
  const from = week && now - week.hours * HOUR;
  const cut = new Set(read.filter((t) => week && !t.whole && t.answers.every((a) => a.at > from)).map((t) => t.session));
  const shares = week ? [weekLine(spendIn(read, week.hours, now), week.used, cut)] : [];
  const spend = WINDOWS.map((hours) => spendLine(hours, spendIn(read, hours, now)));
  return [...told, ...shares, ...spend, levelsLine(read, now)].filter(Boolean).join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(await limitsReport(process.argv[2]));
