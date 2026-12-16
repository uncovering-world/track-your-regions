import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { classProblem, LIMITS, measure } from './sql-gate.mjs';
import { domainFiles, targetMigrations } from './sql-gate/targets.mjs';
import { repoFile } from './repo-root.mjs';

/** The SQL gate (#2654): every limit refused one over and accepted at it, every counting rule at its stated value. */
const fixture = (name) => repoFile('scripts', 'sql-gate', 'fixtures', name);
const rulesOf = (paths) => {
  const r = measure(paths.map(fixture), { base: repoFile('scripts', 'sql-gate', 'fixtures') });
  return [...r.violations.map((v) => v.rule), ...r.errors.map(() => 'parse')];
};
const scratch = () => mkdtempSync(join(tmpdir(), 'sql-gate-'));
const sqlFile = (dir, name, text) => {
  writeFileSync(join(dir, name), text);
  return join(dir, name);
};
const classed = (letter, evidence = 'a fixture of the gate, measured by its spec') => '-- Class (' + letter + '): ' + evidence + '\n';
const fn = (name, body = 'SELECT 1') => 'CREATE FUNCTION ' + name + '() RETURNS int LANGUAGE sql AS $$ ' + body + ' $$;\n';

describe('the limits', () => {
  it.each([
    ['cognitive-at.sql', []], ['cognitive-over.sql', ['cognitive']],
    ['nesting-at.sql', []], ['nesting-over.sql', ['nesting']],
    ['lines-at.sql', []], ['lines-over.sql', ['lines']],
    ['parse-error.sql', ['parse']], ['body-parse-error.sql', ['parse']],
  ])('%s: %j', (file, rules) => {
    expect(rulesOf([file]).filter((rule) => rule !== 'class')).toEqual(rules);
  });

  it('refuses a transaction statement in a domain file, and leaves a migration its own', () => {
    const dir = scratch();
    mkdirSync(join(dir, 'migrations'));
    const text = 'BEGIN;\nCREATE TABLE IF NOT EXISTS t (id int);\nCOMMIT;\n';
    const r = measure([sqlFile(dir, '10-domain.sql', text), sqlFile(join(dir, 'migrations'), '269-x.sql', text)], { base: dir });
    expect(r.violations.map((v) => [v.file, v.line, v.rule])).toEqual([['10-domain.sql', 1, 'transaction'], ['10-domain.sql', 3, 'transaction']]);
    const block = 'DO $$ BEGIN PERFORM 1; END $$;\nDO $$ BEGIN IF true THEN COMMIT; END IF; END $$;\nDO $$ BEGIN ROLLBACK; END $$;\n';
    const r2 = measure([sqlFile(dir, '11-domain.sql', block), sqlFile(join(dir, 'migrations'), '270-x.sql', block)], { base: dir });
    expect(r2.violations.filter((v) => v.rule === 'transaction').map((v) => [v.file, v.line])).toEqual([['11-domain.sql', 2], ['11-domain.sql', 3]]);
  });

  it('reports a parse error on its line past multibyte characters', () => {
    const r = measure([sqlFile(scratch(), 'p.sql', '-- ' + 'é'.repeat(100) + '\nCREATE TABEL t (id int);\n')]);
    expect(r.errors.map((e) => e.line)).toEqual([2]);
    const astral = measure([sqlFile(scratch(), 'p.sql', '-- ' + '😀'.repeat(60) + '\n'.repeat(31) + 'CREATE TABEL t (id int);\n')]);
    expect(astral.errors.map((e) => e.line)).toEqual([32]);
    expect(measure([sqlFile(scratch(), 'p.sql', 'SELECT 1;\nfoo;\n')]).errors.map((e) => e.line)).toEqual([2]);
    expect(measure([sqlFile(scratch(), 'p.sql', 'foo;\n')]).errors.map((e) => e.line)).toEqual([1]);
  });

  it('refuses SET search_path in a domain file, and leaves a function\'s own and a migration\'s', () => {
    const dir = scratch();
    mkdirSync(join(dir, 'migrations'));
    const text = 'SET search_path = workbench, public;\n-- Class (c): one statement, a fixture of the search_path rule.\nCREATE FUNCTION f() RETURNS int LANGUAGE sql SET search_path = public AS $$ SELECT 1 $$;\n'
      + "SELECT pg_catalog.set_config('search_path', 'workbench, public', false);\nSELECT set_config(setting_name => 'SEARCH_PATH', new_value => 'x', is_local => true);\n"
      + "DO $$ BEGIN PERFORM set_config('search_path'::text, 'workbench, public', false); END $$;\nDO $$ BEGIN SET search_path = workbench; END $$;\n"
      + 'SET "SEARCH_PATH" = workbench;\n'
      + "-- Class (b): sets a session's path, which runs when it is called, not at load.\nCREATE FUNCTION g() RETURNS void LANGUAGE plpgsql AS $$ BEGIN SET search_path = workbench; END $$;\n"
      + 'ALTER FUNCTION f() SET search_path TO public;\n';
    const r = measure([sqlFile(dir, '10-domain.sql', text), sqlFile(join(dir, 'migrations'), '269-x.sql', text)], { base: dir });
    expect(r.errors).toEqual([]);
    expect(r.violations.map((v) => [v.file, v.line, v.rule])).toEqual([['10-domain.sql', 1, 'search_path'], ['10-domain.sql', 4, 'search_path'], ['10-domain.sql', 5, 'search_path'], ['10-domain.sql', 6, 'search_path'], ['10-domain.sql', 7, 'search_path'], ['10-domain.sql', 8, 'search_path']]);
  });

  it('refuses a new enum value in a domain file, and leaves a migration its own', () => {
    const dir = scratch();
    mkdirSync(join(dir, 'migrations'));
    const text = "CREATE TYPE IF NOT EXISTS st AS ENUM ('a');\nALTER TYPE st ADD VALUE IF NOT EXISTS 'b';\nALTER TYPE st RENAME VALUE 'a' TO 'c';\n"
      + "ALTER TYPE st ADD VALUE IF NOT EXISTS '';\nALTER TYPE st RENAME VALUE '' TO 'd';\n";
    const r = measure([sqlFile(dir, '10-domain.sql', text.replace('IF NOT EXISTS st', 'st')), sqlFile(join(dir, 'migrations'), '269-x.sql', text.replace('IF NOT EXISTS st', 'st'))], { base: dir });
    expect(r.errors).toEqual([]);
    expect(r.violations.map((v) => [v.file, v.line, v.rule])).toEqual([['10-domain.sql', 2, 'transaction'], ['10-domain.sql', 4, 'transaction']]);
  });

  it('accepts 800 code lines of a file whatever its comments and blanks, and refuses 801', () => {
    const dir = scratch();
    const big = (n, pad) => Array.from({ length: n }, (_, i) => 'SELECT ' + i + ';' + (pad && i % 5 === 0 ? '\n\n-- a comment\n/* a\nblock */' : '')).join('\n') + '\n';
    const at = measure([sqlFile(dir, 'at.sql', big(LIMITS.fileLines, true))]);
    expect(at.errors).toEqual([]);
    expect(at.violations).toEqual([]);
    expect(measure([sqlFile(dir, 'over-parses.sql', big(LIMITS.fileLines + 1, false))]).errors).toEqual([]);
    expect(measure([sqlFile(dir, 'over.sql', big(LIMITS.fileLines + 1, false))]).violations)
      .toMatchObject([{ rule: 'file-lines', value: 801, limit: 800 }]);
  });
});

