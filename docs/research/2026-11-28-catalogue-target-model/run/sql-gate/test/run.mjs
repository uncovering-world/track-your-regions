// npm test: every limit refused one over and accepted at it, every counting rule at its stated value.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const gate = (args) => spawnSync('node', [join(root, 'sql-gate.mjs'), ...args], { cwd: root, encoding: 'utf8' });
let failed = 0;
const check = (label, ok, detail = '') => {
  console.log((ok ? 'ok   ' : 'FAIL ') + label + (ok ? '' : '  ' + detail));
  if (!ok) failed++;
};

// the limits: [file, expected exit, expected violation rules (exactly)]
const limits = [
  ['test/cognitive-at.sql', 0, []], ['test/cognitive-over.sql', 1, ['cognitive']],
  ['test/nesting-at.sql', 0, []], ['test/nesting-over.sql', 1, ['nesting']],
  ['test/lines-at.sql', 0, []], ['test/lines-over.sql', 1, ['lines']],
  ['test/include/driver-at.sql', 0, []], ['test/include/driver-over.sql', 1, ['cognitive']],
  ['test/parse-error.sql', 1, ['parse']], ['test/body-parse-error.sql', 1, ['parse']],
];
for (const [file, exit, rules] of limits) {
  const r = gate([file]);
  const got = r.stdout.split('\n').filter((l) => l && !l.startsWith('sql-gate:')).map((l) => { const c = l.split(/\s{2,}/); return c[1] === 'parse' ? 'parse' : c[2]; });
  check(file + (exit ? ' refused ' + rules.join(',') : ' accepted'), r.status === exit && JSON.stringify(got) === JSON.stringify(rules), 'exit ' + r.status + ' ' + r.stdout + r.stderr);
}
const inc = gate(['test/include/driver-over.sql']);
check('an included file is named in its violation', inc.stdout.includes('test/include/inc/over.sql:'), inc.stdout);

// file length: 800 code lines accepted whatever the comments and blanks, 801 refused
const dir = mkdtempSync(join(tmpdir(), 'sql-gate-'));
const big = (n, pad) => {
  const out = [];
  for (let i = 0; i < n; i++) { out.push('SELECT ' + i + ';'); if (pad && i % 5 === 0) out.push('', '-- a comment', '/* a', 'block */'); }
  return out.join('\n') + '\n';
};
writeFileSync(join(dir, 'file-at.sql'), big(800, true));
writeFileSync(join(dir, 'file-over.sql'), big(801, false));
mkdirSync(join(dir, 'inc'));
writeFileSync(join(dir, 'inc', 'big.sql'), big(801, false));
writeFileSync(join(dir, 'driver.sql'), '\\ir inc/big.sql\n');
const fa = gate([join(dir, 'file-at.sql')]);
check('800 code lines (and a thousand raw) accepted', fa.status === 0, fa.stdout);
const fo = gate([join(dir, 'file-over.sql')]);
check('801 code lines refused as file-lines', fo.status === 1 && /file-lines  801 > 800/.test(fo.stdout), fo.stdout);
const fd = gate([join(dir, 'driver.sql')]);
check('a file a driver includes is measured too', fd.status === 1 && fd.stdout.includes('big.sql') && /file-lines/.test(fd.stdout), fd.stdout);

