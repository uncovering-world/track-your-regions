import { parsePlPgSQLSync, parseSync } from './pg.mjs';

/**
 * Cognitive complexity and nesting of a function, after SonarSource's definition ("Cognitive
 * Complexity: a new way of measuring understandability", G. Ann Campbell, white paper v1.7, 2021),
 * applied to PL/pgSQL (libpg_query's PL/pgSQL tree) and to the SQL inside it and inside a
 * LANGUAGE sql body (the parse tree). Three kinds of increment, as in the paper:
 *   structural  +1 plus the nesting level, for a structure that breaks linear flow and then nests
 *               what it holds;
 *   flat        +1 for a further branch of a structure already counted, or a sequence of like
 *               boolean operators;
 *   nesting     a structure raises the level of what it holds by one; nothing else does.
 * Rule by rule (N is the nesting level at the structure; the function body is level 0):
 *   IF            structural; THEN, each ELSIF and ELSE at N+1, ELSIF and ELSE flat each.
 *   CASE          structural for the first WHEN arm, flat for each further arm, each arm at N+1;
 *                 the ELSE arm adds nothing (the paper's switch counts no default). The same for
 *                 an SQL CASE expression and for the WHEN clauses of a MERGE.
 *   loops         LOOP, WHILE, every FOR and FOREACH: structural, the body at N+1. An EXIT or
 *                 CONTINUE with a label is flat +1, an unlabelled one adds nothing.
 *   EXCEPTION     the handlers are the paper's catch: structural for the first, flat for each
 *                 further one, each at N+1; the protected body stays at N.
 *   AND / OR      flat +1 per sequence of like operators (a AND b AND c is one, a AND b OR c two);
 *                 NOT adds nothing and ends the sequence.
 *   subqueries    a subquery in an expression, a derived table in FROM and a LATERAL item (the
 *                 word written) are the paper's nested method: they raise the level of what they
 *                 hold and add nothing themselves. A CTE, a set operation and a join add nothing.
 * Nesting is the number of nesting structures on the deepest path: IF, CASE, a loop, an exception
 * handler, an SQL CASE expression, a subquery, a derived table, a LATERAL item.
 * Reading limits, stated rather than hidden: the SQL an EXECUTE builds, an implicit lateral (a
 * function in FROM without the word) and recursion are not read.
 */
export class Meter {
  constructor() {
    this.cog = 0;
    this.depth = 0;
    this.errors = [];
    this.transactionControl = false;
  }

  /** A nesting structure at level nest: the deepest path is at least nest + 1. */
  touch(nest) {
    this.depth = Math.max(this.depth, nest + 1);
  }

  /** A CASE-like structure of arms at level nest: structural for the first arm, flat for the rest. */
  arms(count, nest) {
    if (count) this.cog += 1 + nest + count - 1;
  }
}

export const unwrap = (node) => {
  const kind = Object.keys(node)[0];
  return [kind, node[kind]];
};

const LIKE_OPERATORS = new Set(['AND_EXPR', 'OR_EXPR']);

function boolExpr(m, v, nest, parentBool) {
  const op = LIKE_OPERATORS.has(v.boolop) ? v.boolop : null;
  if (op && parentBool !== op) m.cog += 1;
  for (const arg of v.args ?? []) walkSql(m, arg, nest, unwrap(arg)[0] === 'BoolExpr' ? op : null);
}

function caseExpr(m, v, nest) {
  m.touch(nest);
  m.arms((v.args ?? []).length, nest);
  if (v.arg) walkSql(m, v.arg, nest);
  walkSql(m, v.args ?? [], nest + 1);
  if (v.defresult) walkSql(m, v.defresult, nest + 1);
}

function subLink(m, v, nest) {
  m.touch(nest);
  if (v.testexpr) walkSql(m, v.testexpr, nest);
  walkSql(m, v.subselect, nest + 1);
}

function rangeSubselect(m, v, nest) {
  m.touch(nest);
  walkSql(m, v.subquery, nest + 1);
}