describe('the counting rules', () => {
  // id -> [lines, cognitive, nesting]
  const expected = {
    m_empty: [3, 0, 0], m_if: [6, 1, 1], m_if_chain: [6, 3, 1], m_if_nested: [8, 3, 2],
    m_bool_same: [4, 2, 1], m_bool_mixed: [4, 3, 1], m_bool_groups: [4, 4, 1], m_bool_not: [4, 2, 1],
    m_loop_label: [9, 4, 2], m_loop_plain: [6, 1, 1], m_case_stmt: [8, 3, 1],
    m_exception: [6, 2, 1], m_exception_if: [6, 3, 2],
    m_sql_case: [3, 3, 1], m_sql_case_nested: [6, 4, 2],
    m_condition_subquery: [4, 2, 1], m_body_subquery: [6, 4, 3], m_lateral: [3, 1, 2],
    m_foreach_while: [11, 4, 2], m_assign: [5, 2, 1], m_declared_default: [4, 2, 1],
    m_sql_lang: [1, 3, 1], m_sql_derived: [1, 1, 1], m_sql_lateral: [1, 1, 1], m_sql_cte: [2, 0, 0],
    m_comments: [5, 0, 0], m_estring: [3, 0, 0], m_after_estring: [3, 0, 0], m_trigger: [4, 1, 1],
    'm_overload(int4)': [1, 0, 0], 'm_overload(text)': [1, 0, 0], m_out: [3, 0, 0], m_table: [4, 1, 0],
    m_array_of_records: [3, 0, 0],
  };
  const metrics = measure([fixture('metrics.sql')]);
  const got = new Map(metrics.functions.map((f) => [f.id, [f.lines, f.cognitive, f.nesting]]));

  it('reads the whole metrics file', () => {
    expect(metrics.errors).toEqual([]);
  });

  it.each(Object.entries(expected))('%s: lines, cognitive, nesting %j', (id, values) => {
    expect(got.get(id)).toEqual(values);
  });

  it('measures a DO block as a function, and asks it no class', () => {
    const block = metrics.functions.find((f) => /^\(DO@\d+\)$/.test(f.name));
    expect(block).toBeDefined();
    expect(metrics.violations.filter((v) => v.function === block.id)).toEqual([]);
  });

  it('counts five CASE arms as 5', () => {
    expect(measure([fixture('case-arms.sql')]).functions).toMatchObject([{ name: 'arms_5', cognitive: 5, nesting: 1 }]);
  });
});

