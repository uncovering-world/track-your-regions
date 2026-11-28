#!/usr/bin/env node
// sql-gate.mjs: the static SQL complexity gate (R14-23). Usage:
//   node sql-gate.mjs [--json] [--report] [--case-arms-once] <file.sql>... [--suite <file.sql>...]
// A driver file's \ir (relative to the including file) and \i / \include (relative to the working directory) lines are
// followed; every other psql meta-command line is blanked before parsing. Exit 1 on any violation or parse error.
// The files after --suite are a psql script, the model's test suite: its driver and what it includes are measured with
// the schema's rules (file length, and every CREATE FUNCTION and DO block as a function), but only those statements are
// parsed: the rest of a script is psql's (variables, \gset, \if) and not SQL a parser reads. The two are counted apart.
//
// RULES (one line per violation: file:line, function, rule, value, limit):
//   cognitive  > 15   cognitive complexity of a function (below)
//   lines      > 60   non-blank, non-comment lines of the function body (the text between the quotes)
//   nesting    > 4    deepest chain of nesting structures (below), a function with one IF has 1
//   file-lines > 800  non-blank, non-comment lines of a file (ESLint max-lines with skipBlankLines and skipComments,
//                     as backend/ and frontend/ set it); --report prints the raw count beside it
//   parse             libpg_query refused the file, a function body or an expression in it
// There is no allowlist and no way to move a limit.
//
// PLANNER HINTS (R16-15; with --hints=<allowlist.tsv>, schema files only). An OFFSET 0, a plan_cache_mode setting (SET on
// a function or in a body, set_config('plan_cache_mode', ...)), an ON COMMIT work table and an ANALYZE a function runs pass only when the allowlist
// lists the object that holds them (function, view, table, trigger as this gate names it) with the hint and its count:
//   hint-unlisted   an object holds a hint no row lists            hint-count   it holds more than its row's count
//   hint-stale      a row lists more than the object holds, or an object that no longer holds it
//   hint-allowlist  a malformed row: no reason, a measurement that is no file or does not name the object, a duplicate,
//                   an unknown hint
// Columns: object, hint (offset0 | plan_cache_mode | on_commit | analyze), count, reason, measurement (a file under the model's
// folder). The reason "to measure (R16-14)" and the measurement "-" are accepted only while HINTS_PENDING=1. A hint is
// read in code: a comment and a string constant are not (the strings read are a dollar-quoted
// or single-quoted template after EXECUTE or format(, and the first argument of set_config). --hint-report prints what the schema holds, per kind and per object, MATERIALIZED CTEs
// included (counted, never gated).
//
// COGNITIVE COMPLEXITY. SonarSource, "Cognitive Complexity: a new way of measuring understandability" (G. Ann Campbell,
// white paper v1.7, 2021), applied to PL/pgSQL (libpg_query's parsePlPgSQL tree) and to the SQL inside it and inside
// LANGUAGE sql bodies (parse tree). Three kinds of increment, as in the paper:
//   structural   +1 plus the nesting level, for a structure that breaks linear flow and then nests what it holds
//   flat         +1 for a further branch of a structure already counted, or a sequence of like boolean operators
//   nesting      a structure raises the level of what it holds by one; nothing else does
// Rule by rule (N = the nesting level at the structure; the function body is level 0):
//   IF                      structural. Its THEN part is at N+1.
//   ELSIF                   flat, per arm, its body at N+1.   ELSE  flat, its body at N+1 (the paper counts else).
//   CASE statement          structural for the first WHEN arm, flat for every further arm; each arm's body at N+1;
//                           the ELSE arm adds nothing (the paper's switch counts no default).
//   LOOP, WHILE, FOR (integer, query, cursor, dynamic query), FOREACH
//                           structural. The body is at N+1. An unlabelled EXIT or CONTINUE adds nothing (the paper's
//                           unlabelled break and continue); EXIT or CONTINUE with a label is flat +1 (the paper's
//                           break to a label and goto).
//   EXCEPTION block         the handlers are the paper's catch: structural for the first handler, flat for each further
//                           handler, each handler's body at N+1. The protected body stays at N. A nested BEGIN block
//                           without an EXCEPTION part adds nothing.
//   SQL CASE expression     as the CASE statement: structural for the first WHEN arm, flat for each further arm, what
//                           the arms hold at N+1. With --case-arms-once the whole expression is one structural +1 and
//                           the arms add nothing; the same for the WHEN clauses of a MERGE.
//   AND / OR sequences      flat +1 per sequence of like operators (a AND b AND c is one; a AND b OR c is two; a
//                           nested group of the same operator joins its parent's sequence). NOT adds nothing and ends
//                           the sequence. Boolean operators take no nesting increment, in SQL or in a PL/pgSQL
//                           expression.
//   nested subquery         a subquery in an expression (scalar, EXISTS, IN, ANY, ALL), a derived table in FROM and a
//                           LATERAL item (LATERAL written out) are the paper's nested method: they raise the level of
//                           what they hold by one and add nothing themselves. A CTE, a set operation (UNION and the
//                           like) and a join add nothing and raise nothing.
//   a statement in a PL/pgSQL body is at the level of the structure that holds it; an expression (IF condition, loop
//   bounds, assignment, RETURN) is at that same level. A dynamic statement (EXECUTE) is an expression: the SQL in the
//   string it builds is not read. Recursion adds nothing (the paper's +1 for direct recursion is not implemented).
// NESTING DEPTH. The number of nesting structures on the deepest path: IF, CASE statement, any loop, an EXCEPTION
//   handler, an SQL CASE expression, a subquery, a derived table, a LATERAL item. One IF inside a loop is 2; a function
//   with none is 0. It does not depend on --case-arms-once.
//
// Reading limits (stated, not hidden): EXECUTE strings, implicit lateral (a function in FROM without the word LATERAL)
// and recursion are not read; DO blocks are measured as functions named "(DO)".
import { readFileSync, existsSync } from 'node:fs';
import { basename, dirname, resolve, relative } from 'node:path';
import * as pg from 'libpg-query';