function rangeFunction(m, v, nest) {
  if (!v.lateral) {
    walkSql(m, v.functions, nest);
    return;
  }
  m.touch(nest);
  walkSql(m, v.functions, nest + 1);
}

function mergeStmt(m, v, nest) {
  const { mergeWhenClauses: clauses = [], ...rest } = v;
  m.touch(nest);
  m.arms(clauses.length, nest);
  walkSql(m, rest, nest);
  walkSql(m, clauses, nest + 1);
}

const SQL_NODES = {
  BoolExpr: boolExpr,
  CaseExpr: caseExpr,
  SubLink: subLink,
  RangeSubselect: rangeSubselect,
  RangeFunction: rangeFunction,
  MergeStmt: mergeStmt,
};

/** Walk an SQL parse tree at level nest; parentBool is the boolean operator whose sequence an argument continues. */
export function walkSql(m, node, nest, parentBool = null) {
  if (Array.isArray(node)) {
    for (const item of node) walkSql(m, item, nest, parentBool);
    return;
  }
  if (node === null || typeof node !== 'object') return;
  for (const [kind, value] of Object.entries(node)) {
    if (value === null || typeof value !== 'object') continue;
    const handler = SQL_NODES[kind];
    if (handler) handler(m, value, nest, parentBool);
    else walkSql(m, value, nest);
  }
}

/**
 * The SQL of a PL/pgSQL expression, as a statement the SQL parser reads: a bare expression is
 * selected, an assignment's target is cut off.
 */
export function exprText(expr) {
  const query = expr.query.trim();
  if (!expr.parseMode) return query;
  if (expr.parseMode === 2) return /^(SELECT|WITH|VALUES|TABLE)\b/i.test(query) ? query : 'SELECT ' + query;
  const at = assignmentAt(query);
  if (at < 0) return 'SELECT ' + query;
  // The target's subscripts are expressions too, metered with the value: a[CASE … END] := v.
  return 'SELECT ' + [query.slice(at).replace(/^:?=/, ''), ...subscriptsOf(query.slice(0, at))].join(', ');
}

/** Where a comment that opens at i ends, or -1 when none opens there. */
function commentEnd(text, i) {
  if (text.startsWith('--', i)) {
    const end = text.slice(i + 2).search(/[\r\n]/);
    return end < 0 ? text.length - 1 : i + 2 + end;
  }
  return text.startsWith('/*', i) ? blockCommentEnd(text, i) : -1;
}

/** Where a block comment that opens at i ends, its nested ones inside it (an unterminated one runs to the end). */
function blockCommentEnd(text, i) {
  let depth = 0;
  for (let j = i; j < text.length - 1; j += 1) {
    const pair = text[j] + text[j + 1];
    if (pair === '/*' || pair === '*/') {
      depth += pair === '/*' ? 1 : -1;
      j += 1;
      if (depth === 0) return j;
    }
  }
  return text.length - 1;
}

/**
 * Where a quoted run that opens at i ends: a string, a quoted identifier, a dollar-quoted string or
 * a comment (an unterminated one runs to the end), or -1 when none opens there. A doubled quote reads
 * as two runs.
 */
function quotedEnd(text, i) {
  const ch = text[i];
  const comment = commentEnd(text, i);
  if (comment >= 0) return comment;
  // A $ inside an identifier (a$b$c) opens nothing, and E'…' escapes a quote with a backslash.
  const inWord = (at) => /[\w$]/.test(text[at] ?? '');
  if (ch === "'" && /[Ee]/.test(text[i - 1] ?? '') && !inWord(i - 2)) {
    const end = /^'(?:[^'\\]|\\[\s\S])*'/.exec(text.slice(i))?.[0].length;
    return end ? i + end - 1 : text.length - 1;
  }
  if (ch === "'" || ch === '"') {
    const end = text.indexOf(ch, i + 1);
    return end < 0 ? text.length - 1 : end;
  }
  const tag = ch === '$' && !inWord(i - 1) ? /^\$(?:[A-Za-z_]\w*)?\$/.exec(text.slice(i))?.[0] : undefined;
  if (!tag) return -1;
  const end = text.indexOf(tag, i + tag.length);
  return end < 0 ? text.length - 1 : end + tag.length - 1;
}

