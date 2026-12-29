#!/usr/bin/env node
/**
 * The internal list of what Wikidata lacks or has wrong, as whoever works here meets it (#3819).
 *
 *   node scripts/wikidata-finding.mjs add --item Q1711677 --property P276 --silent --right "Grand Egyptian Museum" --evidence <url> --by <session>
 *   node scripts/wikidata-finding.mjs add --file <findings.jsonl>    several at once, an object a line
 *   node scripts/wikidata-finding.mjs update --item Q… --property P… [--says "…"] (--right "…" | --settled | --note "…")
 *   node scripts/wikidata-finding.mjs list [--missing | --wrong | --undecided | --settled] [--item Q…]
 *   node scripts/wikidata-finding.mjs check
 *
 * What Wikidata says is `--says "…"`, or `--silent` where it says nothing. What is right is `--right "…"`,
 * or `--undecided` where nobody knows it yet; `--evidence` then says where the gap or the other value was met.
 * `--keep "<why>"` marks a finding that may not go to Wikidata. One that rests on OpenStreetMap alone is marked
 * by itself, since its licence (ODbL) does not allow it.
 *
 * The list is `docs/local/wikidata-findings.jsonl` of the main checkout, one for every worktree. Git ignores
 * it, and nothing is sent anywhere. A finding is known by its item, its property and what Wikidata says.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, rmdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

/** What a statement can be about besides a property. */
const PARTS = ['label', 'description', 'sitelink', 'item'];
const OSM = /(^|[/.])(openstreetmap\.org|osm\.org)\b|^(node|way|relation)\/\d+$/i;

export const keyOf = ({ item, property, says }) => JSON.stringify([item, property, says]);

/** What is wrong with a finding, in one line, or null. `says` and `right` are null for "nothing" and "nobody knows". */
export function faultOf(finding) {
  const { item, property, says, right, evidence, by, found } = finding;
  const text = (value) => typeof value === 'string' && value.trim() !== '';
  if (!/^Q[1-9]\d*$/.test(item ?? '')) return `item: "${item}" is no Wikidata id, such as Q1711677`;
  if (!/^P[1-9]\d*$/.test(property ?? '') && !PARTS.includes(property)) return `property: "${property}" is neither a property, such as P276, nor one of ${PARTS.join(', ')}`;
  if (says !== null && !text(says)) return 'says what Wikidata says: --says "…", or --silent';
  if (right !== null && !text(right)) return 'says what is right: --right "…", or --undecided';
  if (says !== null && says === right) return 'what is right is what Wikidata says already';
  if (!text(evidence)) return 'says where it is known from: --evidence';
  if (!text(by)) return 'says who found it: --by';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(found ?? '')) return `found: "${found}" is no date`;
  return null;
}

const OSM_ALONE = 'OpenStreetMap alone (ODbL)';

/** Why a finding may not be passed on, or null: the reason given by hand, or that its evidence is OpenStreetMap alone. */
const keptBecause = ({ keep, evidence }) => {
  if (keep && keep !== OSM_ALONE) return keep;
  const sources = String(evidence).split(/\s+/).filter(Boolean);
  return sources.length > 0 && sources.every((source) => OSM.test(source)) ? OSM_ALONE : null;
};

/** A finding as the list holds it. */
export const lineOf = (given, today) => ({
  item: given.item, name: given.name ?? null, property: given.property, says: given.says, right: given.right,
  evidence: given.evidence, keep: keptBecause(given), by: given.by, found: given.found ?? today, note: given.note ?? null, settled: given.settled ?? null,
});

/** The list with the new findings, and which were there already. A fault in any refuses them all. */
export function added(list, given, today) {
  const known = new Set(list.map(keyOf));
  const fresh = [];
  const already = [];
  for (const [at, one] of given.entries()) {
    const finding = lineOf(one, today);
    const fault = faultOf(finding);
    if (fault) throw new Error(given.length > 1 ? `finding ${at + 1}: ${fault}` : fault);
    if (known.has(keyOf(finding))) already.push(finding);
    else fresh.push(finding);
    known.add(keyOf(finding));
  }
  return { list: [...list, ...fresh], fresh, already };
}

/** The list with one finding changed. `says` may be left out where the item has one finding on that property. */
export function updated(list, { item, property, says }, change) {
  const found = list.filter((one) => one.item === item && one.property === property && (says === undefined || one.says === says));
  if (found.length !== 1) throw new Error(found.length === 0 ? `no finding on ${property} of ${item}` : `${found.length} findings on ${property} of ${item}: name one by --says or --silent`);
  const changed = { ...found[0], ...change };
  const next = { ...changed, keep: keptBecause(changed) };
  const fault = faultOf(next);
  if (fault) throw new Error(fault);
  return list.map((one) => (one === found[0] ? next : one));
}

