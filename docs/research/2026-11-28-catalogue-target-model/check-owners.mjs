#!/usr/bin/env node
// check-owners.mjs: the rules about text, which need no database (#2634). What the loaded schema holds (the triggers
// against owners.json, the functions that return nothing, the entry points, the plan modes, the tables a copier writes,
// the columns' names, the reader shapes) is checked where the schema is loaded, by the catalogue cases of smoke.sql. It
// fails when:
//   - owners.json is not in its form: an allowed trigger with a key beside trigger, table, function, kind and adr (the
//     invariant a trigger holds is stated once, in the comment above its function in model.sql), a kind that is not
//     one of the eight, an adr-held derivation that names no ADR, a trigger listed twice, or not exactly one settle
//     trigger; an entry point that says nothing of what it does or names no caller; a function kept under a forced plan
//     mode twice, or with no reason; a table of table_writers with no writer, or whose comment in model.sql does not
//     name its writer (and its reader, where one is given);
//   - a comment of model.sql, a message one of its RAISE statements carries, or a text of owners.json, which is
//     committed beside it, cites what the repository does not hold (localRefs below: a local register's row, a review's
//     or a ruling's id, a case label, a decision cited by its local row, a local working document), where it may cite
//     ADRs, issues, the canon's decisions, rules and checks, and the model's sections;
//   - a line of model.sql outside a comment names GADM, other than its division_providers row and its point of view;
//   - two cases of smoke.sql and the files it includes (\ir smoke/NN-<domain>.sql or
//     smoke/NN-<domain>-<what>.sql, and what those include) carry one label (the text after
//     expect(' or expect_error(' up to its first space), so a failing label would not say which check failed; or a
//     case of a domain file is not labelled <domain>-<nnn>; a check nested in a case's own reports under its label;
//   - a comment or a case description of the smoke's files cites what the repository does not hold, as for model.sql;
//   - the smoke's files (the driver and what it includes, code and strings as well as comments) name a helper, a variable,
//     a table or a fixture by a round or an area tag: an identifier that opens with letters and a number before its
//     underscore (v8_user, vis9_place), one that ends in _r and a number, a name followed by a parenthesised tag with
//     no hyphen ((VIS9)), or a fixture named for a round (round 8). A name says what it holds.
// No dependencies beyond the shared model reader: node check-owners.mjs [model.sql] [owners.json] [smoke.sql].
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readModel } from './run/model-files.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const modelPath = process.argv[2] ?? join(here, 'model.sql');
const ownersPath = process.argv[3] ?? join(here, 'owners.json');
const smokePath = process.argv[4] ?? join(here, 'smoke.sql');
// the model is the file set model.sql's \ir lines name (readModel), so a line is reported as the file that holds it
const model = readModel(modelPath);
const sql = model.text;
const owners = JSON.parse(readFileSync(ownersPath, 'utf8'));
const errors = [];

// Every comment of src with its offset (a line comment's text after its --, a block comment's between its markers), and
// every string literal of a RAISE statement (from RAISE to the semicolon that ends it: its format and its MESSAGE,
// DETAIL and HINT), which reaches whoever reads the error. A comment inside a function's body is a comment; other text
// inside a string literal, or inside a dollar-quoted string nested in a body (dynamic SQL), is not, since the code
// reads it.
function scan(src) {
  const comments = [];
  const messages = [];
  const id = /[A-Za-z0-9_]/;
  let body = null;
  let raising = false;
  for (let i = 0; i < src.length;) {
    if (src.startsWith('--', i)) { const e = src.indexOf('\n', i); const end = e < 0 ? src.length : e; comments.push({ start: i + 2, text: src.slice(i + 2, end), line: true }); i = end; continue; }
    if (src.startsWith('/*', i)) { const e = src.indexOf('*/', i); const end = e < 0 ? src.length : e; comments.push({ start: i + 2, text: src.slice(i + 2, end) }); i = end + 2; continue; }
    if (src[i] === "'") {
      const escapes = (src[i - 1] === 'E' || src[i - 1] === 'e') && !id.test(src[i - 2] ?? ' ');
      let j = i + 1;
      while (j < src.length) { if (escapes && src[j] === '\\') { j += 2; continue; } if (src[j] === "'" && src[j + 1] === "'") { j += 2; continue; } if (src[j] === "'") break; j++; }
      if (raising) messages.push({ start: i + 1, text: src.slice(i + 1, j) });
      i = j + 1; continue;
    }
    if (!id.test(src[i - 1] ?? ' ') && /^raise(?![A-Za-z0-9_])/i.test(src.slice(i, i + 6))) { raising = true; i += 5; continue; }
    if (src[i] === ';') raising = false;
    if (src[i] === '$' && !id.test(src[i - 1] ?? ' ')) {
      const dq = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(src.slice(i, i + 64));
      if (dq) {
        if (body === null) { body = dq[0]; i += dq[0].length; continue; }
        if (dq[0] === body) { body = null; i += dq[0].length; continue; }
        const e = src.indexOf(dq[0], i + dq[0].length); i = e < 0 ? src.length : e + dq[0].length; continue;
      }
    }
    i++;
  }
  return { comments, messages };
}