const HINT_KINDS = ['offset0', 'plan_cache_mode', 'on_commit', 'analyze'];
const HINT_PENDING_REASON = 'to measure (R16-14)';
const LIMITS = { cognitive: 15, lines: 60, nesting: 4, fileLines: 800 };

// ---------- lexical scan: code lines, comments, meta-commands ----------
// Returns the per-line "has code" flags, the text with each psql meta-command line blanked, and the meta-commands.
export function scan(text) {
  const n = text.length;
  const hasCode = [false];
  const metas = [];
  const out = text.split('');
  let line = 0, i = 0, state = 'N', depth = 0, tag = '', esc = false, lineStart = true;
  const mark = () => { hasCode[line] = true; };
  const nl = () => { line++; hasCode[line] = false; lineStart = true; };
  while (i < n) {
    const c = text[i];
    if (state === 'N') {
      if (c === '\n') { nl(); i++; continue; }
      if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
      if (lineStart && c === '\\') {
        let j = i;
        while (j < n && text[j] !== '\n') j++;
        metas.push({ line: line + 1, text: text.slice(i, j) });
        for (let k = i; k < j; k++) out[k] = ' ';
        i = j; continue;
      }
      lineStart = false;
      if (c === '-' && text[i + 1] === '-') { state = 'L'; i += 2; continue; }
      if (c === '/' && text[i + 1] === '*') { state = 'B'; depth = 1; i += 2; continue; }
      mark();
      if (c === "'") {
        const p = text[i - 1];
        esc = (p === 'E' || p === 'e') && !/[\w$]/.test(text[i - 2] ?? ' ');
        state = 'S'; i++; continue;
      }
      if (c === '"') { state = 'D'; i++; continue; }
      if (c === '$' && !/[\w$]/.test(text[i - 1] ?? ' ')) {
        const m = /^\$(?:(?:[A-Za-z_]|[^\x00-\x7F])(?:\w|[^\x00-\x7F])*)?\$/.exec(text.slice(i, i + 80));
        if (m) { tag = m[0]; state = '$'; i += tag.length; continue; }
      }
      i++; continue;
    }
    if (state === 'L') { if (c === '\n') { state = 'N'; nl(); } i++; continue; }
    if (state === 'B') {
      if (c === '\n') nl();
      if (c === '/' && text[i + 1] === '*') { depth++; i += 2; continue; }
      if (c === '*' && text[i + 1] === '/') { depth--; i += 2; if (depth === 0) state = 'N'; continue; }
      i++; continue;
    }
    if (c === '\n') { nl(); lineStart = false; i++; continue; }
    if (c !== ' ' && c !== '\t' && c !== '\r') mark();
    if (state === 'S') {
      if (esc && c === '\\') { i += 2; continue; }
      if (c === "'") { if (text[i + 1] === "'") { i += 2; continue; } state = 'N'; }
    } else if (state === 'D') {
      if (c === '"') { if (text[i + 1] === '"') { i += 2; continue; } state = 'N'; }
    } else if (state === '$') {
      if (text.startsWith(tag, i)) { i += tag.length; state = 'N'; continue; }
    }
    i++;
  }
  return { hasCode, cleaned: out.join(''), metas };
}

const countCode = (text) => scan(text).hasCode.filter(Boolean).length;

