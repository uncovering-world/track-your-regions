#!/usr/bin/env node
/**
 * How much of the account's weekly limit will be left when it resets, given
 * which sessions work, what they may spend and what they say lies ahead.
 *
 *   node scripts/limit-forecast.mjs --limits <folder> --plan <file> [--at <time>]
 *
 * Everything that changes is read, nothing is written here: the limit and its
 * reset from the saved figures (`scripts/session-spend.mjs` says in which
 * form), the spending from the transcripts, the rest from the plan:
 *
 *   {
 *     "leave": [3, 5],                                               per cent to be left at the reset
 *     "review": { "every": 24, "notSooner": 4, "last": "<time>" },   hours
 *     "changes": [{ "at": "<time>", "times": 2 }],                   from then on the same work takes twice the per cent
 *     "sessions": {
 *       "<name>": {
 *         "works": true, "share": 20, "before": 2.5, "priority": 1, "taskCost": [0.3, 0.5, 1],
 *         "estimate": {
 *           "given": "<time>", "tasks": [2, 3, 5], "size": [0.5, 1, 2],
 *           "phases": [{ "from": "<time>", "pace": 1 }, { "from": ["<early>", "<likely>", "<late>"], "pace": 2, "why": "..." }]
 *         }
 *       }
 *     }
 *   }
 *
 * `share` is what a session may spend, `before` what it had spent of this week
 * when it was given the share. The estimate is the session's own: the pull
 * requests it will finish by the reset, their size against its usual one, and
 * its pace against its usual working day from each moment on. `taskCost` is the
 * per cent of one of the tasks ahead where the past is no measure; then `size` is not asked. Three numbers are low,
 * likely, high; all but `works` may be left out.
 *
 * A session's spending is reckoned twice, by its pace and by its queue. Where
 * the two differ, the range covers both. The result's range comes from many
 * draws of all the inputs, low and high being what one draw in ten passes.
 *
 * The plans kept beside this one as `plan-*.json` hold the older estimates:
 * once a session has a few, its pace is corrected by how they came true.
 * `forecast.json`, written there too, is what `scripts/syncer-look.mjs` holds
 * the limit's figure to.
 *
 * `--at` makes the forecast of a past moment for the last figure known since,
 * beside what was really spent and what the plain pace of the day before says.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { HOUR, savedLimits, transcripts, WEEK, weightOf } from './session-spend.mjs';

const WEEK_HOURS = 7 * 24;
const DAY = 24;
// The figure is a whole per cent: over fewer points its rounding hides what a per cent is worth.
const POINTS = 15;
const FEW_POINTS = 5;
// How far the pace swings is read from blocks of so many hours, over the last days.
const BLOCK = 6;
const SWING_DAYS = 3;
// Fewer pull requests, or fewer estimates that ended, than this say nothing.
const ENOUGH_TASKS = 4;
const ENOUGH_ESTIMATES = 3;
// A day that weighs less than this part of a session's heaviest is no working day of it.
const WORKING_DAY = 0.1;
// An unplanned session that will spend less than this per cent is counted, and not talked about.
const SMALL = 0.5;
const DRAWS = 2000;
// A tenth of a normal distribution lies further out than this many deviations.
const TENTH = 1.2816;
// The two ways to reckon a session are both told when they differ more than this.
const APART = 2;

const sum = (numbers) => numbers.reduce((a, b) => a + b, 0);
const range = (low, likely, high) => ({ low: Math.min(low, likely), likely, high: Math.max(high, likely) });
const times = (r, by) => ({ low: r.low * by, likely: r.likely * by, high: r.high * by });
const around = (likely, off) => range(Math.max(0, likely - off), likely, likely + off);

function need(ok, what) {
  if (!ok) throw new Error(`the plan: ${what}`);
}
function knownKeys(object, keys, where) {
  for (const key of Object.keys(object)) need(keys.includes(key), `"${key}" of ${where} is not known`);
}
function moment(time, what) {
  const at = Date.parse(time);
  need(Number.isFinite(at), `${what} is no time`);
  return at;
}
function three(list, what) {
  need(Array.isArray(list) && list.length === 3 && list.every((n, i) => Number.isFinite(n) && n >= (list[i - 1] ?? 0)), `${what} must be low, likely, high`);
  return range(...list);
}

function parseEstimate({ given, tasks, size, phases = [], ...rest }, name) {
  knownKeys(rest, [], `the estimate of ${name}`);
  const of = (what) => `"${what}" of ${name}`;
  const starts = phases.map(({ from, pace }) => {
    need(Number.isFinite(pace) && pace >= 0, `a "pace" of ${name} must be a number`);
    const at = [from].flat().map((time) => moment(time, `a "from" of ${name}`));
    return { from: three(at.length === 1 ? [at[0], at[0], at[0]] : at, of('from')), pace };
  });
  return { given: moment(given, of('given')), tasks: tasks && three(tasks, of('tasks')), size: size ? three(size, of('size')) : range(1, 1, 1), phases: starts };
}

function parseSession(session, name) {
  const { works, taskCost, estimate } = session;
  knownKeys(session, ['works', 'share', 'before', 'priority', 'taskCost', 'estimate'], name);
  need(typeof works === 'boolean', `"works" of ${name} must be true or false`);
  for (const key of ['share', 'before', 'priority']) need(session[key] === undefined || (Number.isFinite(session[key]) && session[key] >= 0), `"${key}" of ${name} must be a number`);
  return { ...session, taskCost: taskCost && three(taskCost, `"taskCost" of ${name}`), estimate: estimate && parseEstimate(estimate, name) };
}

/** Reads the plan, and refuses what it could only misread. */
export function parsePlan(text) {
  const { leave, review = {}, changes = [], sessions = {} } = JSON.parse(text);
  need(Array.isArray(leave) && leave.length === 2 && leave[0] >= 0 && leave[0] <= leave[1], '"leave" must be two per cents, the smaller first');
  return {
    leave,
    review: { every: review.every ?? DAY, notSooner: review.notSooner ?? 0, last: review.last ? moment(review.last, '"review.last"') : null },
    changes: changes.map(({ at, times: by }) => { need(by > 0, '"times" of a change must be above nothing'); return { at: moment(at, '"at" of a change'), times: by }; }),
    sessions: Object.fromEntries(Object.entries(sessions).map(([name, s]) => [name, parseSession(s, name)])),
  };
}