describe('the bodies the meter reads', () => {
  const read = (text) => measure([sqlFile(scratch(), 'b.sql', classed('c') + text)]);

  it('meters a SQL-standard body with no LANGUAGE, and counts its body lines from RETURN', () => {
    const arms = Array.from({ length: 16 }, (_, i) => 'WHEN a = ' + i + ' THEN ' + i).join('\n');
    const r = read('CREATE FUNCTION f(a int)\nRETURNS int\nIMMUTABLE\nRETURN CASE\n' + arms + '\nEND;\n');
    expect(r.errors).toEqual([]);
    expect(r.functions[0]).toMatchObject({ language: 'sql', cognitive: 16, lines: 18 });
  });

  it('nests a MERGE\'s arms as it nests a CASE\'s', () => {
    const fn = (body) => read('CREATE FUNCTION f(x int) RETURNS void LANGUAGE sql AS $$ ' + body + ' $$;\n').functions[0];
    const merge = fn('MERGE INTO t USING s ON t.id = s.id WHEN MATCHED THEN UPDATE SET v = 1 WHEN NOT MATCHED THEN INSERT VALUES (1)');
    const kase = fn('SELECT CASE WHEN x = 1 THEN 1 WHEN x = 2 THEN 2 END');
    expect(merge.nesting).toBe(kase.nesting);
    expect(merge.nesting).toBeGreaterThan(0);
  });

  it('reads a body that fetches from a refcursor parameter', () => {
    const r = read('CREATE FUNCTION f(c refcursor, cs refcursor[]) RETURNS int LANGUAGE plpgsql AS $$ DECLARE x int; BEGIN FETCH NEXT FROM c INTO x; CLOSE c; RETURN x; END $$;\n');
    expect(r.errors).toEqual([]);
  });

  it('meters an assignment target\'s subscript as it meters the value', () => {
    const fnWith = (stmt) => read("CREATE FUNCTION f(flag boolean) RETURNS int[] LANGUAGE plpgsql AS $$ DECLARE a int[] := '{0,0}'; x int; BEGIN " + stmt + ' RETURN a; END $$;\n');
    const inSubscript = fnWith('a[CASE WHEN flag = true THEN 1 ELSE 2 END] := 7;');
    const inValue = fnWith('x := CASE WHEN flag = true THEN 1 ELSE 2 END;');
    expect(inSubscript.errors).toEqual([]);
    expect(inSubscript.functions[0].cognitive).toBeGreaterThan(0);
    expect(inSubscript.functions[0]).toMatchObject({ cognitive: inValue.functions[0].cognitive, nesting: inValue.functions[0].nesting });
    expect(fnWith('a[1:2] := ARRAY[CASE WHEN flag THEN 1 END, 2];').errors).toEqual([]);
    const nested = fnWith('a[CASE WHEN flag THEN (ARRAY[1, 2])[1] ELSE 1 END] := 7;');
    expect(nested.errors).toEqual([]);
    expect(nested.functions[0]).toMatchObject({ cognitive: inValue.functions[0].cognitive, nesting: inValue.functions[0].nesting });
    const sliced = fnWith("a[CASE WHEN flag THEN 1 END : '2'::int] := '{7}';");
    expect(sliced.errors).toEqual([]);
    expect(sliced.functions[0].cognitive).toBe(inValue.functions[0].cognitive);
    const words = read('CREATE FUNCTION f() RETURNS int LANGUAGE plpgsql AS $f$ DECLARE a$b$c int; BEGIN a$b$c := 1; RETURN a$b$c; END $f$;\n');
    expect(words.errors).toEqual([]);
    const escaped = fnWith("a[CASE WHEN E'\\']' = ']' THEN 1 ELSE 2 END] := 7;");
    expect(escaped.errors).toEqual([]);
    expect(escaped.functions[0]).toMatchObject({ cognitive: inValue.functions[0].cognitive, nesting: inValue.functions[0].nesting });
    expect(fnWith('a /* index = one */ [1] := 7; a[1] -- = x\n := 8; a /* outer /* inner */ = ignored */ [1] := 9;').errors).toEqual([]);
    expect(fnWith('a[1] -- = x\r := 8;').errors).toEqual([]);
    const returned = fnWith("a[1 -- the first\r : CASE WHEN flag THEN 2 ELSE 1 END] := '{7,8}';");
    expect(returned.errors).toEqual([]);
    expect(returned.functions[0].cognitive).toBe(inValue.functions[0].cognitive);
    const commented = fnWith("a[1 -- the first\n : CASE WHEN flag THEN 2 ELSE 1 END] := '{7,8}';");
    expect(commented.errors).toEqual([]);
    expect(commented.functions[0].cognitive).toBe(inValue.functions[0].cognitive);
    const dollar = fnWith("a[CASE WHEN $q$]$q$ = ']' THEN 1 ELSE 2 END] := 7;");
    expect(dollar.errors).toEqual([]);
    expect(dollar.functions[0]).toMatchObject({ cognitive: inValue.functions[0].cognitive, nesting: inValue.functions[0].nesting });
  });

  it('reads an assignment whose subscript holds an =, a body holding the gate\'s own tag, and a quoted table column', () => {
    expect(read("CREATE FUNCTION f(flag boolean) RETURNS int[] LANGUAGE plpgsql AS $$ DECLARE a int[] := '{0,0}'; BEGIN a[CASE WHEN flag = true THEN 1 ELSE 2 END] := 7; RETURN a; END $$;\n").errors).toEqual([]);
    expect(read("CREATE FUNCTION f() RETURNS text LANGUAGE plpgsql AS $$ BEGIN RETURN '$gate_body$'; END $$;\n").errors).toEqual([]);
    expect(read('CREATE FUNCTION f() RETURNS TABLE ("select" int) LANGUAGE plpgsql AS $$ BEGIN RETURN QUERY SELECT 1; END $$;\n').errors).toEqual([]);
  });
});