/** The quoted run that opens at i as a part keeps it, a comment read as the space it is (so a line comment never swallows what follows); null when none opens there. */
function quotedRun(text, i) {
  const end = quotedEnd(text, i);
  if (end < 0) return null;
  return commentEnd(text, i) >= 0 ? ' ' : text.slice(i, end + 1);
}

/** The position a scan reads after i: past the quoted run that opens there, or the next character. */
const next = (text, i) => Math.max(quotedEnd(text, i), i) + 1;

/**
 * The expressions inside an assignment target's outermost brackets, a slice's bounds apart: brackets
 * nested inside one stay in it, and a :: cast or anything quoted splits nothing.
 */
function subscriptsOf(target) {
  const out = [];
  let depth = 0;
  let part = '';
  for (let i = 0; i < target.length; i = next(target, i)) {
    const run = quotedRun(target, i);
    if (run !== null) {
      if (depth >= 1) part += run;
      continue;
    }
    const ch = target[i];
    depth += (ch === '[') - (ch === ']');
    const bound = depth === 1 && ch === ':' && target[i - 1] !== ':' && target[i + 1] !== ':';
    if (bound || (ch === ']' && depth === 0)) out.push(part);
    if (bound || (ch === '[' && depth === 1)) part = '';
    else if (depth >= 1) part += ch;
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

/**
 * Where an assignment's := or = stands: the first one outside brackets and quotes, so an = in a
 * subscript (a[CASE WHEN x = 1 THEN 1 END] := 7) is not taken for it. -1 when there is none.
 */
function assignmentAt(query) {
  let depth = 0;
  for (let i = 0; i < query.length; i = next(query, i)) {
    if (quotedEnd(query, i) >= 0) continue;
    const ch = query[i];
    if ('[('.includes(ch)) depth += 1;
    else if ('])'.includes(ch)) depth -= 1;
    else if (depth === 0 && (ch === '=' || (ch === ':' && query[i + 1] === '='))) return i;
  }
  return -1;
}

/** Parse an SQL text, record a refusal on the meter, and hand the tree to onTree. */
function parseInto(m, text, what, onTree) {
  let tree;
  try {
    tree = parseSync(text);
  } catch (error) {
    m.errors.push(what + ' does not parse: ' + text.slice(0, 80).replace(/\s+/g, ' ') + ' (' + error.message + ')');
    return;
  }
  onTree(tree.stmts ?? []);
}

/** Meter a PL/pgSQL expression at level nest; m.trees collects its tree for the hint reading. */
function analyzeExpr(m, expr, nest) {
  if (!expr?.query) return;
  parseInto(m, exprText(expr), 'expression', (stmts) => {
    m.trees?.push(stmts);
    walkSql(m, stmts, nest);
  });
}

const NESTED_KEYS = new Set(['body', 'then_body', 'elsif_list', 'else_body', 'case_when_list', 'else_stmts', 'exceptions']);

/** Every PL/pgSQL expression a statement holds itself, not through the statements it nests. */
function exprsOf(node, out = []) {
  if (Array.isArray(node)) {
    for (const item of node) exprsOf(item, out);
  } else if (node !== null && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === 'PLpgSQL_expr') out.push(value);
      else if (!NESTED_KEYS.has(key)) exprsOf(value, out);
    }
  }
  return out;
}

const walkStmts = (m, list, nest) => {
  for (const stmt of list ?? []) walkStmt(m, stmt, nest);
};

const ownExprs = (m, b, nest) => {
  for (const expr of exprsOf(b)) analyzeExpr(m, expr, nest);
};