/** The answers and the pull requests of the transcripts, each under its session's name. */
export function eventsOf(read) {
  const names = new Map(read.filter((t) => t.name && !t.helper).map((t) => [t.session, t.name]));
  const nameOf = (t) => names.get(t.session) ?? t.session.slice(0, 8);
  const spent = read.flatMap((t) => t.answers.map(({ at, model, usage }) => ({ name: nameOf(t), at, weight: weightOf(model, usage) ?? 0 })));
  const first = new Map();
  for (const { url, at, name } of read.flatMap((t) => t.opened.map((o) => ({ ...o, name: nameOf(t) })))) {
    if (!first.has(url) || at < first.get(url).at) first.set(url, { name, at });
  }
  return { spent, opened: [...first.values()].sort((a, b) => a.at - b.at) };
}

const weighed = (spent, from, to) => sum(spent.filter((e) => e.at > from && e.at <= to).map((e) => e.weight));

/**
 * The per cent one unit of weight takes: from the reset or the last change on,
 * unless the last points clearly say otherwise, so that a limit whose size
 * changed is measured anew by itself. What spends the limit unseen by the
 * transcripts is in it.
 */
export function perWeight(figures, spent, changes, now) {
  const changed = Math.max(0, ...changes.map((c) => c.at).filter((at) => at <= now));
  const known = figures.filter((f) => f.at <= now).sort((a, b) => b.at - a.at);
  const over = (from, last) => {
    const [points, weight] = [last.used - from.used, weighed(spent, from.at, last.at)];
    return weight ? range((points - 1) / weight, points / weight, (points + 1) / weight) : null;
  };
  for (const last of known) {
    const starts = [...known.filter((f) => f.resets === last.resets && f.at < last.at), { at: last.resets - WEEK_HOURS * HOUR, used: 0 }]
      .filter((f) => last.used - f.used >= FEW_POINTS && (f.at >= changed || last.at < changed));
    const whole = starts.length && over(starts.at(-1), last);
    if (!whole) continue;
    const near = starts.find((f) => last.used - f.used >= POINTS);
    const late = near && over(near, last);
    const moved = late && (late.low > whole.high || late.high < whole.low);
    // A stretch from before a change is worth what the changes since made of it.
    const since = changes.filter((c) => c.at > last.at && c.at <= now).reduce((by, c) => by * c.times, 1);
    return times(moved ? late : whole, since);
  }
  return null;
}