// ---------- a psql script: the statements that are routines ----------
// The [start, end) offsets of every CREATE [OR REPLACE] FUNCTION / PROCEDURE and DO statement of a script whose meta-command
// lines are blanked (scan()'s cleaned text): a statement starts after a ';', after a psql command (a backslash outside
// quotes ends the statement a \gset follows) and at the start of the text, and ends at its ';' outside quotes, dollar quotes
// and comments.
const ROUTINE = /^(?:CREATE\s+(?:OR\s+REPLACE\s+)?(?:FUNCTION|PROCEDURE)\b|DO\s*(?:\$|'|LANGUAGE\b))/i;
export function routineRanges(text) {
  const out = []; const n = text.length;
  let i = 0, state = 'N', tag = '', depth = 0, esc = false, atStart = true, from = -1;
  while (i < n) {
    const c = text[i];
    if (state === 'N') {
      if (c === '-' && text[i + 1] === '-') { state = 'L'; i += 2; continue; }
      if (c === '/' && text[i + 1] === '*') { state = 'B'; depth = 1; i += 2; continue; }
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n') { i++; continue; }
      if (c === '\\') { while (i < n && text[i] !== '\n') i++; atStart = true; continue; }
      if (atStart && from < 0 && ROUTINE.test(text.slice(i, i + 80))) from = i;
      atStart = false;
      if (c === ';') { if (from >= 0) { out.push([from, i + 1]); from = -1; } atStart = true; i++; continue; }
      if (c === "'") { const p = text[i - 1]; esc = (p === 'E' || p === 'e') && !/[\w$]/.test(text[i - 2] ?? ' '); state = 'S'; i++; continue; }
      if (c === '"') { state = 'D'; i++; continue; }
      if (c === '$' && !/[\w$]/.test(text[i - 1] ?? ' ')) {
        const m = /^\$(?:(?:[A-Za-z_]|[^\x00-\x7F])(?:\w|[^\x00-\x7F])*)?\$/.exec(text.slice(i, i + 80));
        if (m) { tag = m[0]; state = '$'; i += tag.length; continue; }
      }
      i++; continue;
    }
    if (state === 'L') { if (c === '\n') state = 'N'; i++; continue; }
    if (state === 'B') {
      if (c === '/' && text[i + 1] === '*') { depth++; i += 2; continue; }
      if (c === '*' && text[i + 1] === '/') { depth--; i += 2; if (depth === 0) state = 'N'; continue; }
      i++; continue;
    }
    if (state === 'S') { if (esc && c === '\\') { i += 2; continue; } if (c === "'") { if (text[i + 1] === "'") { i += 2; continue; } state = 'N'; } }
    else if (state === 'D') { if (c === '"') { if (text[i + 1] === '"') { i += 2; continue; } state = 'N'; } }
    else if (state === '$') { if (text.startsWith(tag, i)) { i += tag.length; state = 'N'; continue; } }
    i++;
  }
  if (from >= 0) out.push([from, n]);
  return out;
}
// the script with everything but its routine statements blanked (newlines kept, so a position still names its line)
const keepRoutines = (text) => {
  const out = text.replace(/[^\n]/g, ' ').split('');
  for (const [a, b] of routineRanges(text)) for (let k = a; k < b; k++) out[k] = text[k];
  return out.join('');
};

// ---------- planner hints ----------
// The text with its comments blanked, and (blankStrings) the content of every string constant too; a top-level
// dollar-quoted body is code (a function or DO body) when keepBodies, a string otherwise; inside a body, a dollar-quoted
// text is code too (a dynamic statement's template) and so is a single-quoted string that follows EXECUTE or format(.
// Read as latin1 so that an offset in it is a byte offset of the UTF-8 text.
export function hintView(t, { keepBodies, blankStrings }) {
  const out = t.split(''), n = t.length;
  const blank = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== '\n') out[k] = ' '; };
  const dollar = (i) => (/^\$(?:[A-Za-z_\x80-\xff][\w\x80-\xff]*)?\$/.exec(t.slice(i, i + 80)) ?? [null])[0];
  const stack = [];
  let i = 0;
  while (i < n) {
    const c = t[i];
    if (c === '-' && t[i + 1] === '-') { let j = t.indexOf('\n', i); if (j < 0) j = n; blank(i, j); i = j; continue; }
    if (c === '/' && t[i + 1] === '*') {
      let d = 1, j = i + 2;
      while (j < n && d > 0) { if (t[j] === '/' && t[j + 1] === '*') { d++; j += 2; } else if (t[j] === '*' && t[j + 1] === '/') { d--; j += 2; } else j++; }
      blank(i, j); i = j; continue;
    }
    if (c === "'") {
      const p = t[i - 1], esc = (p === 'E' || p === 'e') && !/[\w$]/.test(t[i - 2] ?? ' ');
      let j = i + 1;
      while (j < n) {
        if (esc && t[j] === '\\') { j += 2; continue; }
        if (t[j] === "'") { if (t[j + 1] === "'") { j += 2; continue; } break; }
        j++;
      }
      const dynamic = stack.length && /\b(?:EXECUTE|format\s*\()\s*$/i.test(t.slice(Math.max(0, i - 40), i));
      if (blankStrings && !dynamic) blank(i + 1, j);
      i = j + 1; continue;
    }
    if (c === '"') { let j = i + 1; while (j < n && !(t[j] === '"' && t[j + 1] !== '"')) j += t[j] === '"' ? 2 : 1; blank(i + 1, j); i = j + 1; continue; }
    if (c === '$' && !/[\w$]/.test(t[i - 1] ?? ' ')) {
      const tag = dollar(i);
      if (tag) {
        if (stack[stack.length - 1] === tag) { stack.pop(); i += tag.length; continue; }
        if (stack.length || keepBodies) { stack.push(tag); i += tag.length; continue; }
        let j = t.indexOf(tag, i + tag.length);
        if (j < 0) j = n;
        blank(i + tag.length, j);
        i = Math.min(n, j + tag.length); continue;
      }
    }
    i++;
  }
  return out.join('');
}

const HINT_RES = [
  ['offset0', /\bOFFSET\s+0(?![\w.])|\bOFFSET\s*\(\s*0\s*\)/gi],
  ['plan_cache_mode', /\bplan_cache_mode\b\s*(?:=|\bTO\b)?\s*'?(\w+)?/gi],
  ['on_commit', /\bON\s+COMMIT\b/gi],
];
const SET_CONFIG = /\bset_config\s*\(\s*'plan_cache_mode'\s*,\s*'?(\w+)?/gi;
// an ANALYZE a function runs, in its code or in a template it EXECUTEs (the code view keeps those, as for OFFSET 0)
const ANALYZE_RE = /\bANALYZE\b/gi;
const CTE_RES = [['materialized', /\bAS\s+MATERIALIZED\b/gi], ['not_materialized', /\bAS\s+NOT\s+MATERIALIZED\b/gi],
  ['materialized_word', /\bMATERIALIZED\b/gi]];

// the hints (and, for the report, the MATERIALIZED words) in the statement at bytes [a, b): { hint, value, pos }
function hintsIn(views, isBody, a, b) {
  const code = (isBody ? views.bodyCode : views.plainCode).slice(a, b);
  const text = (isBody ? views.bodyText : views.plainText).slice(a, b);
  const found = [];
  for (const [hint, re] of HINT_RES) for (const m of code.matchAll(re)) found.push({ hint, value: m[1] ?? '', pos: a + m.index });
  for (const m of text.matchAll(SET_CONFIG)) found.push({ hint: 'plan_cache_mode', value: m[1] ?? '', pos: a + m.index });
  for (const m of code.matchAll(ANALYZE_RE)) found.push({ hint: 'analyze', value: '', pos: a + m.index });
  for (const [hint, re] of CTE_RES) for (const m of code.matchAll(re)) found.push({ hint, value: '', pos: a + m.index });
  return found;
}

function stmtObject(kind, st, line) {
  const rel = (r) => (r?.schemaname ? r.schemaname + '.' : '') + r?.relname;
  const name = {
    ViewStmt: () => rel(st.view), CreateStmt: () => rel(st.relation), CreateTableAsStmt: () => rel(st.into?.rel),
    CreateTrigStmt: () => st.trigname, IndexStmt: () => st.idxname,
  }[kind]?.();
  return name && !name.endsWith('undefined') ? name : '(' + kind + '@' + line + ')';
}

// the allowlist's rows: { object, hint, count, reason, measurement, line }, and the violations of the rows themselves
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function readAllowlist(path, opts, out) {
  const bad = (line, detail) => out.push({ file: path, line, function: '', rule: 'hint-allowlist', detail });
  if (!existsSync(path)) { bad(0, 'allowlist not found'); return []; }
  const rows = [], seen = new Set();
  const lines = readFileSync(path, 'utf8').split('\n');
  const header = lines[0]?.split('\t').join(',');
  if (header !== 'object,hint,count,reason,measurement') bad(1, 'the header must be object, hint, count, reason, measurement (tab-separated)');
  lines.forEach((text, k) => {
    if (k === 0 || !text.trim() || text.startsWith('#')) return;
    const c = text.split('\t');
    const line = k + 1;
    if (c.length !== 5) { bad(line, c.length + ' columns, 5 wanted'); return; }
    const [object, hint, count, reason, measurement] = c.map((x) => x.trim());
    const key = object + ' ' + hint;
    const who = object + ' ' + hint;
    if (!HINT_KINDS.includes(hint)) return bad(line, object + ': unknown hint "' + hint + '" (' + HINT_KINDS.join(' | ') + ')');
    if (seen.has(key)) return bad(line, who + ' is listed twice');
    seen.add(key);
    if (!/^[1-9]\d*$/.test(count)) return bad(line, who + ': the count must be a positive integer');
    rows.push({ object, hint, count: Number(count), line });
    // a row that names the hint and its count still answers for it; what is wrong with its explanation is its own violation
    if (!reason) bad(line, who + ': no reason');
    else if (reason === HINT_PENDING_REASON && !opts.hints.pending) bad(line, who + ': the reason "' + reason + '" is accepted only while HINTS_PENDING=1');
    if (!measurement) bad(line, who + ': no measurement');
    else if (measurement === '-' && !opts.hints.pending) bad(line, who + ': no measurement file (a "-" is accepted only while HINTS_PENDING=1)');
    else if (measurement !== '-' && !existsSync(resolve(opts.hints.modelDir, measurement))) bad(line, who + ': measurement ' + measurement + ' is no file under ' + opts.hints.modelDir);
    else if (measurement !== '-' && !new RegExp('\\b' + escapeRegExp(object.replace(/\(.*$/, '')) + '\\b').test(readFileSync(resolve(opts.hints.modelDir, measurement), 'utf8'))
             && !new RegExp('\\b' + escapeRegExp(basename(measurement)) + ' \\d+\\b').test(reason))
      bad(line, who + ': measurement ' + measurement + ' does not name ' + object.replace(/\(.*$/, '') + ', and the reason names no section of it ("' + basename(measurement) + ' <n>")');
  });
  return rows;
}

// the allowlist against what the schema holds: each (object, hint) listed with its exact count
function checkHints(results, opts) {
  const v = results.violations;
  const rows = readAllowlist(opts.hints.path, opts, v);
  const held = new Map();
  for (const h of results.hints) {
    if (!HINT_KINDS.includes(h.hint)) continue;
    const object = h.fn ? h.fn.id : h.object, key = object + ' ' + h.hint;
    const e = held.get(key) ?? { object, hint: h.hint, n: 0, file: h.file, line: h.line };
    e.n++; held.set(key, e);
  }
  const listed = new Map(rows.map((r) => [r.object + ' ' + r.hint, r]));
  for (const [key, e] of held) {
    const r = listed.get(key);
    if (!r) v.push({ file: e.file, line: e.line, function: e.object, rule: 'hint-unlisted', value: e.n, limit: 0, detail: e.hint + ' x' + e.n + ' is in no row of ' + opts.hints.path });
    else if (e.n > r.count) v.push({ file: e.file, line: e.line, function: e.object, rule: 'hint-count', value: e.n, limit: r.count, detail: e.hint + ' x' + e.n + ' > ' + r.count + ' listed' });
  }
  if (results.errors.length) return;
  for (const [key, r] of listed) {
    const e = held.get(key);
    if (!e || e.n < r.count) v.push({ file: opts.hints.path, line: r.line, function: r.object, rule: 'hint-stale', value: e?.n ?? 0, limit: r.count, detail: r.hint + ': ' + r.count + ' listed, ' + (e?.n ?? 0) + ' in the schema' });
  }
}

// ---------- the walkers ----------
class Meter {
  constructor(opts) { this.opts = opts; this.cog = 0; this.depth = 0; }
  touch(nest) { if (nest + 1 > this.depth) this.depth = nest + 1; }
}

export const unwrap = (node) => {
  const k = Object.keys(node)[0];
  return [k, node[k]];
};

function walkSql(m, node, nest, parentBool) {
  if (Array.isArray(node)) { for (const x of node) walkSql(m, x, nest, parentBool); return; }
  if (node === null || typeof node !== 'object') return;
  for (const [k, v] of Object.entries(node)) {
    if (v === null || typeof v !== 'object') continue;
    switch (k) {
      case 'BoolExpr': {
        const op = v.boolop;
        if ((op === 'AND_EXPR' || op === 'OR_EXPR') && parentBool !== op) m.cog += 1;
        const keep = op === 'AND_EXPR' || op === 'OR_EXPR' ? op : null;
        for (const a of v.args ?? []) {
          const [ak] = unwrap(a);
          walkSql(m, a, nest, ak === 'BoolExpr' ? keep : null);
        }
        break;
      }
      case 'CaseExpr': {
        m.touch(nest);
        const arms = v.args ?? [];
        if (arms.length) m.cog += 1 + nest + (m.opts.caseArmsOnce ? 0 : arms.length - 1);
        if (v.arg) walkSql(m, v.arg, nest, null);
        for (const a of arms) walkSql(m, a, nest + 1, null);
        if (v.defresult) walkSql(m, v.defresult, nest + 1, null);
        break;
      }
      case 'SubLink':
        m.touch(nest);
        if (v.testexpr) walkSql(m, v.testexpr, nest, null);
        walkSql(m, v.subselect, nest + 1, null);
        break;
      case 'RangeSubselect':
        m.touch(nest);
        walkSql(m, v.subquery, nest + 1, null);
        break;
      case 'RangeFunction':
        if (v.lateral) { m.touch(nest); walkSql(m, v.functions, nest + 1, null); }
        else walkSql(m, v.functions, nest, null);
        break;
      case 'MergeStmt': {
        const w = v.mergeWhenClauses ?? [];
        if (w.length) m.cog += 1 + nest + (m.opts.caseArmsOnce ? 0 : w.length - 1);
        for (const x of Object.entries(v)) if (x[0] !== 'mergeWhenClauses') walkSql(m, { [x[0]]: x[1] }, nest, null);
        walkSql(m, w, nest + 1, null);
        break;
      }
      default:
        walkSql(m, v, nest, null);
    }
  }
}

const EXPR_SKIP = new Set(['body', 'then_body', 'elsif_list', 'else_body', 'case_when_list', 'else_stmts', 'exceptions']);

export function exprText(e) {
  const q = e.query.trim();
  switch (e.parseMode) {
    case undefined: case 0: return q;
    case 2: return /^(SELECT|WITH|VALUES|TABLE)\b/i.test(q) ? q : 'SELECT ' + q;
    default: {
      const mm = /^[^=]*?:?=/.exec(q);
      return 'SELECT ' + (mm ? q.slice(mm[0].length) : q);
    }
  }
}

function analyzeExpr(m, e, nest, ctx) {
  if (!e?.query) return;
  const text = exprText(e);
  let tree;
  try { tree = pg.parseSync(text); } catch (err) {
    ctx.errors.push('expression does not parse: ' + text.slice(0, 80).replace(/\s+/g, ' ') + ' (' + err.message + ')');
    return;
  }
  walkSql(m, tree.stmts, nest, null);
}

// every PLpgSQL_expr directly held by a statement (not by the statements it nests)
function exprsOf(node, out = []) {
  if (Array.isArray(node)) { for (const x of node) exprsOf(x, out); return out; }
  if (node === null || typeof node !== 'object') return out;
  for (const [k, v] of Object.entries(node)) {
    if (k === 'PLpgSQL_expr') out.push(v);
    else if (!EXPR_SKIP.has(k)) exprsOf(v, out);
  }
  return out;
}

function walkStmts(m, list, nest, ctx) { for (const s of list ?? []) walkStmt(m, s, nest, ctx); }

const LOOPS = new Set(['PLpgSQL_stmt_loop', 'PLpgSQL_stmt_while', 'PLpgSQL_stmt_fori', 'PLpgSQL_stmt_fors',
  'PLpgSQL_stmt_forc', 'PLpgSQL_stmt_dynfors', 'PLpgSQL_stmt_foreach_a']);

function walkStmt(m, s, nest, ctx) {
  const [type, b] = unwrap(s);
  const own = () => { for (const e of exprsOf(b)) analyzeExpr(m, e, nest, ctx); };
  if (type === 'PLpgSQL_stmt_if') {
    m.touch(nest); m.cog += 1 + nest; own();
    walkStmts(m, b.then_body, nest + 1, ctx);
    for (const a of b.elsif_list ?? []) {
      m.cog += 1;
      const x = a.PLpgSQL_if_elsif;
      analyzeExpr(m, x.cond?.PLpgSQL_expr, nest, ctx);
      walkStmts(m, x.stmts, nest + 1, ctx);
    }
    if (b.else_body) { m.cog += 1; walkStmts(m, b.else_body, nest + 1, ctx); }
  } else if (type === 'PLpgSQL_stmt_case') {
    m.touch(nest);
    const arms = b.case_when_list ?? [];
    if (arms.length) m.cog += 1 + nest + arms.length - 1;
    own();
    for (const a of arms) {
      const x = a.PLpgSQL_case_when;
      analyzeExpr(m, x.expr?.PLpgSQL_expr, nest, ctx);
      walkStmts(m, x.stmts, nest + 1, ctx);
    }
    walkStmts(m, b.else_stmts, nest + 1, ctx);
  } else if (LOOPS.has(type)) {
    m.touch(nest); m.cog += 1 + nest; own();
    walkStmts(m, b.body, nest + 1, ctx);
  } else if (type === 'PLpgSQL_stmt_block') {
    walkStmts(m, b.body, nest, ctx);
    const hs = b.exceptions?.PLpgSQL_exception_block?.exc_list ?? [];
    if (hs.length) { m.touch(nest); m.cog += 1 + nest + hs.length - 1; }
    for (const h of hs) walkStmts(m, h.PLpgSQL_exception.action, nest + 1, ctx);
  } else if (type === 'PLpgSQL_stmt_exit') {
    if (b.label) m.cog += 1;
    own();
  } else own();
}

// libpg_query compiles the function it is given and refuses types it cannot look up (a record[] result), so the body is
// parsed under a header with the same shape (parameter names and modes, set-returning, table, trigger, void) and
// every type but those pseudo-types replaced by text.
export function plpgsqlSource(st, body) {
  const ty = (t) => {
    const n = (t?.names ?? []).map((x) => x.String.sval).filter((x) => x !== 'pg_catalog').join('.');
    if (t?.arrayBounds) return 'text[]';
    return ['void', 'trigger', 'event_trigger', 'record'].includes(n) ? n : 'text';
  };
  const table = [], params = [];
  for (const p of (st.parameters ?? []).map((x) => x.FunctionParameter)) {
    const t = p.argType?.arrayBounds ? 'text[]' : 'text';
    if (p.mode === 'FUNC_PARAM_TABLE') { table.push((p.name ?? 'column' + table.length) + ' ' + t); continue; }
    const mode = { FUNC_PARAM_OUT: 'OUT ', FUNC_PARAM_INOUT: 'INOUT ', FUNC_PARAM_VARIADIC: 'VARIADIC ' }[p.mode] ?? '';
    params.push(mode + (p.name ? '"' + p.name.replace(/"/g, '""') + '" ' : '') + t);
  }
  let ret = '';
  if (table.length) ret = ' RETURNS TABLE(' + table.join(', ') + ')';
  else if (st.returnType) ret = ' RETURNS ' + (st.returnType.setof ? 'SETOF ' : '') + ty(st.returnType);
  return 'CREATE FUNCTION pg_temp.gate_fn(' + params.join(', ') + ')' + ret +
    ' LANGUAGE plpgsql AS $gate_body$' + body + '$gate_body$';
}

function measurePlpgsql(m, source, ctx) {
  let r;
  try { r = pg.parsePlPgSQLSync(source); } catch (err) { ctx.errors.push('PL/pgSQL does not parse: ' + err.message); return; }
  const f = r.plpgsql_funcs?.[0]?.PLpgSQL_function;
  if (!f) { ctx.errors.push('PL/pgSQL parse returned no function'); return; }
  for (const d of f.datums ?? []) for (const e of exprsOf(d)) analyzeExpr(m, e, 0, ctx);
  walkStmt(m, f.action, 0, ctx);
}

// ---------- files ----------
const lower = (s) => (s ?? '').toLowerCase();

function lineOf(newlines, off) {
  let lo = 0, hi = newlines.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (newlines[mid] < off) lo = mid + 1; else hi = mid; }
  return lo + 1;
}

export function defElem(options, name) {
  for (const o of options ?? []) if (o.DefElem?.defname === name) return o.DefElem.arg;
  return undefined;
}

export function funcName(f) {
  return (f.funcname ?? []).map((x) => x.String.sval).join('.');
}
const typeName = (t) => (t?.names ?? []).map((x) => x.String.sval).filter((x) => x !== 'pg_catalog').join('.') + (t?.arrayBounds ? '[]' : '');

function measureFile(path, opts, results, seen) {
  const abs = resolve(path);
  if (seen.has(abs)) return;
  seen.add(abs);
  if (!existsSync(abs)) { results.errors.push({ file: path, line: 0, message: 'file not found' }); return; }
  const text = readFileSync(abs, 'utf8');
  const { hasCode, cleaned: scanned, metas } = scan(text);
  const cleaned = opts.suite ? keepRoutines(scanned) : scanned;
  const raw = text.endsWith('\n') ? text.split('\n').length - 1 : text.split('\n').length;
  results.files.push({ file: path, lines: hasCode.filter(Boolean).length, raw });
  for (const mt of metas) {
    const mm = /^\\(ir|include_relative|i|include)\s+(.+?)\s*$/.exec(mt.text);
    if (!mm) continue;
    const target = mm[1] === 'ir' || mm[1] === 'include_relative' ? resolve(dirname(abs), mm[2]) : resolve(mm[2]);
    measureFile(relative(process.cwd(), target) || target, opts, results, seen);
  }
  const buf = Buffer.from(cleaned, 'utf8');
  const latin = buf.toString('latin1');
  const views = opts.suite ? null : {
    bodyCode: hintView(latin, { keepBodies: true, blankStrings: true }), plainCode: hintView(latin, { keepBodies: false, blankStrings: true }),
    bodyText: hintView(latin, { keepBodies: true, blankStrings: false }), plainText: hintView(latin, { keepBodies: false, blankStrings: false }),
  };
  const newlines = [];
  for (let i = 0; i < buf.length; i++) if (buf[i] === 10) newlines.push(i);
  let tree;
  try { tree = pg.parseSync(cleaned); } catch (err) {
    const cp = err.sqlDetails?.cursorPosition;
    const at = cp > 0 ? ' at line ' + lineOf(newlines, cp) : '';
    results.errors.push({ file: path, line: 0, message: 'parse error' + at + ': ' + err.message });
    return;
  }
  for (const s of tree.stmts ?? []) {
    const [kind, st] = unwrap(s.stmt ?? { None: {} });
    const isFn = kind === 'CreateFunctionStmt' || kind === 'DoStmt';
    const loc = s.stmt_location ?? 0;
    const sliceEnd = s.stmt_len ? loc + s.stmt_len : buf.length;
    let stmtText = buf.subarray(loc, sliceEnd).toString('utf8');
    const lead = /^(?:\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)*/.exec(stmtText)[0].length;
    const line = lineOf(newlines, loc + Buffer.byteLength(stmtText.slice(0, lead)));
    const hints = views ? hintsIn(views, isFn, loc, sliceEnd).map((h) => ({ file: path, line: lineOf(newlines, h.pos), hint: h.hint, value: h.value })) : [];
    if (!isFn) { for (const h of hints) results.hints.push({ ...h, object: stmtObject(kind, st, line) }); continue; }
    stmtText = stmtText.slice(lead);
    let name, language, body, sig = '';
    const ctx = { errors: [] };
    const m = new Meter(opts);
    if (kind === 'DoStmt') {
      name = '(DO@' + line + ')';
      const arg = (k) => (st.args ?? []).find((a) => a.DefElem?.defname === k)?.DefElem.arg;
      language = lower(arg('language')?.String?.sval) || 'plpgsql';
      body = arg('as')?.String?.sval ?? '';
      if (language === 'plpgsql') measurePlpgsql(m, plpgsqlSource({ returnType: { names: [{ String: { sval: 'void' } }] } }, body), ctx);
    } else {
      name = funcName(st);
      language = lower(defElem(st.options, 'language')?.String?.sval);
      body = defElem(st.options, 'as')?.List?.items?.[0]?.String?.sval;
      if (language === 'plpgsql') measurePlpgsql(m, plpgsqlSource(st, body), ctx);
      else if (language === 'sql') {
        if (body !== undefined) {
          try { walkSql(m, pg.parseSync(body).stmts, 0, null); } catch (err) { ctx.errors.push('SQL body does not parse: ' + err.message); }
        } else walkSql(m, st.sql_body, 0, null);
      }
      sig = (st.parameters ?? []).filter((p) => p.FunctionParameter.mode !== 'FUNC_PARAM_TABLE')
        .map((p) => typeName(p.FunctionParameter.argType)).join(',');
    }
    const lines = body !== undefined ? countCode(body) : countCode(stmtText);
    const rec = { file: path, line, name, sig, language, lines, cognitive: m.cog, nesting: m.depth };
    results.functions.push(rec);
    for (const h of hints) results.hints.push({ ...h, fn: rec });
    for (const e of ctx.errors) results.errors.push({ file: path, line, message: name + ': ' + e });
  }
}

export function measure(files, opts = {}) {
  const results = { files: [], functions: [], errors: [], hints: [] };
  const seen = new Set();
  for (const f of files) measureFile(f, opts, results, seen);
  const count = new Map();
  for (const f of results.functions) count.set(f.name, (count.get(f.name) ?? 0) + 1);
  for (const f of results.functions) f.id = count.get(f.name) > 1 ? f.name + '(' + f.sig + ')' : f.name;
  results.violations = [];
  for (const f of results.functions) {
    for (const [rule, val, lim] of [['cognitive', f.cognitive, LIMITS.cognitive], ['lines', f.lines, LIMITS.lines], ['nesting', f.nesting, LIMITS.nesting]]) {
      if (val > lim) results.violations.push({ file: f.file, line: f.line, function: f.id, rule, value: val, limit: lim });
    }
  }
  for (const f of results.files) {
    if (f.lines > LIMITS.fileLines) results.violations.push({ file: f.file, line: 0, function: '', rule: 'file-lines', value: f.lines, limit: LIMITS.fileLines });
  }
  if (opts.hints) checkHints(results, opts);
  return results;
}

// what the schema holds: the counts per kind, then one line per object and hint (tab-separated, the allowlist's columns)
function hintReport(r) {
  const per = new Map(), kind = new Map();
  for (const h of r.hints) {
    const object = h.fn ? h.fn.id : h.object, key = object + '\t' + h.hint;
    const e = per.get(key) ?? { object, hint: h.hint, n: 0, values: new Map(), at: h.file + ':' + h.line };
    e.n++; if (h.value) e.values.set(h.value, (e.values.get(h.value) ?? 0) + 1);
    per.set(key, e);
    const k = kind.get(h.hint) ?? { n: 0, values: new Map() };
    k.n++; if (h.value) k.values.set(h.value, (k.values.get(h.value) ?? 0) + 1);
    kind.set(h.hint, k);
  }
  const fmt = (m) => [...m].map(([v, n]) => v + ' ' + n).join(', ');
  for (const [hint, k] of [...kind].sort()) console.log('# ' + hint + '\t' + k.n + (k.values.size ? '\t' + fmt(k.values) : ''));
  console.log(['object', 'hint', 'count', 'values', 'first at'].join('\t'));
  for (const e of [...per.values()].sort((a, b) => a.hint.localeCompare(b.hint) || a.object.localeCompare(b.object))) console.log([e.object, e.hint, e.n, fmt(e.values), e.at].join('\t'));
}

async function main() {
  const args = process.argv.slice(2);
  const at = args.indexOf('--suite');
  const schemaArgs = at < 0 ? args : args.slice(0, at), suiteFiles = at < 0 ? [] : args.slice(at + 1).filter((a) => !a.startsWith('--'));
  const hintsArg = schemaArgs.find((a) => a.startsWith('--hints='));
  const flags = new Set(schemaArgs.filter((a) => a.startsWith('--') && a !== hintsArg));
  const files = schemaArgs.filter((a) => !a.startsWith('--'));
  const known = new Set(['--json', '--report', '--case-arms-once', '--hint-report']);
  for (const f of flags) if (!known.has(f)) { console.error('unknown option ' + f); process.exit(2); }
  if (!files.length || (at >= 0 && !suiteFiles.length) || hintsArg === '--hints=') { console.error('usage: node sql-gate.mjs [--json] [--report] [--hint-report] [--case-arms-once] [--hints=<allowlist.tsv>] <file.sql>... [--suite <file.sql>...]'); process.exit(2); }
  await pg.loadModule();
  const opts = { caseArmsOnce: flags.has('--case-arms-once') };
  const hints = hintsArg ? { path: hintsArg.slice('--hints='.length), pending: process.env.HINTS_PENDING === '1', modelDir: dirname(resolve(files[0])) } : undefined;
  const parts = [['schema', measure(files, { ...opts, hints })]];
  if (suiteFiles.length) parts.push(['suite', measure(suiteFiles, { ...opts, suite: true })]);
  const bad = parts.reduce((n, [, r]) => n + r.violations.length + r.errors.length, 0);
  const errs = parts.reduce((n, [, r]) => n + r.errors.length, 0);
  if (flags.has('--hint-report')) {
    hintReport(parts[0][1]);
    process.exit(errs ? 1 : 0);
  }
  if (flags.has('--json')) {
    console.log(JSON.stringify(parts.length === 1 ? parts[0][1] : Object.fromEntries(parts), null, 1));
  } else if (flags.has('--report')) {
    console.log(['file', 'function', 'language', 'lines', 'cognitive', 'nesting', 'line'].join('\t'));
    for (const [, r] of parts) {
      for (const f of r.functions) console.log([f.file, f.id, f.language, f.lines, f.cognitive, f.nesting, f.line].join('\t'));
      for (const f of r.files) console.log(['#file', f.file, '', f.lines, '', '', 'raw ' + f.raw].join('\t'));
      for (const e of r.errors) console.error(e.file + ': ' + e.message);
    }
  } else {
    for (const [, r] of parts) {
      for (const v of r.violations) console.log(v.file + (v.line ? ':' + v.line : '') + '  ' + (v.function || '(file)') + '  ' + v.rule + '  ' + (v.detail ?? v.value + ' > ' + v.limit));
      for (const e of r.errors) console.log(e.file + (e.line ? ':' + e.line : '') + '  parse  ' + e.message);
    }
    for (const [name, r] of parts) console.log('sql-gate: ' + (parts.length > 1 ? name + ': ' : '') + r.functions.length + ' functions in ' + r.files.length + ' files, ' + r.violations.length + ' violations' + (r.errors.length ? ', ' + r.errors.length + ' parse errors' : ''));
  }
  process.exit(flags.has('--report') ? (errs ? 1 : 0) : bad ? 1 : 0);
}

if (import.meta.url === 'file://' + process.argv[1]) await main();