function ifStmt(m, b, nest) {
  m.touch(nest);
  m.cog += 1 + nest;
  ownExprs(m, b, nest);
  walkStmts(m, b.then_body, nest + 1);
  for (const arm of b.elsif_list ?? []) {
    m.cog += 1;
    analyzeExpr(m, arm.PLpgSQL_if_elsif.cond?.PLpgSQL_expr, nest);
    walkStmts(m, arm.PLpgSQL_if_elsif.stmts, nest + 1);
  }
  if (b.else_body) {
    m.cog += 1;
    walkStmts(m, b.else_body, nest + 1);
  }
}

function caseStmt(m, b, nest) {
  m.touch(nest);
  m.arms((b.case_when_list ?? []).length, nest);
  ownExprs(m, b, nest);
  for (const arm of b.case_when_list ?? []) {
    analyzeExpr(m, arm.PLpgSQL_case_when.expr?.PLpgSQL_expr, nest);
    walkStmts(m, arm.PLpgSQL_case_when.stmts, nest + 1);
  }
  walkStmts(m, b.else_stmts, nest + 1);
}

function loopStmt(m, b, nest) {
  m.touch(nest);
  m.cog += 1 + nest;
  ownExprs(m, b, nest);
  walkStmts(m, b.body, nest + 1);
}

function blockStmt(m, b, nest) {
  walkStmts(m, b.body, nest);
  const handlers = b.exceptions?.PLpgSQL_exception_block?.exc_list ?? [];
  if (handlers.length) m.touch(nest);
  m.arms(handlers.length, nest);
  for (const handler of handlers) walkStmts(m, handler.PLpgSQL_exception.action, nest + 1);
}

function exitStmt(m, b, nest) {
  if (b.label) m.cog += 1;
  ownExprs(m, b, nest);
}

const PL_STMTS = {
  PLpgSQL_stmt_if: ifStmt,
  PLpgSQL_stmt_case: caseStmt,
  PLpgSQL_stmt_block: blockStmt,
  PLpgSQL_stmt_exit: exitStmt,
  PLpgSQL_stmt_loop: loopStmt,
  PLpgSQL_stmt_while: loopStmt,
  PLpgSQL_stmt_fori: loopStmt,
  PLpgSQL_stmt_fors: loopStmt,
  PLpgSQL_stmt_forc: loopStmt,
  PLpgSQL_stmt_dynfors: loopStmt,
  PLpgSQL_stmt_foreach_a: loopStmt,
};

const DYNAMIC = new Set(['PLpgSQL_stmt_dynexecute', 'PLpgSQL_stmt_dynfors']);
const TRANSACTION_CONTROL = new Set(['PLpgSQL_stmt_commit', 'PLpgSQL_stmt_rollback']);

/**
 * The statement an EXECUTE runs when it is written out, a string constant or a format() template,
 * read into m.trees for the hint reading only: it is never metered, and a template that does not
 * parse is skipped (format's %I, %L and %s stand in as a name).
 */
function readTemplate(m, expr) {
  let value;
  try {
    value = parseSync(exprText(expr)).stmts?.[0]?.stmt?.SelectStmt?.targetList?.[0]?.ResTarget?.val;
  } catch {
    return;
  }
  const call = value?.FuncCall;
  const isFormat = call && (call.funcname ?? []).at(-1)?.String?.sval === 'format';
  const template = (isFormat ? call.args?.[0] : value)?.A_Const?.sval?.sval;
  if (template === undefined) return;
  try {
    m.trees?.push(parseSync(template.replace(/%(?:\d+\$)?-?(?:\d+|\*(?:\d+\$)?)?[ILs]/g, 'x')).stmts);
  } catch {
    // A template only its arguments complete is not read.
  }
}

