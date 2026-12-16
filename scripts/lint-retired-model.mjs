#!/usr/bin/env node
/**
 * Refuses a name the catalogue has retired, wherever living text holds it:
 * the schema, the source and its specs, the lint rules, the scripts, the
 * living docs and the skills (#2131, ADR-0226).
 *
 * A change that retires a table, a column, a function or a term deletes every
 * use of it, and review alone misses a leftover or a later change that brings
 * the name back. So the ledger, scripts/retired-model.json, lists every
 * table, column, trigger, function, constant, type, API field and term the
 * catalogue has retired, each with the issue that retired it, and any mention
 * of one outside its allow lines fails the gate.
 *
 * What is not read: the point-in-time records (an ADR, a research report, a
 * migration, an audit), which name what they decided or what a database went
 * through, and the gate's own files. A schema file needs no step that drops a
 * retired name, since every migration that dropped one is folded into the
 * baseline (db/migrations/README.md § The baseline), so it is read like the
 * rest.
 *
 * Exit 1 with every hit as path, line and entry; exit 0 with the counts.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The ledger, relative to the repository root. */
export const LEDGER_PATH = 'scripts/retired-model.json';

/** Where living text lives: a path prefix, or an exact path. */
export const READ = [
  'db/init/', 'backend/', 'frontend/', 'packages/', 'scripts/',
  'docs/tech/', 'docs/vision/', 'docs/security/SECURITY.md', 'docs/README.md',
  'CLAUDE.md', '.claude/skills/',
];

/** Inside what is read, what is not, each with its reason. */
export const NOT_READ = [
  [LEDGER_PATH, 'the ledger names every retired entry by definition'],
  ['scripts/lint-retired-model.mjs', 'this gate: its examples are the names it refuses'],
  ['scripts/lint-retired-model.test.mjs', 'its spec: the fixtures are the names it refuses'],
];

/** The fields an entry may hold. */
export const ENTRY_FIELDS = ['id', 'what', 'names', 'pattern', 'issue'];

const escape = (text) => text.replace(/[.*+?^$\{\}()|[\]\\]/g, '\\$&');

/** One regular expression for an entry: each name as a whole identifier, then its pattern. */
export function entryPattern(entry) {
  const parts = (entry.names ?? []).map((name) => '(?<![\\w$])' + escape(name) + '(?![\\w$])');
  if (entry.pattern) parts.push('(?:' + entry.pattern + ')');
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- the names and patterns come from the tracked ledger a reviewer reads, never from a request, and run only over the repository's own files
  return new RegExp(parts.join('|'));
}

/** What is wrong with one entry, as sentences. */
function entryFaults(entry) {
  const at = 'entry ' + (entry.id ?? '(no id)');
  const faults = [];
  if (!entry.id) faults.push(at + ': no id');
  if (!entry.what) faults.push(at + ': no what');
  if (!Number.isInteger(entry.issue)) faults.push(at + ': issue is not a number');
  if (!(entry.names?.length) && !entry.pattern) faults.push(at + ': neither names nor a pattern');
  for (const field of Object.keys(entry).filter((key) => !ENTRY_FIELDS.includes(key))) {
    faults.push(at + ': ' + field + ' is not a field of an entry (' + ENTRY_FIELDS.join(', ') + ')');
  }
  try {
    entryPattern(entry);
  } catch (error) {
    faults.push(at + ': ' + error.message);
  }
  return faults;
}

/** What is wrong with one allow line, as sentences. */
function allowFaults(allow, ids) {
  const at = 'allow ' + allow.path + ' (' + allow.entry + ')';
  const faults = [];
  if (!ids.has(allow.entry)) faults.push(at + ': names no entry');
  if (!allow.path) faults.push(at + ': names no path');
  if (!allow.why) faults.push(at + ': gives no reason');
  return faults;
}

/** What is wrong with a ledger, as sentences; empty when it is well formed. */
export function ledgerFaults(ledger) {
  const entries = ledger.entries ?? [];
  const ids = new Set(entries.map((entry) => entry.id));
  const twice = entries.filter((entry, index) => entries.findIndex((other) => other.id === entry.id) !== index);
  return [
    ...twice.map((entry) => 'entry ' + entry.id + ': id used twice'),
    ...entries.flatMap(entryFaults),
    ...(ledger.allow ?? []).flatMap((allow) => allowFaults(allow, ids)),
  ];
}

const isRead = (path) => READ.some((prefix) => path === prefix || (prefix.endsWith('/') && path.startsWith(prefix)))
  && !NOT_READ.some(([skip]) => path === skip);

