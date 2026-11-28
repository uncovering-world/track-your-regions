/**
 * The planner hints a schema can hold (#2654): an OFFSET 0 fence, a plan_cache_mode setting
 * (SET on a function, in a body, or set_config()), an ON COMMIT work table and an ANALYZE.
 * Each one overrides the planner on a measurement of its own, so the snapshot's gate let one
 * pass only where a list named the object, the hint, its count and the measurement
 * (docs/research/2026-11-28-catalogue-target-model/run/sql-gate/hint-allowed.tsv). No domain
 * file holds a hint yet, so the repository holds no such list: a hint fails, and the slice that
 * needs one ports the list with its measured row. A hint is read in the parse trees, so a
 * comment or a string is never one; the SQL an EXECUTE builds is not read.
 */
/** A constant under any casts of it ('search_path'::text). */
const constantOf = (node) => (node?.TypeCast ? constantOf(node.TypeCast.arg) : node);

/** A zero, under any casts of it (OFFSET 0::bigint). */
const isZero = (node) => {
  const constant = constantOf(node)?.A_Const;
  return Boolean(constant?.ival) && !constant.ival.ival;
};

/** The setting a set_config() call names, by position or as setting_name, folded as PostgreSQL folds it. */
const settingName = (args) => {
  const named = args?.find((a) => a.NamedArgExpr?.name === 'setting_name')?.NamedArgExpr.arg;
  return constantOf(named ?? args?.[0])?.A_Const?.sval?.sval?.toLowerCase();
};
const onCommit = (into) => (into?.onCommit && into.onCommit !== 'ONCOMMIT_NOOP' ? 'ON COMMIT' : null);
const funcName = (call) => (call.funcname ?? []).map((part) => part.String.sval).join('.');

const HINTS = {
  SelectStmt: (v) => (isZero(v.limitOffset) ? 'OFFSET 0' : null),
  VariableSetStmt: (v) => (v.name?.toLowerCase() === 'plan_cache_mode' ? 'plan_cache_mode' : null),
  FuncCall: (v) => (/(^|\.)set_config$/.test(funcName(v)) && settingName(v.args) === 'plan_cache_mode' ? 'plan_cache_mode' : null),
  CreateStmt: (v) => (v.oncommit && v.oncommit !== 'ONCOMMIT_NOOP' ? 'ON COMMIT' : null),
  IntoClause: onCommit,
  // CREATE TABLE … AS keeps its INTO under the key into, which the walk never names IntoClause.
  CreateTableAsStmt: (v) => onCommit(v.into),
  VacuumStmt: (v) => (v.is_vacuumcmd ? null : 'ANALYZE'),
};

/** Every hint a parse tree holds, by name, in the order met. */
export function hintsIn(node, out = []) {
  if (Array.isArray(node)) {
    for (const item of node) hintsIn(item, out);
  } else if (node !== null && typeof node === 'object') {
    for (const [kind, value] of Object.entries(node)) {
      const hint = HINTS[kind]?.(value);
      if (hint) out.push(hint);
      hintsIn(value, out);
    }
  }
  return out;
}

const SETS_SEARCH_PATH = {
  VariableSetStmt: (v) => v.name?.toLowerCase() === 'search_path',
  FuncCall: (v) => /(^|\.)set_config$/.test(funcName(v)) && settingName(v.args) === 'search_path',
};

/** Whether a tree sets search_path, by SET or set_config(), which a domain file never does while it loads. */
export function setsSearchPath(node) {
  if (Array.isArray(node)) return node.some(setsSearchPath);
  if (node === null || typeof node !== 'object') return false;
  return Object.entries(node).some(([kind, value]) => SETS_SEARCH_PATH[kind]?.(value) || setsSearchPath(value));
}