describe('the class a function states', () => {
  it.each([
    ['Class (b): the derived count a trigger keeps on every write', null],
    ['class (E) reads the placement in one statement', null],
    ['what it does, with no class', /states no class/],
    ['Class (f): a sixth reason nobody agreed', /class \(f\) is none of \(a\) to \(e\)/],
    ['Class (a): refuses a write\nClass (c): and is set-based', /more than one class: \(a\), \(c\)/],
    ['what it does, and why a class (a word in a sentence) is not one', /states no class/],
    ['Class (c):', /class \(c\) gives no evidence/],
    ['the derived count\n * Class (b): kept by the visit trigger on every write', null],
    ['-- the derived count. Class (b): kept by the visit trigger', /states no class/],
    ['Class (c):\n *\n *\n *', /class \(c\) gives no evidence/],
    ['Class (c):\nClass (c):\nClass (c):', /class \(c\) gives no evidence/],
    ['Class (c): one statement over\n * every row of the table', null],
  ])('%s', (comment, problem) => {
    if (problem === null) expect(classProblem(comment)).toBeNull();
    else expect(classProblem(comment)).toMatch(problem);
  });

  it('reads the comment block directly above the function, and no comment further up', () => {
    const dir = scratch();
    const file = sqlFile(dir, 'classes.sql', [
      classed('b') + fn('kept'),
      classed('c') + '\n' + fn('apart'),
      '-- what it does\n' + classed('a', 'refuses a move the curation states do not list') + fn('two_lines'),
      fn('bare'),
    ].join('\n'));
    expect(measure([file]).violations.map((v) => v.function + ' ' + v.rule)).toEqual(['apart class', 'bare class']);
  });
});