/** How a day's spending lies over its quarters, 1 being even, from whole days of all the sessions. */
export function clockOf(spent, now) {
  const oldest = spent.reduce((a, e) => Math.min(a, e.at), now);
  const days = Math.floor((now - oldest) / (DAY * HOUR));
  const quarters = [0, 0, 0, 0];
  for (const e of spent) if (e.at > now - days * DAY * HOUR) quarters[Math.floor(new Date(e.at).getHours() / BLOCK)] += e.weight;
  const all = sum(quarters);
  return days < SWING_DAYS || !all ? [1, 1, 1, 1] : quarters.map((q) => (4 * q) / all);
}

/** Hours from now to a moment as a function: a night's hour counts less, one after a change more. */
function hoursAhead(now, end, clock, changes) {
  const steps = [0];
  for (let at = now; at < end; at += HOUR) {
    const dearer = changes.filter((c) => c.at > now && c.at <= at).reduce((by, c) => by * c.times, 1);
    steps.push(steps.at(-1) + clock[Math.floor(new Date(at).getHours() / BLOCK)] * dearer * Math.min(1, (end - at) / HOUR));
  }
  return (at) => {
    const hour = Math.min(Math.max(0, (at - now) / HOUR), steps.length - 1);
    const whole = Math.floor(hour);
    return steps[whole] + (hour - whole) * ((steps[whole + 1] ?? steps[whole]) - steps[whole]);
  };
}

/**
 * What a session weighs in an hour over the last day, or null when it spent
 * nothing in it. Its range is how far the mean of the hours ahead may stand
 * from the mean of the day behind, by how the session's own blocks differ.
 */
export function paceOf(own, weekStart, now, ahead) {
  const long = Math.min(DAY, (now - weekStart) / HOUR);
  const likely = weighed(own, now - long * HOUR, now) / long;
  if (!likely) return null;
  const count = Math.floor(Math.min(SWING_DAYS * DAY, (now - weekStart) / HOUR) / BLOCK);
  const blocks = Array.from({ length: count }, (_, i) => weighed(own, now - (i + 1) * BLOCK * HOUR, now - i * BLOCK * HOUR) / BLOCK);
  // With one block or none nothing is known of the swing: from nothing to twice.
  return count < 2 ? range(0, likely, 2 * likely) : around(likely, TENTH * swing(blocks) * Math.sqrt(BLOCK / long + BLOCK / Math.max(ahead, BLOCK)));
}

function swing(values) {
  const mean = sum(values) / values.length;
  return Math.sqrt(sum(values.map((x) => (x - mean) ** 2)) / (values.length - 1));
}

/** What a session weighs in an hour of its usual working day, or null when no day of it is known. */
export function usualPace(own, now, ahead) {
  const days = Array.from({ length: 2 * 7 }, (_, i) => weighed(own, now - (i + 1) * DAY * HOUR, now - i * DAY * HOUR) / DAY);
  const working = days.filter((d) => d > WORKING_DAY * Math.max(...days));
  if (!working.length) return null;
  const likely = sum(working) / working.length;
  if (working.length < 2) return range(likely / 2, likely, 2 * likely);
  return around(likely, TENTH * swing(working) * Math.sqrt(1 / working.length + DAY / Math.max(ahead, DAY)));
}