// the counting rules: id -> [lines, cognitive, nesting, cognitive with --case-arms-once]
const expected = {
  m_empty: [3, 0, 0], m_if: [6, 1, 1], m_if_chain: [6, 3, 1], m_if_nested: [8, 3, 2],
  m_bool_same: [4, 2, 1], m_bool_mixed: [4, 3, 1], m_bool_groups: [4, 4, 1], m_bool_not: [4, 2, 1],
  m_loop_label: [9, 4, 2], m_loop_plain: [6, 1, 1], m_case_stmt: [8, 3, 1],
  m_exception: [6, 2, 1], m_exception_if: [6, 3, 2],
  m_sql_case: [3, 3, 1, 1], m_sql_case_nested: [6, 4, 2, 3],
  m_condition_subquery: [4, 2, 1], m_body_subquery: [6, 4, 3], m_lateral: [3, 1, 2],
  m_foreach_while: [11, 4, 2], m_assign: [5, 2, 1, 1], m_declared_default: [4, 2, 1, 1],
  m_sql_lang: [1, 3, 1, 2], m_sql_derived: [1, 1, 1], m_sql_lateral: [1, 1, 1], m_sql_cte: [2, 0, 0],
  m_comments: [5, 0, 0], m_estring: [3, 0, 0], m_after_estring: [3, 0, 0], m_trigger: [4, 1, 1],
  'm_overload(int4)': [1, 0, 0], 'm_overload(text)': [1, 0, 0], m_out: [3, 0, 0], m_table: [4, 1, 0],
  m_array_of_records: [3, 0, 0],
};
const table = (flags) => {
  const r = gate(['--report', ...flags, 'test/metrics.sql']);
  const m = new Map();
  for (const l of r.stdout.split('\n').slice(1)) {
    const c = l.split('\t');
    if (c.length >= 7 && !l.startsWith('#file')) m.set(c[1], c.slice(3, 6).map(Number));
  }
  return { m, status: r.status, err: r.stderr };
};
const plain = table([]), once = table(['--case-arms-once']);
check('--report exits 0 and parses the whole metrics file', plain.status === 0 && plain.err === '', plain.err);
for (const [id, [lines, cog, nest, cogOnce]] of Object.entries(expected)) {
  const got = plain.m.get(id);
  check(id + ' lines ' + lines + ' cognitive ' + cog + ' nesting ' + nest, JSON.stringify(got) === JSON.stringify([lines, cog, nest]), JSON.stringify(got));
  const want = cogOnce ?? cog;
  check(id + ' --case-arms-once cognitive ' + want, once.m.get(id)?.[1] === want, String(once.m.get(id)?.[1]));
}
check('a DO block is measured as a function', [...plain.m.keys()].some((k) => /^\(DO@\d+\)$/.test(k)));
check('--case-arms-once never changes nesting', [...plain.m].every(([k, v]) => once.m.get(k)?.[2] === v[2]));
const arms = gate(['--report', 'test/case-arms.sql']), armsOnce = gate(['--report', '--case-arms-once', 'test/case-arms.sql']);
check('five CASE arms: 5 by default, 1 with --case-arms-once', arms.stdout.includes('\t5\t1\t') && armsOnce.stdout.includes('\t1\t1\t'), arms.stdout + armsOnce.stdout);
check('an unknown option is refused', gate(['--nope', 'test/metrics.sql']).status === 2);
const js = JSON.parse(gate(['--json', 'test/cognitive-over.sql']).stdout);
check('--json carries the violation', js.violations.length === 1 && js.violations[0].rule === 'cognitive');

// a suite is a psql script: only its CREATE FUNCTION and DO statements are parsed, the schema's rules apply to them and to its files
const sAt = gate(['test/include/driver-at.sql', '--suite', 'test/suite-at.sql']);
check('a psql script with variables, \\gset and \\if is accepted as a suite', sAt.status === 0 && /suite: 2 functions in 1 files, 0 violations/.test(sAt.stdout), sAt.stdout + sAt.stderr);
const sNo = gate(['test/suite-at.sql']);
check('the same script read as schema is a parse error', sNo.status === 1 && /parse/.test(sNo.stdout), sNo.stdout);
const sOver = gate(['test/include/driver-at.sql', '--suite', 'test/suite-over.sql']);
check('a suite helper over a limit is refused, and named under the suite', sOver.status === 1 && /suite-over\.sql:\d+  cognitive_16  cognitive  16 > 15/.test(sOver.stdout) && /suite: 3 functions in 1 files, 1 violations/.test(sOver.stdout), sOver.stdout);
const sInc = gate(['test/include/driver-at.sql', '--suite', 'test/suite-inc.sql']);
check('a file a suite driver includes is measured and counted with the suite', sInc.status === 1 && sInc.stdout.includes('test/include/inc/over.sql:') && /suite: \d+ functions in 2 files/.test(sInc.stdout), sInc.stdout);
const sFile = mkdtempSync(join(tmpdir(), 'sql-gate-suite-'));
writeFileSync(join(sFile, 'suite-big.sql'), big(801, false));
const sBig = gate(['test/include/driver-at.sql', '--suite', join(sFile, 'suite-big.sql')]);
check('a suite file of 801 code lines is refused as file-lines', sBig.status === 1 && /file-lines  801 > 800/.test(sBig.stdout), sBig.stdout);
check('--suite with no file is refused', gate(['test/include/driver-at.sql', '--suite']).status === 2);