describe('the planner hints', () => {
  const hints = (file) => {
    const r = measure([fixture(file)]);
    expect(r.errors).toEqual([]);
    return r.violations.filter((v) => v.rule === 'hint').map((v) => v.function + ' ' + v.detail.split(' overrides')[0]);
  };
  const hintsOf = (text) => {
    const r = measure([sqlFile(scratch(), 'h.sql', text)]);
    expect(r.errors).toEqual([]);
    return r.violations.filter((v) => v.rule === 'hint').map((v) => v.detail.split(' overrides')[0]);
  };

  it('reads a named or upper-case set_config, ON COMMIT on CREATE TABLE AS, and a positional format() template', () => {
    expect(hintsOf("SELECT set_config(setting_name => 'plan_cache_mode', new_value => 'force_custom_plan', is_local => true);\n")).toEqual(['plan_cache_mode']);
    expect(hintsOf("SELECT pg_catalog.set_config('PLAN_CACHE_MODE', 'force_custom_plan', true);\n")).toEqual(['plan_cache_mode']);
    expect(hintsOf("SELECT set_config('plan_cache_mode'::text, 'force_custom_plan', true);\n")).toEqual(['plan_cache_mode']);
    expect(hintsOf('SET "PLAN_CACHE_MODE" = force_custom_plan;\n')).toEqual(['plan_cache_mode']);
    expect(hintsOf('CREATE TEMP TABLE work ON COMMIT DROP AS SELECT 1;\n')).toEqual(['ON COMMIT']);
    expect(hintsOf(classed('c') + "CREATE FUNCTION f(tab text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN EXECUTE format('SELECT 1 FROM %1$I OFFSET 0', tab); END $$;\n"))
      .toEqual(['OFFSET 0']);
    expect(hintsOf(classed('c') + "CREATE FUNCTION f() RETURNS SETOF int LANGUAGE plpgsql AS $$ BEGIN RETURN QUERY EXECUTE 'SELECT 1 OFFSET 0'; END $$;\n"))
      .toEqual(['OFFSET 0']);
    expect(hintsOf('CREATE VIEW v AS SELECT * FROM (SELECT 1 OFFSET (0::bigint)) s;\n')).toEqual(['OFFSET 0']);
    expect(hintsOf('CREATE VIEW v AS SELECT * FROM (SELECT 1 OFFSET (1::bigint)) s;\n')).toEqual([]);
  });

  it('refuses every hint, in a function, a view and a table, and in the statement an EXECUTE writes out', () => {
    expect(hints('hints.sql')).toEqual([
      'two_fences OFFSET 0 x2', 'two_fences plan_cache_mode', 'config_in_body plan_cache_mode', 'work_table ON COMMIT',
      'dynamic_fence OFFSET 0 x2', 'overloaded(int4) OFFSET 0', 'overloaded(text) OFFSET 0', 'fenced OFFSET 0', 'top_work ON COMMIT',
    ]);
    expect(hints('hints-analyze.sql')).toEqual(['analyzed ANALYZE x2']);
  });

  it('reads no hint in a comment, a string, a message or an OFFSET that is not 0', () => {
    expect(hints('hints-text.sql')).toEqual([]);
  });
});

describe('the files the gate reads', () => {
  it('leaves the legacy schema out by name, and reads every migration', () => {
    const root = scratch();
    mkdirSync(join(root, 'db', 'init'), { recursive: true });
    mkdirSync(join(root, 'db', 'migrations'), { recursive: true });
    // Fixed inputs, so the spec holds the stated scope rather than whatever the constants say.
    for (const name of ['01-schema.sql', '10-world-heritage.sql', '11-time.sql', 'owners.json']) writeFileSync(join(root, 'db', 'init', name), '');
    for (const n of [326, 327]) writeFileSync(join(root, 'db', 'migrations', n + '-x.sql'), '');
    for (const name of ['README.md', 'BASELINE']) writeFileSync(join(root, 'db', 'migrations', name), '');
    expect(domainFiles(root)).toEqual(['db/init/10-world-heritage.sql', 'db/init/11-time.sql']);
    expect(targetMigrations(root)).toEqual(['db/migrations/326-x.sql', 'db/migrations/327-x.sql']);
  });
});

describe('the command', () => {
  const gate = (args) => spawnSync('node', [repoFile('scripts', 'sql-gate.mjs'), ...args], { encoding: 'utf8' });

  it('exits 1 on a violation and names it, and 0 on a clean file', () => {
    const over = gate([fixture('cognitive-over.sql')]);
    expect(over.status).toBe(1);
    expect(over.stdout).toMatch(/cognitive-over\.sql:3 {2}cognitive_16 {2}cognitive {2}16 > 15/);
    expect(gate([fixture('cognitive-at.sql')]).status).toBe(0);
  });

  it('refuses an option it does not know', () => {
    expect(gate(['--nope', fixture('metrics.sql')]).status).toBe(2);
  });

  it('carries the violation in --json', () => {
    expect(JSON.parse(gate(['--json', fixture('cognitive-over.sql')]).stdout).violations).toMatchObject([{ rule: 'cognitive', value: 16 }]);
  });
});