/** What one pull request weighed: what its session spent since the one before. Null when they are too few. */
export function taskWeight(spent, opened) {
  const costs = [...Map.groupBy(opened, (o) => o.name)].flatMap(([name, own]) => {
    const mine = spent.filter((e) => e.name === name);
    return own.slice(1).map((o, i) => weighed(mine, own[i].at, o.at));
  }).sort((a, b) => a - b);
  if (costs.length < ENOUGH_TASKS) return null;
  const at = (part) => costs[Math.floor(part * (costs.length - 1))];
  // Many tasks together cost their mean, not their median: a few are very dear.
  return { ...range(at(0.25), sum(costs) / costs.length, at(0.75)), count: costs.length };
}

/** The part of the usual hours a session works through by a moment, its phases beginning as given. */
function worked(phases, starts, ahead, at) {
  return sum(phases.map(({ pace }, i) => pace * Math.max(0, ahead(Math.min(at, starts[i + 1] ?? Infinity)) - ahead(Math.min(at, starts[i])))));
}

/**
 * How a session's older estimates came true: what it spent for each unit it
 * foretold, over the time until the next estimate. Null while they are few.
 */
export function trueness(estimates, own, now) {
  const known = estimates.filter((e) => e.phases.length && e.given < now).sort((a, b) => a.given - b.given).filter((e, i, all) => e.given !== all[i - 1]?.given);
  const parts = known.flatMap((e, i) => {
    const until = Math.min(known[i + 1]?.given ?? now, now);
    const usual = usualPace(own.filter((s) => s.at <= e.given), e.given, DAY);
    const said = usual && usual.likely * worked(e.phases, e.phases.map((p) => p.from.likely), (at) => Math.max(0, at - e.given) / HOUR, until);
    return said && until - e.given >= BLOCK * HOUR ? [weighed(own, e.given, until) / said] : [];
  }).sort((a, b) => a - b);
  if (parts.length < ENOUGH_ESTIMATES) return null;
  const at = (part) => parts[Math.round(part * (parts.length - 1))];
  return { ...range(at(0.1), at(0.5), at(0.9)), count: parts.length };
}

function readSession(name, plan, { spent, opened, older }, { ratio, last, weekStart, now, end }) {
  const own = spent.filter((e) => e.name === name);
  const ahead = (end - now) / HOUR;
  // As `/syncer` reads a session's part of the week: the limit's own figure shared out by weight.
  const used = (weighed(own, weekStart, last.at) * last.used) / (weighed(spent, weekStart, last.at) || 1) + weighed(own, last.at, now) * ratio.likely;
  const measured = taskWeight(own, opened.filter((o) => o.name === name));
  const anybody = taskWeight(spent, opened);
  // Nobody's own past: that of all sessions, half to twice, and said to be a guess.
  const cost = (plan.taskCost && times(plan.taskCost, 1 / ratio.likely)) ?? measured ?? (anybody && range(anybody.low / 2, anybody.likely, anybody.high * 2));
  const { phases = [], tasks = null } = plan.estimate ?? {};
  const size = plan.taskCost ? range(1, 1, 1) : plan.estimate?.size ?? null;
  return {
    name, plan, tasks, size, cost, measured,
    phases: phases.length ? phases : [{ from: range(now, now, now), pace: 1 }],
    pace: phases.length ? usualPace(own, now, ahead) : paceOf(own, weekStart, now, ahead),
    came: phases.length ? trueness(older.filter((o) => o.name === name).map((o) => o.estimate), own, now) : null,
    // A `before` of the week that ended is more than was spent of this one: it gives nothing back.
    room: plan.share === undefined ? null : Math.max(0, plan.share - Math.max(0, used - (plan.before ?? 0))),
    guess: Boolean(tasks) && !plan.taskCost && !measured,
  };
}