/** A finding may be of two: Wikidata lacks the point, and nobody here has found it either. */
const KINDS = {
  missing: (one) => !one.settled && one.says === null,
  wrong: (one) => !one.settled && one.right !== null && one.says !== null,
  undecided: (one) => !one.settled && one.right === null,
  settled: (one) => one.settled !== null,
};
export const kindsOf = (one) => Object.keys(KINDS).filter((kind) => KINDS[kind](one));

export const parse = (text) => text.split('\n').flatMap((line, at) => {
  if (!line.trim()) return [];
  try { return [JSON.parse(line)]; } catch { throw new Error(`line ${at + 1} is no JSON`); }
});

const told = (one) => {
  const state = [...kindsOf(one), one.keep && `kept: ${one.keep}`].filter(Boolean).join(', ');
  const what = [one.item, one.name, `${one.property}:`].filter(Boolean).join(' ');
  return `${what} ${one.says ?? '(nothing)'} -> ${one.right ?? '(not known)'} [${state}] ${one.evidence}`;
};

function read(file) {
  try { return parse(readFileSync(file, 'utf8')); } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

/** One writer at a time: sessions write from many worktrees at once. */
function changing(file, change) {
  const lock = `${file}.lock`;
  mkdirSync(dirname(file), { recursive: true });
  for (let tries = 0; ; tries += 1) {
    try { mkdirSync(lock); break; } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (tries === 100) throw new Error(`${lock} has been there for 10 seconds: remove it if nobody is writing`, { cause: error });
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  try {
    const list = change(read(file));
    writeFileSync(`${file}.new`, list.map((one) => `${JSON.stringify(one)}\n`).join(''));
    renameSync(`${file}.new`, file);
  } finally { rmdirSync(lock); }
}

const mainCheckout = () => dirname(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: dirname(fileURLToPath(import.meta.url)), encoding: 'utf8' }).trim());

const saysOf = (values) => (values.silent ? null : values.says);

function add(file, values, today) {
  const given = values.file ? parse(readFileSync(values.file, 'utf8')) : [{
    item: values.item, name: values.name, property: values.property, says: saysOf(values), right: values.undecided ? null : values.right,
    evidence: values.evidence, keep: values.keep, by: values.by, note: values.note,
  }];
  changing(file, (list) => {
    const { list: next, fresh, already } = added(list, given, today);
    for (const one of already) console.log(`there already, change it with update: ${told(one)}`);
    console.log(`${fresh.length} added, ${next.length} in all`);
    return next;
  });
}

function update(file, values, today) {
  const change = {
    ...(values.right !== undefined && { right: values.right }), ...(values.evidence !== undefined && { evidence: values.evidence }),
    ...(values.keep !== undefined && { keep: values.keep }), ...(values.note !== undefined && { note: values.note }), ...(values.settled && { settled: today }),
  };
  if (Object.keys(change).length === 0) throw new Error('nothing to change: --right, --evidence, --keep, --note or --settled');
  changing(file, (list) => updated(list, { item: values.item, property: values.property, says: saysOf(values) }, change));
  console.log('changed');
}

function show(file, values) {
  const kinds = Object.keys(KINDS).filter((kind) => values[kind]);
  const list = read(file).filter((one) => (kinds.length === 0 || kinds.some((kind) => KINDS[kind](one))) && (!values.item || one.item === values.item));
  for (const one of list) console.log(told(one));
  console.log(`${list.length} shown: ${file}`);
}

function check(file) {
  const list = read(file);
  const faults = list.flatMap((one, at) => { const fault = faultOf(one); return fault ? [`line ${at + 1}: ${fault}`] : []; });
  if (new Set(list.map(keyOf)).size !== list.length) faults.push('a finding is there twice');
  if (faults.length > 0) throw new Error(faults.join('\n'));
  console.log(`${list.length} findings, none at fault`);
}

const text = { type: 'string' };
const flag = { type: 'boolean' };

export function main(argv, { dir, today = new Date().toISOString().slice(0, 10) } = {}) {
  const { positionals: [command], values } = parseArgs({
    args: argv, allowPositionals: true,
    options: {
      item: text, name: text, property: text, says: text, silent: flag, right: text, undecided: flag, evidence: text, keep: text, by: text, note: text,
      file: text, missing: flag, wrong: flag, settled: flag,
    },
  });
  const file = join(dir ?? join(mainCheckout(), 'docs/local'), 'wikidata-findings.jsonl');
  const commands = { add, update, list: show, check };
  if (!Object.hasOwn(commands, command ?? '')) throw new Error('add, update, list or check: see the head of scripts/wikidata-finding.mjs');
  commands[command](file, values, today);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