// The references a committed text may not carry, since the repository holds nothing they point to: a row of a local
// register (DEC-, FUT-, NOW-, PRD-), a review's or a ruling's id (letters and a number, a hyphen, more: S9-01, R5-2c1),
// a case or requirement label (a letter or two and a number: X13, M05, UF01), a decision cited by its local row
// (choice 1), and a local working document. A text
// cites ADRs (ADR-0nnn), issues (#nnn), the canon's decisions, rules and checks (D0nn, R0nn, V0nn), Wikidata's
// properties and items (P17, Q217), GADM's codes of disputed areas (Z01), and, written out, the canon's consumer
// contract (contract C7) and ADR-0225's domains (ADR-0225's D6), whose bare names the case labels share.
const REF_KEPT = /^(?:D0\d\d|R0\d\d|V0\d\d|[PQ][1-9]\d{0,2}|Z0\d|CC0)$/;
const REF_NAMED = /(?:\bcontract|\bADR-0225's)\s+(?:[CD][1-8](?:,\s*|\s+and\s+))*$/;
function localRefs(text) {
  const out = [];
  for (const m of text.matchAll(/\b(?:DEC|FUT|NOW|PRD)-\d+[a-z]?/g)) out.push({ index: m.index, token: m[0], kind: 'register' });
  for (const m of text.matchAll(/\bchoices?\s+\d+[a-z]?\b/gi)) out.push({ index: m.index, token: m[0], kind: 'a decision cited by its local row' });
  for (const m of text.matchAll(/(?<![A-Za-z0-9_#.\/-])[A-Z][A-Za-z]{0,5}\d{1,2}(?:-[A-Za-z0-9]+)+/g)) out.push({ index: m.index, token: m[0], kind: 'review' });
  for (const m of text.matchAll(/(?<![A-Za-z0-9_#.\/:-])[A-Z]{1,2}\d{1,3}[a-z]{0,2}(?![A-Za-z0-9_-])/g)) {
    if (REF_KEPT.test(m[0])) continue;
    if (/^[CD][1-8]$/.test(m[0]) && REF_NAMED.test(text.slice(Math.max(0, m.index - 40), m.index))) continue;
    out.push({ index: m.index, token: m[0], kind: 'label' });
  }
  for (const m of text.matchAll(/\b(?:questions|concepts|changes|canon-requests|review-[\w-]+)\.md\b|\bdec-map\.tsv\b|\bconcepts\s+§|\bquestions\.md\b/g)) out.push({ index: m.index, token: m[0], kind: 'local document' });
  return out.sort((a, b) => a.index - b.index);
}

// owners.json's form.
const sections = new Set(['about', 'allowed_triggers', 'entry_points', 'plan_cache_kept', 'table_writers', 'column_writers']);
for (const k of Object.keys(owners)) if (!sections.has(k)) errors.push(ownersPath + ': ' + k + ' is no section of owners.json (' + [...sections].join(', ') + ')');
const kinds = new Set(['invariant', 'local derivation', 'cascade', 'mark', 'settle', 'adr-held derivation', 'statistics', 'traveller derivation']);
const triggerKeys = new Set(['trigger', 'table', 'function', 'kind', 'adr']);
const listed = new Set();
for (const [i, a] of (owners.allowed_triggers ?? []).entries()) {
  const where = 'allowed_triggers[' + i + '] (' + a.trigger + ' ON ' + a.table + ')';
  for (const k of Object.keys(a)) if (!triggerKeys.has(k)) errors.push(where + ': carries ' + k + ', which is not owners.json\'s: a trigger\'s invariant is stated once, in the comment above its function in model.sql');
  for (const k of ['trigger', 'table', 'function']) if (!(typeof a[k] === 'string' && /^[a-z_][a-z0-9_]*$/.test(a[k]))) errors.push(where + ': names no ' + k);
  if (listed.has(a.trigger + ' ON ' + a.table)) errors.push(where + ': listed twice');
  listed.add(a.trigger + ' ON ' + a.table);
  if (!kinds.has(a.kind)) errors.push(where + ': kind is not one of ' + [...kinds].join(', '));
  if (a.adr !== undefined && !(typeof a.adr === 'string' && /ADR-\d{4}/.test(a.adr))) errors.push(where + ': adr names no ADR');
  if (a.kind === 'adr-held derivation' && a.adr === undefined) errors.push(where + ': an adr-held derivation names its ADR');
}
const settles = (owners.allowed_triggers ?? []).filter((a) => a.kind === 'settle').length;
if (settles !== 1) errors.push('allowed_triggers: exactly one trigger of kind settle is allowed, found ' + settles);
for (const [i, o] of (owners.entry_points ?? []).entries()) {
  const where = 'entry_points[' + i + '] (' + o.function + ')';
  if (!Array.isArray(o.called_by) || o.called_by.length === 0) errors.push(where + ': names no caller');
  if (!(typeof o.does === 'string' && o.does.trim().length > 20)) errors.push(where + ': says nothing of what it does');
}
const kept = new Set();
for (const [i, k] of (owners.plan_cache_kept ?? []).entries()) {
  const where = 'plan_cache_kept[' + i + '] (' + k.function + ')';
  if (kept.has(k.function)) errors.push(where + ': listed twice');
  kept.add(k.function);
  if (!(typeof k.why === 'string' && k.why.trim().length > 30)) errors.push(where + ': says not why the re-plan costs nothing');
}
// a table a copier, a build or a run's step writes names its writer in the comment block above it too
for (const [i, t] of (owners.table_writers ?? []).entries()) {
  const where = 'table_writers[' + i + '] (' + t.table + ')';
  const at = new RegExp('^CREATE TABLE IF NOT EXISTS ' + t.table + ' \\(', 'm').exec(sql);
  if (!at) { errors.push(where + ': model.sql creates no such table'); continue; }
  const before = sql.slice(0, at.index).split('\n');
  before.pop();
  const comment = [];
  while (before.length && before[before.length - 1].startsWith('--')) comment.unshift(before.pop());
  // two tables declared under one comment (run_pools and run_bars) share it
  if (!comment.length) {
    const prev = /\n\);\n$/.test(sql.slice(0, at.index)) ? sql.slice(0, at.index).lastIndexOf('\nCREATE TABLE IF NOT EXISTS ') : -1;
    if (prev >= 0) { const lines = sql.slice(0, prev + 1).split('\n'); lines.pop(); while (lines.length && lines[lines.length - 1].startsWith('--')) comment.unshift(lines.pop()); }
  }
  const text = comment.join(' ').replace(/--\s*/g, '');
  if (!(typeof t.writer === 'string' && t.writer.length > 0)) errors.push(where + ': names no writer');
  else if (!text.includes(t.writer)) errors.push(where + ': the table comment does not name its writer ' + t.writer);
  if (t.reader && !text.includes(t.reader)) errors.push(where + ': the table comment does not name its reader ' + t.reader);
}

// What each function of model.sql writes, read from its body with its comments taken out: the columns an UPDATE sets,
// an INSERT names or a trigger function assigns on NEW (on the tables its triggers fire on), and the tables it deletes
// from. A column of column_writers has one writer in the model: any other function that writes it fails, and so does
// a trigger of kind invariant whose function writes any row (an invariant refuses; a trigger that writes is a cascade,
// a mark or a derivation, and says so).
const code = sql.split('\n').map((l) => { let q = false; for (let i = 0; i < l.length; i++) { if (l[i] === "'") q = !q; if (!q && l[i] === '-' && l[i + 1] === '-') return l.slice(0, i); } return l; }).join('\n');
const bodies = new Map();
for (const m of code.matchAll(/CREATE OR REPLACE FUNCTION\s+([a-z_0-9]+)\s*\(/g)) {
  const open = /\$([A-Za-z_]*)\$/.exec(code.slice(m.index));
  if (!open) continue;
  const from = m.index + open.index + open[0].length;
  const to = code.indexOf(open[0], from);
  bodies.set(m[1], (bodies.get(m[1]) ?? '') + code.slice(from, to));
}
const topLevel = (s) => { const out = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && d === 0) { out.push(cur); cur = ''; continue; } cur += ch; } if (cur.trim()) out.push(cur); return out; };
const triggerTables = new Map();
for (const a of owners.allowed_triggers ?? []) triggerTables.set(a.function, [...(triggerTables.get(a.function) ?? []), a.table]);
function writesOf(fn, body) {
  const w = [];
  for (const u of body.matchAll(/UPDATE\s+(?:ONLY\s+)?([a-z_]+)(?:\s+(?:AS\s+)?(?!SET\b)[a-z_]+)?\s+SET\s+([\s\S]*?)(?=\bFROM\b|\bWHERE\b|\bRETURNING\b|;|\$q\$|$)/gi)) {
    for (const a of topLevel(u[2])) {
      if (!a.includes('=')) continue;
      const cols = /^\s*\(/.test(a) ? a.slice(a.indexOf('(') + 1, a.indexOf(')')).split(',') : [a.split('=')[0]];
      for (const c of cols) w.push([u[1].toLowerCase(), c.trim().toLowerCase()]);
    }
  }
  for (const i of body.matchAll(/INSERT\s+INTO\s+([a-z_]+)\s*\(([^)]*)\)/gi)) for (const c of i[2].split(',')) w.push([i[1].toLowerCase(), c.trim().toLowerCase()]);
  for (const d of body.matchAll(/DELETE\s+FROM\s+([a-z_]+)/gi)) w.push([d[1].toLowerCase(), '*']);
  for (const n of body.matchAll(/\bNEW\.([a-z_]+)\s*:=/gi)) for (const t of triggerTables.get(fn) ?? []) w.push([t, n[1].toLowerCase()]);
  return w;
}
const colKeys = new Set(['table', 'columns', 'writer', 'why']);
for (const [i, c] of (owners.column_writers ?? []).entries()) {
  const where = 'column_writers[' + i + '] (' + c.table + ')';
  for (const k of Object.keys(c)) if (!colKeys.has(k)) errors.push(where + ': carries ' + k + ', which is not a column writer\'s');
  if (!bodies.has(c.writer)) { errors.push(where + ': model.sql creates no function ' + c.writer); continue; }
  if (!(typeof c.why === 'string' && c.why.trim().length > 30)) errors.push(where + ': says not why it is the one writer');
  for (const [fn, body] of bodies) {
    if (fn === c.writer) continue;
    for (const [t, col] of writesOf(fn, body)) if (t === c.table && c.columns.includes(col)) errors.push(where + ': ' + fn + ' writes ' + t + '.' + col + ', whose one writer is ' + c.writer);
  }
  const own = writesOf(c.writer, bodies.get(c.writer));
  for (const col of c.columns) if (!own.some(([t, x]) => t === c.table && x === col)) errors.push(where + ': ' + c.writer + ' does not write ' + c.table + '.' + col);
}
for (const a of owners.allowed_triggers ?? []) {
  if (a.kind !== 'invariant' || !bodies.has(a.function)) continue;
  const w = writesOf(a.function, bodies.get(a.function)).filter(([t]) => !(t === a.table));
  const own = writesOf(a.function, bodies.get(a.function)).filter(([t, col]) => t === a.table && !/^NEW$/.test(col));
  const rows = [...w, ...own.filter(([, col]) => col === '*' || !new RegExp('\\bNEW\\.' + col + '\\s*:=', 'i').test(bodies.get(a.function)))];
  if (rows.length) errors.push('allowed_triggers (' + a.trigger + ' ON ' + a.table + '): kind invariant, but ' + a.function + ' writes ' + [...new Set(rows.map(([t, col]) => t + '.' + col))].join(', ') + ': an invariant refuses and writes no row; name the kind of what it writes');
}

// What a comment or an owners.json text cites: only what the repository holds, since model.sql and owners.json are
// committed and the registers, the reviews and the cases' labels are not. A rule states its invariant and why, and
// names the ADR or the issue that decided it.
const lineStarts = [0];
for (let i = 0; i < sql.length; i++) if (sql[i] === '\n') lineStarts.push(i + 1);
const lineOf = (offset) => { let lo = 0, hi = lineStarts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= offset) lo = mid; else hi = mid - 1; } return lo + 1; };
const { comments: modelComments, messages: raised } = scan(sql);
for (const c of modelComments) {
  if (c.line && !/^($|[ -])/.test(c.text)) errors.push(model.locate(lineOf(c.start)) + ': a line comment has no space after its --');
  for (const r of localRefs(c.text)) errors.push(model.locate(lineOf(c.start)) + ': a comment cites ' + r.token + ' (' + r.kind + '), which the repository does not hold: cite the ADR or the issue, or state the rule alone');
}
for (const m of raised) {
  for (const r of localRefs(m.text)) errors.push(model.locate(lineOf(m.start)) + ': a raised message cites ' + r.token + ' (' + r.kind + '), which the repository does not hold: state the rule in words, citing the ADR, the issue or the canon decision that decides it');
}
let ownerTexts = 0;
const citesOwners = (v, path) => {
  if (typeof v === 'string') { ownerTexts++; for (const r of localRefs(v)) errors.push(ownersPath + ' ' + path + ': cites ' + r.token + ' (' + r.kind + '), which the repository does not hold'); }
  else if (Array.isArray(v)) v.forEach((x, i) => citesOwners(x, path + '[' + i + ']'));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) citesOwners(x, path + (path ? '.' : '') + k);
};
citesOwners(owners, '');

// No object of the model is tied to one provider (the maintainer, 2026-11-19: GADM is the first provider, never the
// only one). Outside comments, a provider is named only by its own reference rows: its division_providers row and its
// point of view, both a VALUES row whose second value is the name. A table, a column, a function, an argument or a
// function body naming GADM fails.
sql.split('\n').map((l) => l.replace(/--.*$/, '')).forEach((l, i) => {
  if (!/gadm/i.test(l)) return;
  if (/^\s*\(\s*\d+\s*,\s*'(GADM|gadm)'\s*,/.test(l)) return;
  errors.push(model.locate(i + 1) + ': names GADM outside its provider row and its point of view: ' + l.trim().slice(0, 120));
});

// One label per case of the smoke: its driver and the domain files it includes (smoke/NN-<domain>.sql or
// smoke/NN-<domain>-<what>.sql), whose cases are labelled <domain>-<nnn>. A smoke file's comments and its cases' descriptions cite what model.sql's comments may cite.
const smoke = readFileSync(smokePath, 'utf8');
// (an included file's own \ir, gen-rowtypes.sql from the catalogue cases, is read too, relative to the file naming it)
const smokeParts = [];
const include = (path, text) => {
  smokeParts.push({ path, text });
  for (const m of text.matchAll(/^\\ir\s+(\S+)\s*$/gm)) { const p = join(dirname(path), m[1]); include(p, readFileSync(p, 'utf8')); }
};
include(smokePath, smoke);
const labelled = new Map();
let smokeComments = 0;
for (const { path, text } of smokeParts) {
  const uncommented = text.split('\n').map((l) => (/^\s*--/.test(l) ? '' : l)).join('\n');
  const lineAt = (offset) => text.slice(0, offset).split('\n').length;
  const domain = (/(?:^|\/)\d\d-([a-z]+)(?:-[a-z]+)*\.sql$/.exec(path) || [])[1];
  for (const m of uncommented.matchAll(/(\(SELECT\s+)?expect(?:_error)?\(\s*E?'([^' ]+)[ ']/g)) {
    // a check nested in another ((SELECT expect_error(…)) LIKE 'PASS%') reports through the outer one, under its label
    if (m[1]) continue;
    const at = path + ':' + lineAt(m.index);
    if (labelled.has(m[2])) errors.push(at + ': case label ' + m[2] + ' is used already at ' + labelled.get(m[2]));
    else labelled.set(m[2], at);
    if (domain && !(m[2].startsWith(domain + '-') && /^\d{3}$/.test(m[2].slice(domain.length + 1)))) errors.push(at + ': case label ' + m[2] + ' is not ' + domain + '-<nnn>, the label of its file\'s domain');
  }
  for (const c of scan(text).comments) {
    smokeComments++;
    if (c.line && !/^($|[ -])/.test(c.text)) errors.push(path + ':' + lineAt(c.start) + ': a line comment has no space after its --');
    for (const r of localRefs(c.text)) errors.push(path + ':' + lineAt(c.start) + ': a comment cites ' + r.token + ' (' + r.kind + '), which the repository does not hold: cite the ADR or the issue, or state the rule alone');
  }
  for (const m of uncommented.matchAll(/expect(?:_error)?\(\s*E?'[^' ]+ ((?:[^']|'')*)'/g)) for (const r of localRefs(m[1])) errors.push(path + ':' + lineAt(m.index) + ': a case description cites ' + r.token + ' (' + r.kind + '), which the repository does not hold');
}

// A name in the smoke says what it holds, never which round or area wrote it: the tags below are refused wherever they
// stand in a smoke file, in code, in a string or in a comment.
const TAGS = [
  { re: /(?<![A-Za-z0-9_])[a-z]{1,6}\d{1,3}_[a-z0-9]/g, what: 'an identifier that opens with a round or area tag (letters, a number, an underscore)' },
  { re: /[A-Za-z0-9]_r\d+(?![A-Za-z0-9_])/g, what: 'an identifier that ends in a round tag (_r and a number)' },
  { re: /\([A-Z]{2,6}\d{1,3}\)/g, what: 'a parenthesised round or area tag' },
  { re: /\b[Rr]ound\s+\d/g, what: 'a fixture named for a round' },
];
for (const { path, text } of smokeParts) {
  const lineAt = (offset) => text.slice(0, offset).split('\n').length;
  for (const { re, what } of TAGS) for (const m of text.matchAll(re)) errors.push(path + ':' + lineAt(m.index) + ': ' + what + ' (' + m[0] + '): name it by what it holds');
}

// The TypeScript and JavaScript committed beside the model (the field registry, the maps' vocabularies and their
// generator) are held to the same rule in their comments: a string or a template is skipped, a // or /* */ comment read.
let codeComments = 0;
for (const f of ['fields.ts', 'maps.ts', 'runStatuses.ts', 'curationLog.ts', 'db-fields.mjs']) {
  const p = join(dirname(modelPath), f);
  let src;
  try { src = readFileSync(p, 'utf8'); } catch { continue; }
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      for (i++; i < src.length && src[i] !== ch; i++) if (src[i] === '\\') i++;
    } else if (ch === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) {
      const end = src[i + 1] === '/' ? src.indexOf('\n', i) : src.indexOf('*/', i + 2) + 2;
      const stop = end <= 0 || end < i ? src.length : end;
      const text = src.slice(i, stop);
      codeComments++;
      const line = src.slice(0, i).split('\n').length;
      for (const r of localRefs(text)) errors.push(p + ':' + line + ': a comment cites ' + r.token + ' (' + r.kind + '), which the repository does not hold: cite the ADR or the issue, or state the rule alone');
      i = stop - 1;
    }
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  console.error('\ncheck-owners: ' + errors.length + ' problem(s)');
  process.exit(1);
}
console.log('check-owners: owners.json in its form (' + (owners.allowed_triggers ?? []).length + ' allowed triggers, '
  + (owners.entry_points ?? []).length + ' entry points, ' + kept.size + ' functions kept under a forced plan mode, '
  + (owners.table_writers ?? []).length + ' named writers, each named in its table\'s comment); ' + modelComments.length
  + ' comments and ' + raised.length + ' raised messages of model.sql and ' + ownerTexts
  + ' owners.json texts citing nothing the repository lacks; no GADM by name; '
  + labelled.size + ' case labels in ' + smokeParts.length + ' smoke files, each once, and '
  + smokeComments + ' smoke comments, none of the smoke files naming anything by a round or area tag, and ' + codeComments + ' comments of fields.ts, maps.ts, runStatuses.ts, curationLog.ts and db-fields.mjs citing nothing the repository lacks');