/** The same draws each time, so that two runs on the same figures say the same. */
function randomFrom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** One draw of a session: what it spends in per cent by each moment, by its pace, its queue and both. */
function drawSession(s, { ratio, ahead, plain, end, points }, draw, random) {
  const of = (what, r) => draw(`${what} ${s.name}`, r);
  const starts = s.phases.map((p, i) => of(`when phase ${i + 1} begins for`, p.from));
  const upTo = (at) => worked(s.phases, starts, ahead, at);
  const all = upTo(end);
  const byPace = s.pace && of('the pace of', s.pace) * (s.came ? of('how the estimates come true of', s.came) : 1) * all * ratio;
  // The queue's work costs more after a change, as the hours do it is done in.
  const dearer = all ? all / worked(s.phases, starts, plain, end) : 1;
  const one = s.cost && of('the cost of a task of', s.cost) * ratio * dearer;
  const byQueue = s.tasks && s.cost ? of('the tasks left to', s.tasks) * of('the size of the tasks of', s.size) * one : null;
  // Where both speak neither is taken as the right one: each draw stands somewhere between.
  const between = random();
  // Where nothing is known of it, anything up to its share.
  let wants = byPace ?? byQueue ?? between * (s.room ?? 0);
  if (byPace !== null && byQueue !== null) wants = between * byPace + (1 - between) * byQueue;
  // Who has used a share up still finishes the task at hand, and the share itself is read by weight.
  const over = s.room > 0 ? random() * (one ?? 0) : 0;
  const may = s.room === null ? Infinity : of('where the share ends of', s.roomRange) + over;
  const part = (at) => (all ? upTo(at) / all : ahead(at) / ahead(end));
  return { byPace, byQueue, by: points.map((at) => Math.min(may, wants * part(at))) };
}

function tenths(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const at = (part) => sorted[Math.round(part * (sorted.length - 1))];
  return { low: at(0.1), likely: at(0.5), high: at(0.9) };
}

/** How much of the total's ups and downs goes with an input's. */
function goesWith(values, total) {
  const [a, b] = [values, total].map((list) => { const mean = sum(list) / list.length; return list.map((x) => x - mean); });
  const both = Math.sqrt(sum(a.map((x) => x * x)) * sum(b.map((x) => x * x)));
  return both ? (sum(a.map((x, i) => x * b[i])) / both) ** 2 : 0;
}

/** What the sessions spend by each moment, from many draws of everything uncertain. */
export function simulate(sessions, { ratio, ahead, plain = ahead, end, points }) {
  const random = randomFrom(1);
  const seen = new Map();
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const draw = (what, r) => {
    const z = normal() / TENTH;
    const value = Math.max(0, r.likely + z * (z < 0 ? r.likely - r.low : r.high - r.likely));
    if (!seen.has(what)) seen.set(what, []);
    seen.get(what).push(value);
    return value;
  };
  const off = Math.max(ratio.high / ratio.likely - 1, 1 - ratio.low / ratio.likely);
  const own = sessions.map((s) => ({ ...s, roomRange: s.room === null ? null : around(s.room, s.room * off) }));
  const runs = Array.from({ length: DRAWS }, () => {
    const worth = draw('what a per cent is worth', ratio);
    return own.map((s) => drawSession(s, { ratio: worth, ahead, plain, end, points }, draw, random));
  });
  const totals = points.map((_, i) => runs.map((run) => sum(run.map((s) => s.by[i]))));
  const moves = [...seen].map(([what, values]) => ({ what, part: goesWith(values, totals.at(-1)) }));
  return {
    points: totals.map(tenths),
    widest: moves.reduce((a, b) => (b.part > (a?.part ?? 0) ? b : a), null)?.what ?? null,
    each: sessions.map((s, j) => {
      const by = (key) => (runs[0][j][key] === null ? null : tenths(runs.map((run) => run[j][key])));
      return { ...s, spend: tenths(runs.map((run) => run[j].by.at(-1))), byPace: by('byPace'), byQueue: by('byQueue') };
    }),
  };
}

/** What a postponed session's queue asks for in per cent, the hours ahead being so much dearer, or null when nobody said. */
function asked(s, ratio, dearer) {
  if (!s.tasks || !s.cost) return null;
  const parts = [s.tasks, s.size, s.cost, ratio];
  return { low: parts.reduce((a, r) => a * r.low, dearer), likely: parts.reduce((a, r) => a * r.likely, dearer), high: parts.reduce((a, r) => a * r.high, dearer) };
}

