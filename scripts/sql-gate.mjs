#!/usr/bin/env node
/**
 * The SQL gate (#2654, ADR-0226 decision 5): the rules the schema an area slice writes is held
 * to, read statically from PostgreSQL's own parse trees (libpg_query). docs/tech/development-guide.md
 * § SQL in the database states the rules; docs/tech/gates.md says what the gate reads.
 *
 *   node scripts/sql-gate.mjs [--json | --report] [file.sql ...]
 *
 * With no file it reads the target files (scripts/sql-gate/targets.mjs): the domain files of
 * db/init/ and the migrations written against them, never 01-schema.sql or an older migration.
 * One line per violation (file:line, function, rule, value or what is wrong); exit 1 on any.
 *
 *   cognitive  > 15   cognitive complexity of a function (scripts/sql-gate/meter.mjs)
 *   lines      > 60   non-blank, non-comment lines of a function's body (the text between its quotes)
 *   nesting    > 4    nesting structures on the deepest path (one IF is 1)
 *   file-lines > 800  non-blank, non-comment lines of a file, as max-lines counts a TypeScript file
 *   class             a function whose comment states no class of the five, or no evidence for it
 *   hint              a planner hint, which passes only with a measurement (scripts/sql-gate/hints.mjs)
 *   parse             PostgreSQL's parser refused the file, a function body or an expression in it
 *   transaction       BEGIN, COMMIT or another transaction statement, or ALTER TYPE … ADD VALUE, in a
 *                     domain file, which db:migrate re-applies inside a transaction of its own (a
 *                     migration declares its own)
 *   search_path       SET search_path, or set_config() on it, in a domain file, at the top level or in a
 *                     DO block (a function's own body does not run at load): the schema of what it creates is written in
 *                     its name, as sql:db reads it
 *
 * There is no allowlist and no way to move a limit for one function. A function over a limit is
 * decomposed; where decomposing would turn one set-based statement into a loop or a round trip,
 * the rule's definition is tightened for every function, here and in the guide, with its reason.
 */
import { readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { hintsIn, setsSearchPath } from './sql-gate/hints.mjs';
import { codeLineCount, commentAbove, isComment, lineOf, newlineOffsets, tokensOf } from './sql-gate/lex.mjs';
import { Meter, meterPlpgsql, meterSql, plpgsqlSource, unwrap } from './sql-gate/meter.mjs';
import { parseSync } from './sql-gate/pg.mjs';
import { targetFiles } from './sql-gate/targets.mjs';
import { repoFile } from './repo-root.mjs';

export const LIMITS = { cognitive: 15, lines: 60, nesting: 4, fileLines: 800 };

/**
 * The five reasons a function lives in the database rather than in TypeScript (the line the
 * maintainer confirmed on 2026-11-23; ADR-0035 and ADR-0068 are its precedents). Everything
 * else is TypeScript: the order of steps, which questions to open and when, calls to outside
 * services, and policy that will be tuned.
 */
export const CLASSES = {
  a: 'an invariant that must hold on every write, where a CHECK, a key, an EXCLUDE or a generated column cannot state it',
  b: 'derived state a trigger keeps',
  c: 'set-based work over many rows, or geometry',
  d: 'a Martin tile function',
  e: 'a reader whose answer needs (b) or (c) in one statement',
};
// A marker starts a line of the comment (after a block comment's leading *), so a sentence that
// happens to say "a class (a word…)" is never read as one.
const CLASS_MARK = /^\s*(?:\*\s*)?class\s*\(([^()\s]{1,3})\)\s*:?/gim;
const EVIDENCE_WORDS = 3;

/** What is wrong with the class a function's comment states, or null: "Class (b): <evidence>". */
export function classProblem(comment) {
  const marks = [...comment.matchAll(CLASS_MARK)];
  if (!marks.length) return 'states no class: a line of the comment above it starts "Class (a)" to "Class (e)" and says why';
  const letters = [...new Set(marks.map((mark) => mark[1].trim().toLowerCase()))];
  if (letters.length > 1) return 'states more than one class: ' + letters.map((l) => '(' + l + ')').join(', ');
  const letter = letters[0];
  if (!Object.hasOwn(CLASSES, letter)) return 'class (' + letter + ') is none of (a) to (e)';
  // A block comment's leading * and other decoration are not words of evidence.
  // The evidence is what follows the marker, up to a second one: a repeated marker is no evidence.
  const after = comment.slice(marks[0].index + marks[0][0].length, marks[1]?.index).split(/\s+/).filter((w) => w && !/^[*/=#-]+$/.test(w));
  if (after.length < EVIDENCE_WORDS) return 'class (' + letter + ') gives no evidence: say why it is ' + CLASSES[letter];
  return null;
}

const ROUTINES = new Set(['CreateFunctionStmt', 'DoStmt']);
/** The statements whose SET is a routine's own setting, not the loading session's. */
const ROUTINE_SETTINGS = new Set([...ROUTINES, 'AlterFunctionStmt']);

const defElem = (options, name) => options?.find((o) => o.DefElem?.defname === name)?.DefElem.arg;
const funcName = (st) => (st.funcname ?? []).map((x) => x.String.sval).join('.');
const typeName = (t) => (t?.names ?? []).map((x) => x.String.sval).filter((x) => x !== 'pg_catalog').join('.') + (t?.arrayBounds ? '[]' : '');
const signature = (st) => (st.parameters ?? []).map((p) => p.FunctionParameter)
  .filter((p) => p.mode !== 'FUNC_PARAM_TABLE').map((p) => typeName(p.argType)).join(',');

/** The object a statement creates, as a hint names it. */
function objectName(kind, st, line) {
  const rel = (r) => (r?.schemaname ? r.schemaname + '.' : '') + r?.relname;
  const names = {
    ViewStmt: () => rel(st.view),
    CreateStmt: () => rel(st.relation),
    CreateTableAsStmt: () => rel(st.into?.rel),
    CreateTrigStmt: () => st.trigname,
    IndexStmt: () => st.idxname,
  };
  const name = names[kind]?.();
  return name && !name.endsWith('undefined') ? name : '(' + kind + '@' + line + ')';
}

/** A DO block's or a function's text, language and body, metered. */
function meterRoutine(kind, st) {
  const m = new Meter();
  m.trees = [];
  if (kind === 'DoStmt') {
    const arg = (k) => st.args?.find((a) => a.DefElem?.defname === k)?.DefElem.arg;
    const language = arg('language')?.String?.sval?.toLowerCase() ?? 'plpgsql';
    const body = arg('as')?.String?.sval ?? '';
    if (language === 'plpgsql') meterPlpgsql(m, plpgsqlSource({ returnType: { names: [{ String: { sval: 'void' } }] } }, body));
    return { m, language, body };
  }
  // A SQL-standard body (RETURN or BEGIN ATOMIC) is SQL when LANGUAGE is left out, as PostgreSQL reads it.
  const language = defElem(st.options, 'language')?.String?.sval?.toLowerCase() ?? (st.sql_body ? 'sql' : undefined);
  const body = defElem(st.options, 'as')?.List?.items?.[0]?.String?.sval;
  if (language === 'plpgsql') meterPlpgsql(m, plpgsqlSource(st, body));
  else if (language === 'sql') meterSql(m, body, st.sql_body);
  m.trees.push(st.options, st.sql_body);
  return { m, language, body };
}

/**
 * The text of a SQL-standard body, which has no quotes to count between: from its RETURN or its
 * BEGIN ATOMIC to the statement's end, so the header's lines are not counted as the body's.
 */
function standardBody(file, start, to) {
  const code = file.tokens.filter((t) => t.start >= start && t.end <= to && !isComment(t));
  const at = code.findIndex((t, i) => /^return$/i.test(t.text) || (/^begin$/i.test(t.text) && /^atomic$/i.test(code[i + 1]?.text ?? '')));
  return file.bytes.subarray(at < 0 ? start : code[at].start, to).toString('utf8');
}

/** Whether an ALTER TYPE statement renames an enum value: an empty label leaves no value in the tree, so its tokens say. */
function renamesValue(tokens, from, to) {
  const words = tokens.filter((t) => t.start >= from && t.start < to && !isComment(t)).map((t) => t.text.toUpperCase());
  return words.some((w, i) => w === 'RENAME' && words[i + 1] === 'VALUE');
}

/** The finding of a domain file that sets search_path while it loads. */
const searchPathSet = (file, line) => ({
  file: file.path, line, rule: 'search_path', what: 'a domain file sets no search_path: the schema of a name it creates is written, not taken from the session',
});

/** A DO block runs while the file loads, as a top-level statement does (a function's body does not): the load's rules hold in it. */
function blockLoadRules(file, line, m, results) {
  if (setsSearchPath(m.trees)) results.transactions.push(searchPathSet(file, line));
  if (m.transactionControl) {
    results.transactions.push({ file: file.path, line, what: 'a domain file runs no COMMIT or ROLLBACK in a DO block: db:migrate re-applies it inside a transaction of its own' });
  }
}

/** One statement of a file: a routine is measured, every statement is read for hints. */
function measureStatement(file, stmt, results) {
  const [kind, st] = unwrap(stmt.stmt ?? { None: {} });
  const from = stmt.stmt_location ?? 0;
  const to = stmt.stmt_len ? from + stmt.stmt_len : file.bytes.length;
  const start = file.tokens.find((t) => t.start >= from && !isComment(t))?.start ?? from;
  const line = lineOf(file.newlines, start);
  if (kind === 'TransactionStmt') results.transactions.push({ file: file.path, line, what: 'a domain file declares no transaction: db:migrate re-applies it inside one of its own' });
  if (!ROUTINE_SETTINGS.has(kind) && setsSearchPath(stmt.stmt)) results.transactions.push(searchPathSet(file, line));
  if (kind === 'AlterEnumStmt' && !renamesValue(file.tokens, from, to)) {
    results.transactions.push({ file: file.path, line, what: 'a domain file adds no enum value: db:migrate re-applies it in one transaction, where a new value cannot be used; it goes into the CREATE TYPE, and into a migration for a database that holds the type' });
  }
  if (!ROUTINES.has(kind)) {
    for (const hint of hintsIn(stmt.stmt)) results.hints.push({ file: file.path, line, object: objectName(kind, st, line), hint });
    return;
  }
  const { m, language, body } = meterRoutine(kind, st);
  const fn = { file: file.path, line, language, lines: codeLineCount(body ?? standardBody(file, start, to)), cognitive: m.cog, nesting: m.depth };
  Object.assign(fn, kind === 'DoStmt'
    ? { name: '(DO@' + line + ')', sig: '', classProblem: null }
    : { name: funcName(st), sig: signature(st), classProblem: classProblem(commentAbove(file.tokens, file.newlines, start)) });
  results.functions.push(fn);
  for (const hint of hintsIn(m.trees)) results.hints.push({ file: file.path, line, fn, hint });
  if (kind === 'DoStmt') blockLoadRules(file, line, m, results);
  for (const error of m.errors) results.errors.push({ file: file.path, line, message: fn.name + ': ' + error });
}

function measureFile(path, base, results) {
  const text = readFileSync(path, 'utf8');
  const shown = relative(base, path) || path;
  results.files.push({ file: shown, lines: codeLineCount(text) });
  const file = { path: shown, bytes: Buffer.from(text, 'utf8'), newlines: newlineOffsets(text), tokens: tokensOf(text) ?? [] };
  let tree;
  try {
    tree = parseSync(text);
  } catch (error) {
    // libpg-query gives the position in code points from 0 (a string's index counts UTF-16 units); the
    // lines are counted over bytes.
    const at = error.sqlDetails?.cursorPosition;
    results.errors.push({ file: shown, line: Number.isInteger(at) ? lineOf(file.newlines, Buffer.byteLength(Array.from(text).slice(0, at).join(''))) : 0, message: 'parse error: ' + error.message });
    return;
  }
  for (const stmt of tree.stmts ?? []) measureStatement(file, stmt, results);
}

/** One violation per limit a function crosses, and its class problem. */
function functionViolations(functions) {
  const out = [];
  for (const f of functions) {
    for (const [rule, value, limit] of [['cognitive', f.cognitive, LIMITS.cognitive], ['lines', f.lines, LIMITS.lines], ['nesting', f.nesting, LIMITS.nesting]]) {
      if (value > limit) out.push({ file: f.file, line: f.line, function: f.id, rule, value, limit });
    }
    if (f.classProblem) out.push({ file: f.file, line: f.line, function: f.id, rule: 'class', detail: f.classProblem });
  }
  return out;
}

/** One violation per object and hint it holds, with the count. */
function hintViolations(found) {
  const hints = new Map();
  for (const h of found) {
    const object = h.fn ? h.fn.id : h.object;
    const key = [h.file, object, h.hint].join('\0');
    const seen = hints.get(key) ?? { file: h.file, line: h.line, function: object, hint: h.hint, count: 0 };
    seen.count += 1;
    hints.set(key, seen);
  }
  return [...hints.values()].map((h) => ({ file: h.file, line: h.line, function: h.function, rule: 'hint',
    detail: h.hint + (h.count > 1 ? ' x' + h.count : '') + ' overrides the planner, which passes only with its measurement, and no list of measured hints is ported yet' }));
}

/**
 * What a domain file holds that does not load inside a transaction: db:migrate re-applies each domain
 * file inside one of its own (ADR-0227), which a file's own COMMIT would end partway, and in which an
 * enum value the file adds cannot be used (sql:db's second load finds the value already there). A
 * migration declares its own transaction and may add a value.
 */
function transactionViolations(found) {
  return found.filter((t) => !/(?:^|\/)migrations\//.test(t.file)).map((t) => ({ file: t.file, line: t.line, function: '', rule: t.rule ?? 'transaction', detail: t.what }));
}

/** The violations of what measure() read, by file and line. */
function violationsOf(results) {
  const files = results.files.filter((f) => f.lines > LIMITS.fileLines)
    .map((f) => ({ file: f.file, line: 0, function: '', rule: 'file-lines', value: f.lines, limit: LIMITS.fileLines }));
  const out = [...functionViolations(results.functions), ...hintViolations(results.hints), ...files, ...transactionViolations(results.transactions)];
  return out.sort((x, y) => x.file.localeCompare(y.file) || x.line - y.line);
}

/** Measure files (absolute, or relative to the working directory); paths are shown relative to base. */
export function measure(paths, { base = process.cwd() } = {}) {
  const results = { files: [], functions: [], errors: [], hints: [], transactions: [] };
  for (const path of paths) measureFile(resolve(path), base, results);
  const count = new Map();
  for (const f of results.functions) count.set(f.name, (count.get(f.name) ?? 0) + 1);
  for (const f of results.functions) f.id = count.get(f.name) > 1 ? f.name + '(' + f.sig + ')' : f.name;
  results.violations = violationsOf(results);
  return results;
}

/** The lines the gate prints for a result. */
export function reportLines(results) {
  const at = (x) => x.file + (x.line ? ':' + x.line : '');
  return [
    ...results.violations.map((v) => at(v) + '  ' + (v.function || '(file)') + '  ' + v.rule + '  ' + (v.detail ?? v.value + ' > ' + v.limit)),
    ...results.errors.map((e) => at(e) + '  parse  ' + e.message),
  ];
}

function printReport(results) {
  console.log(['file', 'function', 'language', 'lines', 'cognitive', 'nesting', 'line'].join('\t'));
  for (const f of results.functions) console.log([f.file, f.id, f.language, f.lines, f.cognitive, f.nesting, f.line].join('\t'));
  for (const f of results.files) console.log(['#file', f.file, '', f.lines, '', '', ''].join('\t'));
  for (const e of results.errors) console.error(e.file + ': ' + e.message);
}

function printLines(results) {
  for (const line of reportLines(results)) console.log(line);
  console.log('sql-gate: ' + results.functions.length + ' functions in ' + results.files.length + ' files, '
    + results.violations.length + ' violations' + (results.errors.length ? ', ' + results.errors.length + ' parse errors' : ''));
}

const OUTPUTS = { '--json': (results) => console.log(JSON.stringify(results, null, 1)), '--report': printReport };

function main(args) {
  const flags = args.filter((a) => a.startsWith('--'));
  if (flags.length > 1 || flags.some((flag) => !Object.hasOwn(OUTPUTS, flag))) {
    console.error('usage: node scripts/sql-gate.mjs [--json | --report] [file.sql ...]');
    return 2;
  }
  const given = args.filter((a) => !a.startsWith('--'));
  const root = repoFile();
  const paths = given.length ? given : targetFiles(root).map((path) => join(root, path));
  if (!paths.length && flags[0] === '--json') {
    console.log(JSON.stringify(measure([]), null, 1));
    return 0;
  }
  if (!paths.length) {
    console.log('sql-gate: no target file yet: db/init/ holds no domain file beside 01-schema.sql, which the gate leaves out, and db/migrations/ none from 269 on');
    return 0;
  }
  const results = measure(paths, { base: given.length ? process.cwd() : root });
  (OUTPUTS[flags[0]] ?? printLines)(results);
  if (flags[0] === '--report') return results.errors.length ? 1 : 0;
  return results.violations.length + results.errors.length ? 1 : 0;
}

if (process.argv[1]?.endsWith('sql-gate.mjs')) process.exitCode = main(process.argv.slice(2));