/**
 * An entry's pattern over a whole file, as the quick test before the line
 * scan: multiline, so a pattern anchored to a line's start or end finds the
 * line inside the file as it does on its own.
 */
const wholeFile = new WeakMap();
const overWholeFile = (pattern) => {
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- the same ledger pattern entryPattern compiled, with the multiline flag added
  if (!wholeFile.has(pattern)) wholeFile.set(pattern, new RegExp(pattern.source, pattern.flags.replace('m', '') + 'm'));
  return wholeFile.get(pattern);
};

/** Every mention of an entry in one file's text: { entry, line, text }. */
export function mentionsIn(text, entries) {
  const found = [];
  let lines;
  for (const { entry, pattern } of entries) {
    if (!overWholeFile(pattern).test(text)) continue;
    lines ??= text.split('\n');
    lines.forEach((line, index) => {
      if (pattern.test(line)) found.push({ entry, line: index + 1, text: line });
    });
  }
  return found;
}

/**
 * Sorts the mentions: one an allow line covers is allowed, every other one is
 * a failure. An allow line that covers nothing is stale, and stale is a
 * failure too.
 */
export function judge(mentions, ledger) {
  const allows = (ledger.allow ?? []).map((allow) => ({ ...allow, used: 0 }));
  const failures = [];
  const allowed = [];
  for (const mention of mentions) {
    const allow = allows.find((a) => a.entry === mention.entry.id && a.path === mention.path && (a.text === undefined || mention.text.includes(a.text)));
    if (allow) {
      allow.used += 1;
      allowed.push(mention);
    } else {
      failures.push(mention);
    }
  }
  const stale = allows.filter((a) => a.used === 0);
  return { failures, allowed, stale };
}

/** The symbolic links and submodules aside, every tracked file this gate reads. */
export function readFiles(root) {
  const listed = execFileSync('git', ['ls-files', '-s', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 27 });
  return listed.split('\0').filter(Boolean)
    .map((line) => ({ mode: line.slice(0, 6), path: line.slice(line.indexOf('\t') + 1) }))
    .filter(({ mode, path }) => mode.startsWith('100') && isRead(path))
    .map(({ path }) => path);
}

/**
 * A tracked file's text, or null for one deleted from the working tree and not
 * yet staged: the tree is checkable before a change stages its deletions.
 */
function readTracked(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

/** Runs the gate over the tree at root. */
export function lintRetiredModel(root) {
  const ledger = JSON.parse(readFileSync(root + '/' + LEDGER_PATH, 'utf8'));
  const faults = ledgerFaults(ledger);
  if (faults.length > 0) return { ledger, faults };
  const entries = ledger.entries.map((entry) => ({ entry, pattern: entryPattern(entry) }));
  const mentions = [];
  const files = readFiles(root);
  for (const path of files) {
    const text = readTracked(root + '/' + path);
    if (text === null || text.includes('\0')) continue;
    for (const mention of mentionsIn(text, entries)) mentions.push({ path, ...mention });
  }
  return { ledger, faults, files: files.length, ...judge(mentions, ledger) };
}

const invokedDirectly = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (invokedDirectly) {
  const root = dirname(dirname(fileURLToPath(import.meta.url)));
  const result = lintRetiredModel(root);
  if (result.faults.length > 0) {
    for (const fault of result.faults) console.error('lint:retired: ' + LEDGER_PATH + ': ' + fault);
    process.exit(1);
  }
  const { ledger, failures, allowed, stale } = result;
  console.log('lint:retired: ' + result.files + ' files read, ' + ledger.entries.length + ' retired entries');
  if (allowed.length > 0) console.log('Allowed mentions of an entry, each with its reason in the ledger: ' + allowed.length);
  for (const { entry, path, line, text } of failures) {
    console.error(path + ':' + line + ': [' + entry.id + ', retired by #' + entry.issue + '] ' + text.trim().slice(0, 160));
  }
  for (const allow of stale) {
    console.error(LEDGER_PATH + ': allow line for ' + allow.entry + ' in ' + allow.path + ' matches no mention' + (allow.text === undefined ? '' : ': "' + allow.text + '"'));
  }
  if (failures.length > 0 || stale.length > 0) {
    console.error('\nlint:retired: ' + failures.length + ' mention(s) of a retired entry, ' + stale.length + ' stale allow line(s). '
      + 'Delete the mention, or, for a deliberate one, add an allow line with its reason to ' + LEDGER_PATH
      + ' (docs/tech/gates.md § The retired model).');
    process.exit(1);
  }
}