/** The forecast of one moment up to another, or a word on why there is none. */
export function forecast({ figures, plan, events, older = [], now, until }) {
  const known = figures.filter((f) => f.at <= now);
  const last = known.reduce((a, b) => (!a || b.at > a.at ? b : a), null);
  if (!last || last.resets <= now) return { none: 'the week has no figure yet' };
  const ratio = perWeight(known, events.spent, plan.changes, now);
  if (!ratio) return { none: 'too little is spent to tell what a per cent is worth' };
  const weekStart = last.resets - WEEK_HOURS * HOUR;
  const end = last.resets;
  const spent = events.spent.filter((e) => e.at <= now);
  const seen = { spent, opened: events.opened.filter((o) => o.at <= now), older };
  const clock = clockOf(spent, now);
  const [ahead, plain] = [plan.changes, []].map((changes) => hoursAhead(now, end, clock, changes));
  const lately = new Set(spent.filter((e) => e.weight && e.at > Math.max(weekStart, now - DAY * HOUR)).map((e) => e.name));
  const all = [...new Set([...Object.keys(plan.sessions), ...lately])]
    .map((name) => readSession(name, plan.sessions[name] ?? { works: true, unplanned: true }, seen, { ratio, last, weekStart, now, end }));
  // A moment every quarter of a day, for the figure to be held to on the way.
  const way = Array.from({ length: Math.floor((end - now) / (BLOCK * HOUR)) }, (_, i) => now + (i + 1) * BLOCK * HOUR);
  const points = until ? [until] : [...way, end];
  const { points: spends, widest, each } = simulate(all.filter((s) => s.plan.works), { ratio, ahead, plain, end, points });
  // What was spent since the figure was told is not in it.
  const used = last.used + weighed(spent, last.at, now) * ratio.likely;
  return {
    last, used, ratio, weekStart, end, widest, spend: spends.at(-1), way: points.map((at, i) => ({ at, ...spends[i] })),
    working: each.map((s) => ({ ...s, quiet: Boolean(s.plan.unplanned) && s.spend.likely < SMALL })),
    waiting: all.filter((s) => !s.plan.works).map((s) => ({ ...s, asks: asked(s, ratio, ahead(end) / plain(end)) })),
    plain: (weighed(spent, now - DAY * HOUR, now) / DAY) * ((points.at(-1) - now) / HOUR) * ratio.likely,
  };
}

/** The postponed sessions by priority, and whether each fits into what would be left. */
export function fitting({ waiting, used, spend }, [least]) {
  let left = 100 - used - spend.likely;
  return waiting.toSorted((a, b) => (a.plan.priority ?? Infinity) - (b.plan.priority ?? Infinity)).map((s) => {
    const fits = s.asks !== null && left - s.asks.likely >= least;
    if (fits) left -= s.asks.likely;
    return { ...s, fits };
  });
}

/** Why the plan is to be looked at again by the calendar, or nothing: what a look can tell without the transcripts. */
export function dueReasons({ review, changes }, weekStart, now) {
  if (review.last !== null && now - review.last < review.notSooner * HOUR) return [];
  const since = (at) => at <= now && at > (review.last ?? 0);
  return [
    since(weekStart) && 'the limit has reset',
    changes.some((c) => since(c.at)) && 'a per cent is worth something else now',
    (review.last === null || now - review.last >= review.every * HOUR) && 'its time has come',
  ].filter(Boolean);
}

/** Why the plan does not fit what is ahead, or nothing. */
export function planReasons({ used, spend, working }, [least, most]) {
  const left = 100 - used - spend.likely;
  const loud = working.filter((s) => !s.quiet);
  return [
    left < least && 'too little would be left',
    left > most && 'too much would be left',
    ...loud.filter((s) => s.room === 0).map((s) => `${s.name} has used its share up`),
    ...loud.filter((s) => s.plan.unplanned).map((s) => `${s.name} is not in the plan`),
  ].filter(Boolean);
}

