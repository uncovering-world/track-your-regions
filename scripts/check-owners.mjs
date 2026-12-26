#!/usr/bin/env node
/**
 * The owner table (#2654, ADR-0226 decision 5): db/init/owners.json names, for the schema the area
 * slices write, the one owner of each fact, and this check holds the domain files to it.
 *
 *   node scripts/check-owners.mjs [owners.json file.sql ...]
 *
 * With no argument it reads db/init/owners.json and the target files (scripts/sql-gate/targets.mjs).
 * It fails when:
 *   - owners.json is not in its form: a section it does not know; an allowed trigger that names no
 *     trigger, table or function, carries a key beside those, kind and adr (the invariant a trigger
 *     holds is stated once, in the comment above its function), has a kind outside the eight, or is
 *     an adr-held derivation that names no ADR; a trigger listed twice; more than one trigger of
 *     kind settle; an entry point that says nothing of what it does or names no caller;
 *   - a trigger a target file creates is not listed with its table and function, or a listed one is
 *     created by none;
 *   - a table a target file creates names no writer in table_writers, or its comment (the block
 *     above it, or its COMMENT ON TABLE) does not name that writer, and its reader where one is given;
 *   - a column of column_writers is written by another function than its writer, or not by its
 *     writer; or a trigger of kind invariant writes a row, which an invariant never does (it
 *     refuses; a trigger that writes is a cascade, a mark or a derivation, and says so);
 *   - a comment of a target file (a function body's included), a message a RAISE carries, or a text
 *     of owners.json cites what the repository does not hold (localRefs below).
 */
import { readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { commentAbove, isComment, lineOf, newlineOffsets, tokensOf } from './sql-gate/lex.mjs';
import { plpgsqlSource, unwrap } from './sql-gate/meter.mjs';
import { parsePlPgSQLSync, parseSync } from './sql-gate/pg.mjs';
import { targetFiles } from './sql-gate/targets.mjs';
import { repoFile } from './repo-root.mjs';

const SECTIONS = new Set(['about', 'allowed_triggers', 'entry_points', 'table_writers', 'column_writers']);
const KINDS = new Set(['invariant', 'local derivation', 'cascade', 'mark', 'settle', 'adr-held derivation', 'statistics', 'traveller derivation']);
const TRIGGER_KEYS = new Set(['trigger', 'table', 'function', 'kind', 'adr']);
const COLUMN_KEYS = new Set(['table', 'columns', 'writer', 'why']);
const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

/**
 * The references a committed text may not carry, since the repository holds nothing they point to:
 * a row of a local register (DEC-, FUT-, NOW-, PRD-), a review's or a ruling's id (letters and a
 * number, a hyphen, more: S9-01, R5-2c1), a case or requirement label (a letter or two and a number:
 * X13, M05), a decision cited by its local row (choice 1), and a local working document. A text
 * cites ADRs (ADR-0nnn), issues (#nnn), the extraction project's decisions, rules and checks (D0nn, R0nn, V0nn),
 * Wikidata's properties and items (P17, Q217), GADM's codes of disputed areas (Z01) and a few
 * names that look like labels (PG18, MD5).
 */
const REF_KEPT = /^(?:D0\d\d|R0\d\d|V0\d\d|[PQ][1-9]\d{0,2}|Z0\d|CC0|PG\d\d?|MD5)$/;
const REF_PATTERNS = [
  [/\b(?:DEC|FUT|NOW|PRD)-\d+[a-z]?/g, 'register'],
  [/\bchoices?\s+\d+[a-z]?\b/gi, 'a decision cited by its local row'],
  [/(?<![\w#./-])[A-Z][A-Za-z]{0,5}\d{1,2}(?:-[A-Za-z0-9]+)+/g, 'review'],
  [/(?<![\w#./:-])[A-Z]{1,2}\d{1,3}[a-z]{0,2}(?![\w-])/g, 'label'],
  [/(?<![\w/.-])(?:questions|concepts|changes|canon-requests|review-[\w-]+)\.md\b|\bdec-map\.tsv\b/g, 'local document'],
];

export function localRefs(text) {
  const out = [];
  for (const [pattern, kind] of REF_PATTERNS) {
    for (const match of text.matchAll(pattern)) {
      if (kind === 'label' && REF_KEPT.test(match[0])) continue;
      out.push({ index: match.index, token: match[0], kind });
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

/** Code with its comments taken out, token by token, for the writes a function makes. */
const codeOf = (text) => (tokensOf(text) ?? []).filter((t) => !isComment(t)).map((t) => t.text).join(' ');

/**
 * The comments and the RAISE messages of a text, at their lines, and those of every dollar-quoted
 * body inside it (a function's, a DO block's), read again as code.
 */
function textsOf(text, path, firstLine, out) {
  const tokens = tokensOf(text) ?? [];
  const newlines = newlineOffsets(text);
  let raising = false;
  for (const token of tokens) {
    const line = firstLine + lineOf(newlines, token.start) - 1;
    if (isComment(token)) out.comments.push({ at: path + ':' + line, text: token.text });
    else if (/^raise$/i.test(token.text)) raising = true;
    else if (token.text === ';') raising = false;
    else if (token.tokenName === 'SCONST') stringOf(token, path, line, raising, out);
  }
}

function stringOf(token, path, line, raising, out) {
  // A tag is any run up to the next $: PostgreSQL's take letters beyond ASCII ($clé$).
  const dollar = /^\$[^$]*\$/.exec(token.text);
  if (raising) out.messages.push({ at: path + ':' + line, text: token.text });
  else if (dollar) textsOf(token.text.slice(dollar[0].length, -dollar[0].length), path, line, out);
}

const relName = (r) => r?.relname;
const commentTarget = (st) => st.object?.List?.items?.map((x) => x.String.sval).at(-1);

/**
 * The columns of NEW a PL/pgSQL body writes, read from its own tree, so a comparison that looks like
 * an assignment (THEN NEW.at = OLD.at in a CASE) is none: an assignment to NEW.col, a statement's
 * INTO NEW.col, and EVERY_COLUMN for a whole NEW assigned or selected into. Null when the body does
 * not parse, which sql:gate refuses.
 */
function newFieldsIn(st, body) {
  let tree;
  try {
    tree = parsePlPgSQLSync(plpgsqlSource(st, body));
  } catch {
    return null;
  }
  const out = [];
  JSON.stringify(tree, (key, value) => {
    if (key === 'PLpgSQL_stmt_assign') out.push(...assignedField(value.expr?.PLpgSQL_expr?.query ?? ''));
    if (key === 'target') out.push(...intoFields(value));
    return value;
  });
  return out;
}

/** What one assignment statement writes of NEW: a column, every column, or nothing. */
function assignedField(query) {
  if (/^\s*NEW\s*:?=/i.test(query)) return [EVERY_COLUMN];
  const field = NEW_TARGET.exec(query)?.[1];
  return field ? [identOf(field)] : [];
}

/** What an INTO target writes of NEW: the record itself, or its fields named new.col. */
function intoFields(target) {
  if (target?.PLpgSQL_rec?.refname === 'new') return [EVERY_COLUMN];
  return (target?.PLpgSQL_row?.fields ?? []).filter((f) => f.name.startsWith('new.')).map((f) => f.name.slice(4));
}

/** A SQL-standard body (BEGIN ATOMIC … END, or RETURN …) as the statement's own text from where it opens. */
function standardBody(bytes, stmt) {
  // The parser's locations count bytes of the UTF-8 text, not characters.
  const from = stmt.stmt_location ?? 0;
  const statement = bytes.subarray(from, stmt.stmt_len ? from + stmt.stmt_len : undefined).toString('utf8');
  const open = statement.search(/\bBEGIN\s+ATOMIC\b|\bRETURN\b/i);
  return open < 0 ? '' : statement.slice(open);
}

/** The table a statement creates, CREATE TABLE … AS included (a materialized view is none). */
function createdTable(kind, st) {
  if (kind === 'CreateStmt') return st.relation;
  return kind === 'CreateTableAsStmt' && st.objtype === 'OBJECT_TABLE' ? st.into?.rel : null;
}

/** A function's schema and the input types it is called with, which tell its overloads apart. */
const routineOf = (st) => ((st.funcname ?? []).length > 1 ? st.funcname.at(-2).String.sval : 'public') + '(' + inputTypes(st) + ')';
const inputTypes = (st) => (st.parameters ?? []).map((x) => x.FunctionParameter)
  .filter((p) => !['FUNC_PARAM_OUT', 'FUNC_PARAM_TABLE'].includes(p.mode))
  .map((p) => (p.argType?.names ?? []).map((n) => n.String.sval).join('.') + (p.argType?.arrayBounds ? '[]' : '')).join(',');

function readStatement(file, stmt, schema) {
  const [kind, st] = unwrap(stmt.stmt ?? { None: {} });
  const start = file.tokens.find((t) => t.start >= (stmt.stmt_location ?? 0) && !isComment(t))?.start ?? 0;
  const at = file.path + ':' + lineOf(file.newlines, start);
  // A table a migration creates is no domain table: the owner table names what the domain files hold.
  const created = /(?:^|\/)migrations\//.test(file.path) ? null : createdTable(kind, st);
  if (created) {
    // owners.json names a table by its name alone, so one name is one table: the schemas it is created in are kept to refuse two.
    const table = relName(created);
    const known = schema.tables.get(table);
    const schemas = (known?.schemas ?? new Set()).add(created.schemaname ?? 'public');
    schema.tables.set(table, { at: known?.at ?? at, schemas, comment: (known?.comment ?? '') + ' ' + commentAbove(file.tokens, file.newlines, start) });
  } else if (kind === 'CommentStmt' && st.objtype === 'OBJECT_TABLE') {
    const name = commentTarget(st);
    schema.tableComments.set(name, (schema.tableComments.get(name) ?? '') + ' ' + (st.comment ?? ''));
  } else if (kind === 'CreateTrigStmt') {
    schema.triggers.push({ at, trigger: st.trigname, table: relName(st.relation), function: (st.funcname ?? []).map((x) => x.String.sval).at(-1) });
  } else if (kind === 'CreateFunctionStmt') {
    const name = (st.funcname ?? []).map((x) => x.String.sval).at(-1);
    const quotedBody = st.options?.find((o) => o.DefElem?.defname === 'as')?.DefElem.arg?.List?.items?.[0]?.String?.sval;
    const body = quotedBody ?? (st.sql_body ? standardBody(file.bytes, stmt) : '');
    schema.functions.set(name, (schema.functions.get(name) ?? '') + ' ' + codeOf(body));
    schema.signatures.set(name, (schema.signatures.get(name) ?? new Set()).add(routineOf(st)));
    const language = st.options?.find((o) => o.DefElem?.defname === 'language')?.DefElem.arg?.String?.sval;
    if (language === 'plpgsql' && quotedBody !== undefined) {
      const fields = newFieldsIn(st, quotedBody);
      const known = schema.newFields.get(name);
      schema.newFields.set(name, fields === null || known === null ? null : [...(known ?? []), ...fields]);
    }
  }
}

/** What the target files create and say: tables, triggers, function bodies, comments and messages. */
export function readSchema(paths, base) {
  const schema = { tables: new Map(), tableComments: new Map(), triggers: [], functions: new Map(), signatures: new Map(), newFields: new Map(), comments: [], messages: [], errors: [] };
  for (const abs of paths.map((p) => resolve(p))) {
    const text = readFileSync(abs, 'utf8');
    const file = { path: relative(base, abs) || abs, bytes: Buffer.from(text, 'utf8'), tokens: tokensOf(text) ?? [], newlines: newlineOffsets(text) };
    textsOf(text, file.path, 1, schema);
    let tree;
    try {
      tree = parseSync(text);
    } catch (error) {
      schema.errors.push(file.path + ': does not parse (' + error.message + '); npm run sql:gate says where');
      continue;
    }
    for (const stmt of tree.stmts ?? []) readStatement(file, stmt, schema);
  }
  return schema;
}

/** What is wrong with one allowed trigger's entry, on its own. */
function triggerEntryProblems(a) {
  const out = Object.keys(a).filter((k) => !TRIGGER_KEYS.has(k))
    .map((key) => 'carries ' + key + ', which is not a trigger\'s: the invariant a trigger holds is stated once, in the comment above its function');
  for (const key of ['trigger', 'table', 'function']) if (!IDENTIFIER.test(a[key] ?? '')) out.push('names no ' + key);
  if (!KINDS.has(a.kind)) out.push('kind is not one of ' + [...KINDS].join(', '));
  if (a.adr !== undefined && !/ADR-\d{4}/.test(String(a.adr))) out.push('adr names no ADR');
  if (a.kind === 'adr-held derivation' && a.adr === undefined) out.push('an adr-held derivation names its ADR');
  return out;
}

function checkTriggerForm(owners, errors) {
  const listed = new Set();
  for (const [i, a] of (owners.allowed_triggers ?? []).entries()) {
    const where = 'allowed_triggers[' + i + '] (' + a.trigger + ' ON ' + a.table + ')';
    const key = a.trigger + ' ON ' + a.table;
    const problems = triggerEntryProblems(a);
    if (listed.has(key)) problems.push('listed twice');
    listed.add(key);
    for (const problem of problems) errors.push(where + ': ' + problem);
  }
  const settles = (owners.allowed_triggers ?? []).filter((a) => a.kind === 'settle').length;
  if (settles > 1) errors.push('allowed_triggers: one trigger of kind settle at most, found ' + settles);
}

function checkTriggers(owners, schema, errors) {
  const listed = owners.allowed_triggers ?? [];
  const same = (a, t) => a.trigger === t.trigger && a.table === t.table;
  for (const t of schema.triggers) {
    const entry = listed.find((a) => same(a, t));
    if (!entry) errors.push(t.at + ': trigger ' + t.trigger + ' ON ' + t.table + ' is not in owners.json allowed_triggers with its kind');
    else if (entry.function !== t.function) errors.push(t.at + ': trigger ' + t.trigger + ' runs ' + t.function + ', and owners.json names ' + entry.function);
  }
  for (const a of listed) {
    if (!schema.triggers.some((t) => same(a, t))) errors.push('allowed_triggers (' + a.trigger + ' ON ' + a.table + '): no target file creates it');
  }
}

function checkEntryPoints(owners, schema, errors) {
  for (const [i, o] of (owners.entry_points ?? []).entries()) {
    const where = 'entry_points[' + i + '] (' + o.function + ')';
    if (!schema.functions.has(o.function)) errors.push(where + ': no target file creates it');
    if (!Array.isArray(o.called_by) || o.called_by.length === 0) errors.push(where + ': names no caller');
    if (!(typeof o.does === 'string' && o.does.trim().length > 20)) errors.push(where + ': says nothing of what it does');
  }
}

function checkTables(owners, schema, errors) {
  const writers = new Map((owners.table_writers ?? []).map((t) => [t.table, t]));
  const listed = (owners.table_writers ?? []).map((t) => t.table);
  for (const name of new Set(listed.filter((t, i) => listed.indexOf(t) !== i))) errors.push('table_writers (' + name + '): listed more than once: a table has one writer');
  for (const [name, table] of schema.tables) {
    const entry = writers.get(name);
    const comment = (table.comment + ' ' + (schema.tableComments.get(name) ?? '')).replace(/\s+/g, ' ');
    if (table.schemas.size > 1) errors.push(table.at + ': table ' + name + ' is created in ' + [...table.schemas].join(' and ') + ': owners.json names a table by its name alone, so each table has a name of its own');
    if (!entry) errors.push(table.at + ': table ' + name + ' names no writer in owners.json table_writers');
    else if (!(typeof entry.writer === 'string' && entry.writer.trim())) errors.push('table_writers (' + name + '): names no writer');
    else if (!comment.includes(entry.writer)) errors.push(table.at + ': the comment of table ' + name + ' does not name its writer ' + entry.writer);
    if (entry?.reader && !comment.includes(entry.reader)) errors.push(table.at + ': the comment of table ' + name + ' does not name its reader ' + entry.reader);
  }
  for (const name of writers.keys()) if (!schema.tables.has(name)) errors.push('table_writers (' + name + '): no target file creates it');
}

/** A table a statement names, with or without its schema: the name is the last part. */
const NAME = String.raw`(?:\w+|"(?:[^"]|"")+")`;
const TABLE = String.raw`(?:` + NAME + String.raw`\s*\.\s*)?(` + NAME + ')';
/** An identifier as PostgreSQL reads it: a quoted one as written, an unquoted one folded to lower case. */
const identOf = (s) => (s.startsWith('"') ? s.slice(1, -1).replace(/""/g, '"') : s.toLowerCase());
/** The NEW column an assignment statement of a PL/pgSQL tree assigns. */
const NEW_TARGET = new RegExp(String.raw`^\s*NEW\s*\.\s*(` + NAME + ')', 'i');
/** A NEW.column assignment, read from a body's text where its tree is not at hand: := anywhere, = at a statement's start. */
const NEW_FIELD = new RegExp(String.raw`\bNEW\s*\.\s*(` + NAME + String.raw`)\s*:=|(?:^|;|\b(?:BEGIN|THEN|ELSE|LOOP)\b)\s*NEW\s*\.\s*(` + NAME + String.raw`)\s*=(?!=)`, 'gi');
const INSERT_INTO = new RegExp(String.raw`\bINSERT\s+INTO\s+` + TABLE + String.raw`(\s*\()?`, 'gi');
const DELETE_FROM = new RegExp(String.raw`\bDELETE\s+FROM\s+(?:ONLY\s+)?` + TABLE, 'gi');
const UPDATE_SET = new RegExp(String.raw`\bUPDATE\s+(?:ONLY\s+)?` + TABLE + String.raw`(?:\s+(?:AS\s+)?(?!SET\b)` + NAME + ')?' + String.raw`\s+SET\s`, 'gi');
/** What an INSERT with no column list writes: every column of its table. */
export const EVERY_COLUMN = '(every column)';

/**
 * The columns a function body writes on a table: [table, column], '*' for a delete and EVERY_COLUMN
 * for an INSERT with no column list.
 */
export function writesOf(text, triggerTables = [], newFields = null) {
  const body = codeWithoutStrings(text);
  const out = updateWrites(body);
  for (const match of body.matchAll(INSERT_INTO)) {
    const [, table, open] = match;
    const cols = open ? topLevel(parenthesised(body, match.index + match[0].length - 1)).map(columnOf) : [EVERY_COLUMN];
    for (const col of cols) out.push([identOf(table), col]);
    const statement = statementFrom(body, match.index + match[0].length);
    const conflict = /\bDO\s+UPDATE\s+SET\s/i.exec(statement);
    if (conflict) out.push(...setColumns(statement.slice(conflict.index + conflict[0].length), table));
  }
  for (const [, table] of body.matchAll(DELETE_FROM)) out.push([identOf(table), '*']);
  out.push(...mergeWrites(body));
  const fields = newFields ?? [...body.matchAll(NEW_FIELD)].map((m) => identOf(m[1] ?? m[2]));
  for (const field of fields) for (const table of triggerTables) out.push([table, field]);
  return out;
}

const MERGE_INTO = new RegExp(String.raw`\bMERGE\s+INTO\s+(?:ONLY\s+)?` + TABLE, 'gi');
const MERGE_ARM = /\bTHEN\s+(?:(UPDATE\s+SET\s)|(INSERT)\b(\s*\()?|(DELETE)\b)/gi;

/**
 * A body with every string, of any quoting, read as '' and its comments taken out, by PostgreSQL's
 * scanner: a string's content is never a statement ('from' in a value must not end a SET list, a
 * $msg$UPDATE …$msg$ is no write), and a quoted identifier stays as written.
 */
function codeWithoutStrings(text) {
  const tokens = tokensOf(text);
  if (!tokens) return text.replace(/'(?:[^']|'')*'/g, "''");
  return tokens.filter((t) => !isComment(t)).map((t) => (/SCONST$/.test(t.tokenName) ? "''" : t.text)).join(' ');
}

/** The column an assignment target or a column list names: its base, before a subscript or a field (slots[1], pair.a). */
const columnOf = (target) => identOf(/^\s*(?:"(?:[^"]|"")*"|[^\s[.]+)/.exec(target)?.[0].trim() ?? target.trim());

/** What every MERGE of a body writes on its target: each arm's SET list, INSERT columns or delete. */
function mergeWrites(body) {
  const out = [];
  for (const match of body.matchAll(MERGE_INTO)) {
    const statement = statementFrom(body, match.index + match[0].length);
    for (const arm of statement.matchAll(MERGE_ARM)) out.push(...armWrites(arm, statement.slice(arm.index + arm[0].length), match[1]));
  }
  return out;
}

/** The statement a body holds from at on, up to its ; outside quoted identifiers. */
function statementFrom(body, at) {
  const rest = body.slice(at);
  const end = blankQuoted(rest).indexOf(';');
  return end < 0 ? rest : rest.slice(0, end);
}

/** A text with its quoted identifiers blanked to spaces of the same length, so a search finds no keyword in one. */
const blankQuoted = (text) => text.replace(/"(?:[^"]|"")*"/g, (q) => ' '.repeat(q.length));

/** What one MERGE arm writes on the target: its SET list up to the next arm, its INSERT columns, or a delete. */
function armWrites([, update, insert, open, remove], rest, target) {
  const table = identOf(target);
  if (update) {
    const next = blankQuoted(rest).search(/\bWHEN\s+(?:NOT\s+)?MATCHED\b/i);
    return setColumns(next < 0 ? rest : rest.slice(0, next), target);
  }
  if (insert) return (open ? topLevel(parenthesised('(' + rest, 0)).map(columnOf) : [EVERY_COLUMN]).map((col) => [table, col]);
  return remove ? [[table, '*']] : [];
}

/** The columns every UPDATE of a body sets. */
function updateWrites(body) {
  return [...body.matchAll(UPDATE_SET)].flatMap((match) => setColumns(body.slice(match.index + match[0].length), match[1]));
}

/** Where a SET list ends: at the first FROM, WHERE, RETURNING or ; outside parentheses (a subquery's stay in it) and quotes. */
const SET_END = /;|\b(?:FROM|WHERE|RETURNING)\b/iy;
function setListEnd(rest) {
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < rest.length; i += 1) {
    quoted = quoted !== (rest[i] === '"');
    if (!quoted) depth += (rest[i] === '(') - (rest[i] === ')');
    SET_END.lastIndex = i;
    if (depth === 0 && !quoted && SET_END.test(rest)) return i;
  }
  return rest.length;
}

/** The columns a SET list assigns on a table. */
function setColumns(rest, table) {
  const sets = rest.slice(0, setListEnd(rest));
  const out = [];
  for (const assignment of topLevel(sets).filter((a) => a.includes('='))) {
    const cols = /^\s*\(/.test(assignment) ? topLevel(parenthesised(assignment, assignment.indexOf('('))) : [/^\s*(?:"(?:[^"]|"")*"|[^=]*)/.exec(assignment)[0]];
    for (const col of cols) out.push([identOf(table), columnOf(col)]);
  }
  return out;
}

/** What a parenthesis that opens at open holds, up to the one that closes it outside quoted identifiers. */
function parenthesised(text, open) {
  let depth = 0;
  let quoted = false;
  for (let i = open; i < text.length; i += 1) {
    quoted = quoted !== (text[i] === '"');
    if (!quoted) depth += (text[i] === '(') - (text[i] === ')');
    if (depth === 0) return text.slice(open + 1, i);
  }
  return text.slice(open + 1);
}

/** A list split at its commas outside parentheses and quoted identifiers (strings are blanked before). */
function topLevel(text) {
  const out = [];
  let depth = 0;
  let quoted = false;
  let current = '';
  for (const ch of text) {
    quoted = quoted !== (ch === '"');
    if (!quoted) depth += (ch === '(') - (ch === ')');
    if (ch === ',' && depth === 0 && !quoted) {
      out.push(current);
      current = '';
    } else current += ch;
  }
  if (current.trim()) out.push(current);
  return out;
}

/** What is wrong with one column writer's entry, given what every function writes. */
function columnWriterProblems(c, writes, signatures) {
  const out = Object.keys(c).filter((k) => !COLUMN_KEYS.has(k)).map((key) => 'carries ' + key + ', which is not a column writer\'s');
  if (!writes.has(c.writer)) return [...out, 'no target file creates the function ' + c.writer];
  // Overloads share a name here, and their writes with it: the one writer is a name one routine holds.
  if (signatures.get(c.writer)?.size > 1) out.push(c.writer + ' names ' + signatures.get(c.writer).size + ' functions (overloads, or one in each of several schemas): the one writer is one routine, under a name of its own');
  if (!(typeof c.why === 'string' && c.why.trim().length > 30)) out.push('says not why it is the one writer');
  for (const [fn, list] of writes) {
    if (fn === c.writer) continue;
    for (const [t, col] of list.filter(([t2, col2]) => t2 === c.table && (c.columns.includes(col2) || col2 === EVERY_COLUMN))) out.push(fn + ' writes ' + t + '.' + col + ', whose one writer is ' + c.writer);
  }
  const own = writes.get(c.writer);
  for (const col of c.columns.filter((x) => !own.some(([t, y]) => t === c.table && (y === x || y === EVERY_COLUMN)))) out.push(c.writer + ' does not write ' + c.table + '.' + col);
  return out;
}

function checkColumnWriters(owners, schema, errors) {
  const tablesOf = (fn) => (owners.allowed_triggers ?? []).filter((a) => a.function === fn).map((a) => a.table);
  const writes = new Map([...schema.functions].map(([fn, body]) => [fn, writesOf(body, tablesOf(fn), schema.newFields.get(fn))]));
  for (const [i, c] of (owners.column_writers ?? []).entries()) {
    for (const problem of columnWriterProblems(c, writes, schema.signatures)) errors.push('column_writers[' + i + '] (' + c.table + '): ' + problem);
  }
  for (const a of (owners.allowed_triggers ?? []).filter((t) => t.kind === 'invariant' && schema.functions.has(t.function))) {
    const rows = writes.get(a.function);
    if (rows.length) {
      errors.push('allowed_triggers (' + a.trigger + ' ON ' + a.table + '): kind invariant, but ' + a.function + ' writes '
        + [...new Set(rows.map(([t, col]) => t + '.' + col))].join(', ') + ': an invariant refuses and writes no row; name the kind of what it writes');
    }
  }
}

function checkCitations(owners, schema, ownersPath, errors) {
  for (const c of schema.comments) {
    if (/^--[^\s-]/.test(c.text)) errors.push(c.at + ': a line comment has no space after its --');
    for (const r of localRefs(c.text)) errors.push(c.at + ': a comment cites ' + r.token + ' (' + r.kind + '), which the repository does not hold: cite the ADR or the issue, or state the rule alone');
  }
  for (const m of schema.messages) {
    for (const r of localRefs(m.text)) errors.push(m.at + ': a raised message cites ' + r.token + ' (' + r.kind + '), which the repository does not hold: state the rule in words');
  }
  const walk = (value, path) => {
    if (typeof value === 'string') for (const r of localRefs(value)) errors.push(ownersPath + ' ' + path + ': cites ' + r.token + ' (' + r.kind + '), which the repository does not hold');
    else if (Array.isArray(value)) value.forEach((x, i) => walk(x, path + '[' + i + ']'));
    else if (value && typeof value === 'object') for (const [k, x] of Object.entries(value)) walk(x, path ? path + '.' + k : k);
  };
  walk(owners, '');
}

/** Every problem of an owner table against the schema read from the target files. */
export function checkOwners(owners, schema, ownersPath = 'db/init/owners.json') {
  const errors = [...schema.errors];
  for (const key of Object.keys(owners).filter((k) => !SECTIONS.has(k))) errors.push(ownersPath + ': ' + key + ' is no section of owners.json (' + [...SECTIONS].join(', ') + ')');
  checkTriggerForm(owners, errors);
  checkTriggers(owners, schema, errors);
  checkEntryPoints(owners, schema, errors);
  checkTables(owners, schema, errors);
  checkColumnWriters(owners, schema, errors);
  checkCitations(owners, schema, ownersPath, errors);
  return errors;
}

function main(args) {
  const root = repoFile();
  const ownersPath = args[0] ?? join(root, 'db', 'init', 'owners.json');
  const paths = args.length ? args.slice(1) : targetFiles(root).map((path) => join(root, path));
  const shown = relative(process.cwd(), ownersPath) || ownersPath;
  const schema = readSchema(paths, args.length ? process.cwd() : root);
  const errors = checkOwners(JSON.parse(readFileSync(ownersPath, 'utf8')), schema, shown);
  if (errors.length) {
    console.error(errors.join('\n') + '\n\ncheck-owners: ' + errors.length + ' problem(s)');
    return 1;
  }
  console.log('check-owners: ' + shown + ' in its form, and ' + paths.length + ' target file(s) held to it: '
    + schema.tables.size + ' tables with their writers, ' + schema.triggers.length + ' triggers with their kinds, '
    + schema.comments.length + ' comments citing nothing the repository lacks');
  return 0;
}

if (process.argv[1]?.endsWith('check-owners.mjs')) process.exitCode = main(process.argv.slice(2));