// planner hints (R16-15): an OFFSET 0, a plan_cache_mode setting and an ON COMMIT work table pass only when the allowlist lists them
const hintRun = (schema, list, env = {}, extra = []) => spawnSync('node', [join(root, 'sql-gate.mjs'), '--hints=test/hints/' + list, ...extra, 'test/hints/' + schema],
  { cwd: root, encoding: 'utf8', env: { ...process.env, HINTS_PENDING: '', ...env } });
const hintRules = (r) => r.stdout.split('\n').filter((l) => l && !l.startsWith('sql-gate:')).map((l) => l.split(/\s{2,}/)[2]).sort();
const hintObjects = (r) => r.stdout.split('\n').filter((l) => l && !l.startsWith('sql-gate:')).map((l) => l.split(/\s{2,}/)[1]).sort();
const hintCase = (label, schema, list, status, rules, env, objects) => {
  const r = hintRun(schema, list, env);
  const okObjects = !objects || JSON.stringify(hintObjects(r)) === JSON.stringify([...objects].sort());
  check(label, r.status === status && JSON.stringify(hintRules(r)) === JSON.stringify([...rules].sort()) && okObjects, 'exit ' + r.status + '\n' + r.stdout + r.stderr);
};
hintCase('every hint listed with its count is accepted (function, SET and set_config, work table, EXECUTE template, overload, view, table)', 'hints.sql', 'allow-ok.tsv', 0, []);
hintCase('an unlisted hint is refused and names its object', 'hints.sql', 'allow-unlisted.tsv', 1, ['hint-unlisted'], {}, ['fenced']);
hintCase('every hint refused when the allowlist is empty', 'hints.sql', 'allow-empty.tsv', 1, Array(9).fill('hint-unlisted'));
hintCase('a hint beyond its listed count is refused (a third where two are listed)', 'hints.sql', 'allow-count.tsv', 1, ['hint-count'], {}, ['two_fences']);
hintCase('a row that lists more than the object holds is stale', 'hints.sql', 'allow-stale-count.tsv', 1, ['hint-stale'], {}, ['two_fences']);
hintCase('a row for an object that no longer exists is stale', 'hints.sql', 'allow-stale-object.tsv', 1, ['hint-stale'], {}, ['dropped_fn']);
hintCase('a row for a hint the object no longer holds is stale', 'hints.sql', 'allow-stale-hint.tsv', 1, ['hint-stale'], {}, ['work_table']);
hintCase('a hint in a comment, a string or a comment-on text is not a hint, nor are OFFSET 10, OFFSET 05, set_config and ANALYZE in a message', 'hints-text.sql', 'allow-empty.tsv', 0, []);
hintCase('a row with no reason is refused', 'hints.sql', 'allow-no-reason.tsv', 1, ['hint-allowlist']);
hintCase('a row with no measurement is refused', 'hints.sql', 'allow-no-measurement.tsv', 1, ['hint-allowlist']);
hintCase('a measurement that is no file is refused', 'hints.sql', 'allow-measurement-gone.tsv', 1, ['hint-allowlist']);
hintCase('a measurement that does not name its object is refused', 'hints.sql', 'allow-measurement-unnamed.tsv', 1, ['hint-allowlist']);
hintCase('a measurement that does not name its object passes when the reason names its section', 'hints.sql', 'allow-measurement-section.tsv', 0, []);
hintCase('an ANALYZE a function runs, in its code or an EXECUTE template, is a hint', 'hints-analyze.sql', 'allow-empty.tsv', 1, ['hint-unlisted'], {}, ['analyzed']);
hintCase('an ANALYZE listed with its count is accepted', 'hints-analyze.sql', 'allow-analyze-ok.tsv', 0, []);
hintCase('"-" as the measurement is refused unless HINTS_PENDING=1', 'hints.sql', 'allow-dash.tsv', 1, ['hint-allowlist']);
hintCase('"-" as the measurement is accepted under HINTS_PENDING=1', 'hints.sql', 'allow-dash.tsv', 0, [], { HINTS_PENDING: '1' });
hintCase('the pending reason is refused (9 rows, reason and measurement) unless HINTS_PENDING=1', 'hints.sql', 'allow-pending.tsv', 1, Array(18).fill('hint-allowlist'));
hintCase('the pending reason and "-" are accepted under HINTS_PENDING=1', 'hints.sql', 'allow-pending.tsv', 0, [], { HINTS_PENDING: '1' });
hintCase('a row listed twice is refused', 'hints.sql', 'allow-duplicate.tsv', 1, ['hint-allowlist']);
hintCase('a hint kind the gate does not know is refused', 'hints.sql', 'allow-unknown-hint.tsv', 1, ['hint-allowlist']);
hintCase('a count of 0 is refused', 'hints.sql', 'allow-zero.tsv', 1, ['hint-allowlist', 'hint-unlisted']);
hintCase('a wrong header is refused', 'hints.sql', 'allow-header.tsv', 1, ['hint-allowlist', 'hint-allowlist'].concat(Array(9).fill('hint-unlisted')));
hintCase('a row with the wrong number of columns is refused', 'hints.sql', 'allow-columns.tsv', 1, ['hint-allowlist']);
hintCase('a missing allowlist is refused', 'hints.sql', 'no-such-file.tsv', 1, ['hint-allowlist'].concat(Array(9).fill('hint-unlisted')));
const noList = gate(['test/hints/hints.sql']);
check('without --hints the hints are not read', noList.status === 0, noList.stdout);
const suiteHint = spawnSync('node', [join(root, 'sql-gate.mjs'), '--hints=test/hints/allow-empty.tsv', 'test/hints/hints-text.sql', '--suite', 'test/hints/suite-hints.sql'], { cwd: root, encoding: 'utf8', env: { ...process.env, HINTS_PENDING: '' } });
check('a fence in the suite is not the schema\'s hint', suiteHint.status === 0, suiteHint.stdout);
const hr = spawnSync('node', [join(root, 'sql-gate.mjs'), '--hint-report', 'test/hints/hints.sql'], { cwd: root, encoding: 'utf8' });
check('--hint-report counts the kinds and the plan_cache_mode values', hr.status === 0 && /^# offset0\t7$/m.test(hr.stdout) && /^# on_commit\t2$/m.test(hr.stdout) && /^# plan_cache_mode\t2\tforce_custom_plan 2$/m.test(hr.stdout), hr.stdout);
check('--hint-report names an overload by its signature', /^overloaded\(int4\)\toffset0\t1\t/m.test(hr.stdout) && /^overloaded\(text\)\toffset0\t1\t/m.test(hr.stdout), hr.stdout);
check('--hints with no file is refused', gate(['--hints=', 'test/hints/hints.sql']).status === 2);

console.log(failed ? failed + ' FAILED' : 'sql-gate tests passed');
process.exit(failed ? 1 : 0);