const two = (n) => String(n).padStart(2, '0');
const when = (at) => { const d = new Date(at); return `${two(d.getDate())}.${two(d.getMonth() + 1)} ${two(d.getHours())}:${two(d.getMinutes())}`; };
const pct = (n) => (n < 9.95 ? Math.max(0, n).toFixed(1) : n.toFixed(0));
const spread = (r) => `${pct(r.likely)}% (${pct(r.low)} to ${pct(r.high)})`;

function sessionLine(s, ratio) {
  const apart = s.byPace && s.byQueue && Math.max(s.byPace.likely / s.byQueue.likely, s.byQueue.likely / s.byPace.likely) > APART;
  const wants = Math.max(s.byPace?.likely ?? 0, s.byQueue?.likely ?? 0);
  return [
    `  ${s.name}: ${spread(s.spend)} more`,
    s.plan.unplanned && 'not in the plan, taken at its pace',
    apart && `its two reckonings differ: ${spread(s.byPace)} by its pace, ${spread(s.byQueue)} by its queue`,
    s.room === 0 && 'its share is used up',
    s.room > 0 && wants > s.room && (s.byQueue?.likely ?? Infinity) >= s.room && `its share ends first, ${pct(s.room)}% is left of it`,
    s.byQueue && s.byPace && s.byQueue.likely < Math.min(s.byPace.likely, s.room ?? Infinity) && 'its tasks run out first',
    !s.byPace && !s.byQueue && 'nothing tells what it will spend: anything up to its share',
    !s.plan.unplanned && !s.plan.estimate && 'it gave no estimate',
    s.guess && 'the cost of its tasks is a guess from the other sessions',
    s.measured && `a pull request took it ${spread(times(s.measured, ratio.likely))}, by ${s.measured.count}`,
    s.came && `it spent ${s.came.likely.toFixed(1)} of what it foretold (${s.came.low.toFixed(1)} to ${s.came.high.toFixed(1)}), by ${s.came.count} estimates`,
  ].filter(Boolean).join('; ');
}

function waitingLine({ name, asks, guess, fits }) {
  if (!asks) return `  waiting: ${name}, the plan does not say what it asks`;
  return [`  waiting: ${name}, asks ${spread(asks)}`, guess && 'a guess', fits ? 'fits' : 'does not fit'].filter(Boolean).join(', ');
}

/** The forecast as lines. */
export function forecastLines(f, plan, now) {
  if (f.none) return [`no forecast: ${f.none}`];
  const rest = (spent) => Math.max(0, 100 - f.used - spent);
  const left = { low: rest(f.spend.high), likely: rest(f.spend.likely), high: rest(f.spend.low) };
  const reasons = [...planReasons(f, plan.leave), ...dueReasons(plan, f.weekStart, now)];
  return [
    `by the reset on ${when(f.end)}: ${spread(f.spend)} more is spent and ${spread(left)} is left; the aim is ${plan.leave.join(' to ')}%`,
    ...(reasons.length ? [`  look at the plan: ${reasons.join('; ')}`] : []),
    ...(f.widest ? [`  least certain: ${f.widest}`] : []),
    `  one per cent is a weight of about ${(1 / f.ratio.likely).toFixed(0)} (${(1 / f.ratio.high).toFixed(0)} to ${(1 / f.ratio.low).toFixed(0)})`,
    ...f.working.filter((s) => !s.quiet).map((s) => sessionLine(s, f.ratio)),
    ...fitting(f, plan.leave).map(waitingLine),
  ];
}

/** A past forecast against what came: the last figure told since, in the same week. */
export function checkLines({ figures, plan, events, older, at }) {
  const then = forecast({ figures, plan, events, older, now: at });
  if (then.none) return [`no forecast: ${then.none}`];
  const later = figures.filter((f) => f.resets === then.last.resets && f.at > at).reduce((a, b) => (!a || b.at > a.at ? b : a), null);
  if (!later) return ['no figure was told since'];
  const f = forecast({ figures, plan, events, older, now: at, until: later.at });
  return [
    `from ${when(at)} to ${when(later.at)}, told then: ${spread(f.spend)} more`,
    `  really spent: ${pct(later.used - f.used)}%; the plain pace of the day before said ${pct(f.plain)}%`,
  ];
}