function walkStmt(m, stmt, nest) {
  const [type, b] = unwrap(stmt);
  (PL_STMTS[type] ?? ownExprs)(m, b, nest);
  if (DYNAMIC.has(type) && b.query?.PLpgSQL_expr) readTemplate(m, b.query.PLpgSQL_expr);
  if (type === 'PLpgSQL_stmt_return_query' && b.dynquery?.PLpgSQL_expr) readTemplate(m, b.dynquery.PLpgSQL_expr);
  if (TRANSACTION_CONTROL.has(type)) m.transactionControl = true;
}

const PSEUDO_TYPES = new Set(['void', 'trigger', 'event_trigger', 'record']);
/** The types PL/pgSQL's compiler checks a variable for by name, kept as they are: a cursor's. */
const KEPT_TYPES = new Set(['refcursor']);
const PARAM_MODES = { FUNC_PARAM_OUT: 'OUT ', FUNC_PARAM_INOUT: 'INOUT ', FUNC_PARAM_VARIADIC: 'VARIADIC ' };
const typeNames = (t) => (t?.names ?? []).map((x) => x.String.sval).filter((x) => x !== 'pg_catalog').join('.');

function returnClause(st, table) {
  if (table.length) return ' RETURNS TABLE(' + table.join(', ') + ')';
  if (!st.returnType) return '';
  const name = typeNames(st.returnType);
  let type = PSEUDO_TYPES.has(name) ? name : 'text';
  if (st.returnType.arrayBounds) type = 'text[]';
  return ' RETURNS ' + (st.returnType.setof ? 'SETOF ' : '') + type;
}

/**
 * The function libpg_query is handed to read a PL/pgSQL body. It compiles the function and
 * refuses a type it cannot look up (a record[] result), so the body is read under a header of
 * the same shape (parameter names and modes, set-returning, table, trigger, void) with every
 * type but those pseudo-types and a refcursor, which FETCH, MOVE, OPEN and CLOSE ask for, replaced
 * by text.
 */
export function plpgsqlSource(st, body) {
  const table = [];
  const params = [];
  for (const p of (st.parameters ?? []).map((x) => x.FunctionParameter)) {
    const base = KEPT_TYPES.has(typeNames(p.argType)) ? typeNames(p.argType) : 'text';
    const type = base + (p.argType?.arrayBounds ? '[]' : '');
    if (p.mode === 'FUNC_PARAM_TABLE') table.push(quoted(p.name ?? 'column' + table.length) + ' ' + type);
    else params.push((PARAM_MODES[p.mode] ?? '') + (p.name ? quoted(p.name) + ' ' : '') + type);
  }
  let tag = '$gate_body$';
  while (body.includes(tag)) tag = tag.slice(0, -1) + '_$';
  return 'CREATE FUNCTION pg_temp.gate_fn(' + params.join(', ') + ')' + returnClause(st, table)
    + ' LANGUAGE plpgsql AS ' + tag + body + tag;
}

const quoted = (name) => '"' + name.replace(/"/g, '""') + '"';

/** Meter a PL/pgSQL body (the source plpgsqlSource() built). */
export function meterPlpgsql(m, source) {
  let parsed;
  try {
    parsed = parsePlPgSQLSync(source);
  } catch (error) {
    m.errors.push('PL/pgSQL does not parse: ' + error.message);
    return;
  }
  const fn = parsed.plpgsql_funcs?.[0]?.PLpgSQL_function;
  if (!fn) {
    m.errors.push('PL/pgSQL parse returned no function');
    return;
  }
  for (const datum of fn.datums ?? []) for (const expr of exprsOf(datum)) analyzeExpr(m, expr, 0);
  walkStmt(m, fn.action, 0);
}

/** Meter a LANGUAGE sql body: its quoted text, or the parsed BEGIN ATOMIC body when there is no text. */
export function meterSql(m, body, atomic) {
  if (body === undefined) {
    walkSql(m, atomic, 0);
    return;
  }
  parseInto(m, body, 'SQL body', (stmts) => {
    m.trees?.push(stmts);
    walkSql(m, stmts, 0);
  });
}