const weekFigures = (limits) => (savedLimits(limits).find(([name]) => name === WEEK)?.[1] ?? [])
  .map((f) => ({ at: f.at, used: f.used_percentage, resets: f.resets_at * 1000 }));

/** The estimates of the plans kept beside this one; the rest of an old plan is not read, whatever its form was. */
function olderEstimates(folder) {
  return readdirSync(folder).filter((f) => /^plan-.*\.json$/.test(f)).flatMap((f) => Object.entries(JSON.parse(readFileSync(join(folder, f), 'utf8')).sessions ?? {}))
    .filter(([, s]) => s.estimate).map(([name, { estimate }]) => ({ name, estimate: parseEstimate(estimate, name) }));
}

/** Whether the plan is to be reviewed, in a moment: by the calendar, and by the figure against the way last foretold. */
export function reviewLine({ figures, plan, foretold, now }) {
  const last = figures.reduce((a, b) => (!a || b.at > a.at ? b : a), null);
  // A week that ended since its last figure has begun anew at its end.
  const begun = (end) => (end <= now ? end : end - WEEK_HOURS * HOUR);
  const reasons = last ? dueReasons(plan, begun(last.resets), now) : [];
  const early = plan.review.last !== null && now - plan.review.last < plan.review.notSooner * HOUR;
  // The point of the way next to the figure; before the first and after a reset there is none.
  const beside = last && foretold?.end === last.resets ? foretold.way.findLast((p) => p.at <= last.at) : null;
  // A figure is a whole per cent, and it was told some time after the point.
  if (beside && !early && last.used < beside.low - 1) reasons.push(`${last.used}% is used, less than the ${pct(beside.low)}% foretold at least`);
  const next = beside && foretold.way.find((p) => p.at > last.at);
  if (next && !early && last.used > next.high + 1) reasons.push(`${last.used}% is used, more than the ${pct(next.high)}% foretold at most`);
  const said = foretold ? `${pct(foretold.left)}% would be left, foretold ${when(foretold.at)}` : 'nothing is foretold yet';
  return reasons.length ? `REVIEW the plan: ${reasons.join('; ')} (${said})` : said;
}

/** The same from the files, for a look. */
export function reviewReport({ limits, planFile, now = Date.now() }) {
  let foretold = null;
  try {
    foretold = JSON.parse(readFileSync(join(dirname(planFile), 'forecast.json'), 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return reviewLine({ figures: weekFigures(limits), plan: parsePlan(readFileSync(planFile, 'utf8')), foretold, now });
}

/** The whole forecast as text, kept for the looks to come. */
export async function forecastReport({ limits, planFile, at = null, now = Date.now() }) {
  const plan = parsePlan(readFileSync(planFile, 'utf8'));
  const figures = weekFigures(limits);
  const older = olderEstimates(dirname(planFile));
  // Read whole: a tail would leave out most of a long session's pull requests, and make them look cheap.
  // One week more than this one, for what a pull request costs and what a per cent was worth.
  const events = eventsOf(await transcripts(now, 2 * WEEK_HOURS, Infinity));
  if (at !== null) return checkLines({ figures, plan, events, older, at }).join('\n');
  const f = forecast({ figures, plan, events, older, now });
  if (!f.none) {
    const way = f.way.map((p) => ({ at: p.at, low: f.used + p.low, likely: f.used + p.likely, high: f.used + p.high }));
    writeFileSync(join(dirname(planFile), 'forecast.json'), JSON.stringify({ at: now, end: f.end, left: Math.max(0, 100 - f.used - f.spend.likely), way }));
  }
  return forecastLines(f, plan, now).join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { limits: { type: 'string' }, plan: { type: 'string' }, at: { type: 'string' } } });
  if (!values.limits || !values.plan) throw new Error('usage: limit-forecast.mjs --limits <folder> --plan <file> [--at <time>]');
  const at = values.at === undefined ? null : Date.parse(values.at);
  if (Number.isNaN(at)) throw new Error('--at is no time');
  console.log(await forecastReport({ limits: values.limits, planFile: values.plan, at }));
}
