#!/usr/bin/env node
/**
 * The SQL gates that need a database (#2654, ADR-0226 decision 5), over the domain files of db/init/:
 *
 *   node scripts/sql-db-check.mjs              the repository's domain files
 *   node scripts/sql-db-check.mjs --self-test  the fixtures under scripts/sql-gate/fixtures/db/, each
 *                                               passing or failing as its case says (the negative tests)
 *
 * In a throwaway container of the image scripts/sql-gate/Dockerfile builds (the test stack's PostGIS
 * image with plpgsql_check), with no network and no published port, it:
 *   1. loads every .sql file of the directory in initdb's order with check_function_bodies on and
 *      ON_ERROR_STOP, then the domain files a second time, each in one transaction, as db:migrate
 *      re-applies them to a database that holds them (ADR-0227);
 *   2. runs plpgsql_check over the PL/pgSQL functions the domain files create (plpgsql-check.sql);
 *   3. asks what a restore needs of every table and domain, the legacy schema's too (restore-check.sql): every
 *      function a constraint, an index, a default or a trigger's condition reaches is schema-qualified
 *      or pins its search_path, and each of those expressions is created again under an empty one;
 *   4. dumps the whole database with pg_dump, restores it with pg_restore into an empty one, as a
 *      clone of the development database is made, and compares what the two hold (inventory.sql):
 *      every schema, relation, constraint, trigger, function and type, and every table's row count.
 * 01-schema.sql is loaded as the base a domain file builds on: step 2 lists none of its objects, and
 * reads a legacy function only where a domain object reaches it; steps 3 and 4 read it whole. With no domain file the
 * repository's run needs no container and says so. Exit 1 on any finding, 2 when the run itself fails.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { unwrap } from './sql-gate/meter.mjs';
import { parsePlPgSQLSync, parseSync } from './sql-gate/pg.mjs';
import { domainFiles, LEGACY_SCHEMA } from './sql-gate/targets.mjs';
import { repoFile } from './repo-root.mjs';

const GATE_DIR = repoFile('scripts', 'sql-gate');
const FIXTURES = join(GATE_DIR, 'fixtures', 'db');

/**
 * The negative tests: each fixture directory and what its run must say. A pattern is matched against
 * the step's findings; null means the step is clean.
 */
export const CASES = [
  { dir: 'clean', load: null, plpgsql: null, restore: null, dump: null },
  { dir: 'not-reapplied', load: /\(load 2\)[\s\S]*relation "sites" already exists/, plpgsql: null, restore: null, dump: null },
  { dir: 'not-one-transaction', load: /\(load 2\)[\s\S]*cannot run inside a transaction block/, plpgsql: null, restore: null, dump: null },
  { dir: 'plpgsql-error', load: null, plpgsql: [
    /column s\.name does not exist/, /unused variable "unused"/, /security\trows_of\(text\)/,
    /site_id\(integer\)\t\d*\tunused variable "hidden"/, /"ReviewFn"\(\)\t\d*\tunused variable "quiet"/, /"site;count"\(\)\t\d*\tunused variable "semi"/,
  ], restore: null, dump: null },
  { dir: 'unqualified', load: null, plpgsql: null, restore: /unqualified: under_limit\(integer\) names limits/, dump: null },
  { dir: 'unqualified-wrapped', load: null, plpgsql: null, restore: /unqualified: under_limit\(integer\) names limits/, dump: null },
  { dir: 'unqualified-commented', load: null, plpgsql: null, restore: /unqualified: under_limit\(integer\) names [^\n]*\blimits\b/, dump: null },
  { dir: 'unqualified-operator', load: null, plpgsql: null, restore: /unqualified: within\(integer,integer\) names limits/, dump: null },
  { dir: 'unqualified-operator-body', load: null, plpgsql: null, restore: /unqualified: non_negative\(integer\) names operator ===, pair/, dump: null },
  { dir: 'unqualified-quoted', load: null, plpgsql: null, restore: [
    /unqualified: in_range\(integer\) names [^\n]*\bLimits\b/, /unqualified: in_range\(integer\) names [^\n]*\bfloors\b/,
    /unqualified: in_range\(integer\) names [^\n]*rate\+limits/,
  ], dump: null },
  { dir: 'unqualified-workbench', load: null, plpgsql: /relation "caps" does not exist/, restore: /unqualified: under_cap\(integer\) names caps/, dump: null },
  { dir: 'unqualified-legacy', load: null, plpgsql: null, restore: /unqualified: current_day_index\(\) names day_index\(\)/, dump: null },
  { dir: 'not-restored-generated', load: null, plpgsql: null, restore: /not restored: generated moved: operator /, dump: /not restored: table public\.shapes$/m },
  { dir: 'not-restored', load: null, plpgsql: null, restore: /not restored: constraint shapes_check: operator /, dump: [
    /pg_restore: error: [^\n]*operator is not unique: public\.geometry = public\.geometry/, /not restored: table public\.shapes$/m, /not restored: constraint public\.shapes shapes_check$/m,
  ] },
  { dir: 'not-restored-trigger', load: null, plpgsql: null, restore: /not restored: trigger shapes_moved: operator /, dump: [
    /pg_restore: error: [^\n]*operator is not unique: public\.geometry = public\.geometry/, /^not restored: trigger public\.shapes shapes_moved$/m,
  ] },
  { dir: 'not-restored-rows', load: null, plpgsql: null, restore: [/not restored: constraint read: ings_v_check: relation "limits" does not exist/, /unqualified: under_limit\(integer\) names limits/], dump: [
    /pg_restore: error: COPY failed for table "read: ings": [^\n]*relation "limits" does not exist/, /^rows of public\."read: ings": 1 dumped, 0 restored$/m,
  ] },
];

/** An identifier as to_regprocedure() reads it unchanged: quoted, so a mixed-case name is not folded. */
const ident = (name) => '"' + name.replace(/"/g, '""') + '"';
/** A name qualified and quoted, in public when the statement names no schema. */
const quotedName = (list) => (list.length > 1 ? list.slice(-2) : ['public', ...list]).map(ident).join('.');
/**
 * A parameter's type as written. A %TYPE names a column, which only the database resolves: it goes as
 * %TYPE(table column), and plpgsql-check.sql puts the column's type in its place.
 */
function typeOf(t) {
  const names = (t.names ?? []).map((x) => ident(x.String.sval));
  const type = t.pct_type ? '%TYPE(' + names.slice(0, -1).join('.') + ' ' + names.at(-1) + ')' : names.join('.');
  return type + (t.arrayBounds ? '[]' : '');
}
const CALLED_WITH = new Set([undefined, 'FUNC_PARAM_IN', 'FUNC_PARAM_INOUT', 'FUNC_PARAM_VARIADIC', 'FUNC_PARAM_DEFAULT']);

/** A function's signature as to_regprocedure() reads it: schema, name and the types it is called with. */
function signatureOf(st) {
  const args = (st.parameters ?? []).map((x) => x.FunctionParameter).filter((p) => CALLED_WITH.has(p.mode));
  return quotedName((st.funcname ?? []).map((x) => x.String.sval)) + '(' + args.map((p) => typeOf(p.argType)).join(', ') + ')';
}

const NAMED = {
  CreateFunctionStmt: (st) => ['functions', signatureOf(st)],
  CreateStmt: (st) => ['tables', st.relation && quotedName([st.relation.schemaname, st.relation.relname].filter(Boolean))],
  CreateTableAsStmt: (st) => ['tables', st.objtype === 'OBJECT_TABLE' && st.into?.rel ? quotedName([st.into.rel.schemaname, st.into.rel.relname].filter(Boolean)) : null],
  CreateDomainStmt: (st) => ['types', quotedName((st.domainname ?? []).map((x) => x.String.sval))],
};

/**
 * What the files create, schema-qualified: their functions by signature (so a legacy overload
 * of the same name is never read), their tables and their domains.
 */
export function createdBy(paths) {
  const out = { functions: new Set(), tables: new Set(), types: new Set() };
  for (const path of paths) {
    for (const [kind, st] of statementsOf(parsed(path))) {
      const named = NAMED[kind]?.(st);
      if (named?.[1]) out[named[0]].add(named[1]);
    }
  }
  return out;
}

function parsed(path) {
  try {
    return parseSync(readFileSync(path, 'utf8')).stmts;
  } catch (error) {
    throw new Error(path + ': ' + error.message, { cause: error });
  }
}

/** The statements a file runs, those of its DO blocks included: CREATE DOMAIN has no IF NOT EXISTS, so a domain file creates one in a block. */
function statementsOf(stmts) {
  return (stmts ?? []).flatMap((stmt) => {
    const [kind, st] = unwrap(stmt.stmt ?? { None: {} });
    return kind === 'DoStmt' ? statementsOf(blockStatements(st)) : [[kind, st]];
  });
}

/** The SQL statements of a DO block, read from its PL/pgSQL tree; an expression that is no statement is passed over. */
function blockStatements(st) {
  const body = st.args?.find((a) => a.DefElem?.defname === 'as')?.DefElem.arg?.String?.sval;
  if (!body) return [];
  let tag = '$gate_do$';
  while (body.includes(tag)) tag = tag.replace(/\$$/, '_$');
  const queries = [];
  const visit = (node) => {
    if (typeof node?.PLpgSQL_expr?.query === 'string') queries.push(node.PLpgSQL_expr.query);
    if (node && typeof node === 'object') Object.values(node).forEach(visit);
  };
  visit(parsePlPgSQLSync('CREATE FUNCTION gate_do() RETURNS void LANGUAGE plpgsql AS ' + tag + body + tag));
  return queries.flatMap((query) => {
    try {
      return parseSync(query).stmts ?? [];
    } catch {
      return [];
    }
  });
}

const run = (args, opts = {}) => spawnSync(args[0], args.slice(1), { encoding: 'utf8', maxBuffer: 64 << 20, ...opts });

class RunFailure extends Error {}

function must(result, what) {
  if (result.status !== 0) throw new RunFailure(what + ' failed:\n' + (result.stdout ?? '') + (result.stderr ?? ''));
  return result.stdout;
}

/** The image, built once per content of its Dockerfile. */
function ensureImage() {
  const dockerfile = join(GATE_DIR, 'Dockerfile');
  const tag = 'tyr-sql-gate:' + createHash('sha256').update(readFileSync(dockerfile)).digest('hex').slice(0, 12);
  if (run(['docker', 'image', 'inspect', tag]).status !== 0) {
    console.log('sql-db-check: building ' + tag + ' from scripts/sql-gate/Dockerfile');
    must(run(['docker', 'build', '-t', tag, '-f', dockerfile, GATE_DIR], { stdio: ['ignore', 'inherit', 'inherit'] }), 'docker build');
  }
  return tag;
}

/** What the stack's own database gives up and keeps (`db` in docker-compose.yml, #3386). */
const LEAST_PRIVILEGE = [
  '--security-opt', 'no-new-privileges:true', '--pids-limit', '512',
  '--cap-drop', 'ALL', ...['CHOWN', 'DAC_OVERRIDE', 'SETGID', 'SETUID'].flatMap((capability) => ['--cap-add', capability]),
];

/** A throwaway server with the directory mounted read-only as /init and the checks as /c. */
function startServer(tag, initDir) {
  const id = must(run(['docker', 'run', '-d', '--rm', '--network', 'none', '--memory', '1g', '--cpus', '2', ...LEAST_PRIVILEGE,
    '--security-opt', 'label=disable', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust',
    '-v', initDir + ':/init:ro', '-v', GATE_DIR + ':/c:ro', tag, 'postgres', '-c', 'fsync=off', '-c', 'jit=off']), 'docker run').trim();
  for (let i = 0; i < 120; i += 1) {
    const logs = run(['docker', 'logs', id]);
    if ((logs.stdout + logs.stderr).includes('init process complete') && run(['docker', 'exec', id, 'pg_isready', '-U', 'postgres', '-q']).status === 0) return id;
    spawnSync('sleep', ['1']);
  }
  run(['docker', 'rm', '-f', '-v', id]);
  throw new RunFailure('the server never got ready');
}

const psql = (id, db, args, env = []) => run(['docker', 'exec', ...env, id, 'psql', '-X', '-q', '-U', 'postgres', '-d', db, ...args]);

/**
 * Load files of the mounted directory (paths under /init) into a new database: every one once, then
 * the domain files again, each in one transaction, as db:migrate re-applies them (ADR-0227). Answers
 * the load's error, or null.
 */
function load(id, db, all, domain) {
  must(run(['docker', 'exec', id, 'createdb', '-U', 'postgres', db]), 'createdb ' + db);
  const order = [...all.map((name) => [name, 1]), ...domain.map((name) => [name, 2])];
  for (const [name, pass] of order) {
    const once = pass === 2 ? ['--single-transaction'] : [];
    const r = psql(id, db, ['-v', 'ON_ERROR_STOP=1', ...once, '-f', '/init/' + name], ['-e', 'PGOPTIONS=-c check_function_bodies=on']);
    // psql exits 3 on a script error under ON_ERROR_STOP, the file's finding; any other failure (a
    // lost connection, a killed or failed docker client) is the run's.
    if (r.error || r.signal || r.status === null) throw new RunFailure('loading ' + name + ' was interrupted: ' + (r.error?.message ?? r.signal));
    if (r.status === 3) return name + ' (load ' + pass + '): ' + (r.stderr || r.stdout).trim();
    if (r.status !== 0) throw new RunFailure('loading ' + name + ' failed (psql exit ' + r.status + '):\n' + r.stdout + r.stderr);
  }
  return null;
}

/** What the files create, or the run's failure, naming the file the parser refused. */
function namesIn(mount, files) {
  try {
    return createdBy(files.map((name) => join(mount, name)));
  } catch (error) {
    throw new RunFailure('reading what the files create: ' + error.message);
  }
}

/** Run one check file; answers its findings, or null when its verdict line says clean. */
function check(id, db, file, vars, clean) {
  const r = psql(id, db, [...Object.entries(vars).flatMap(([k, v]) => ['-v', k + '=' + v]), '-f', '/c/' + file]);
  const out = must(r, file).trim().split('\n');
  const verdict = out.pop();
  if (verdict === clean) return null;
  if (!verdict?.endsWith(' FAILED')) throw new RunFailure(file + ' gave no verdict:\n' + r.stdout + r.stderr);
  return out.join('\n');
}

/** What a database holds, one line per object (inventory.sql). */
const inventoryOf = (id, db) => must(psql(id, db, ['-f', '/c/inventory.sql']), 'inventory of ' + db).trim().split('\n');

/** The lines of a that b lacks, each as often as a holds it more often. */
function lacking(a, b) {
  const left = new Map();
  for (const line of b) left.set(line, (left.get(line) ?? 0) + 1);
  return a.filter((line) => {
    const n = left.get(line) ?? 0;
    if (n) left.set(line, n - 1);
    return !n;
  });
}

const ALTER_DATABASE = /^ALTER DATABASE ("(?:[^"]|"")+"|[^ ]+) SET /;

/**
 * Dump the loaded database and restore it into an empty one, the way db:restore clones the
 * development database (scripts/db-cli.sh): pg_dump's custom format; the database's own settings,
 * which only pg_restore --create prints, set on the new one; then pg_restore, which runs every
 * statement under the empty search_path the archive sets. Answers pg_restore's errors and what the
 * copy lacks or adds, or null.
 */
function dumpAndRestore(id, db) {
  // In the server's own home inside the throwaway container, which nothing else writes to.
  const file = '/var/lib/postgresql/' + db + '.dump';
  const copy = db + '_restored';
  must(run(['docker', 'exec', id, 'pg_dump', '-U', 'postgres', '-Fc', '-d', db, '-f', file]), 'pg_dump ' + db);
  must(run(['docker', 'exec', id, 'createdb', '-U', 'postgres', copy]), 'createdb ' + copy);
  const settings = must(run(['docker', 'exec', id, 'pg_restore', '-C', '-s', '-f', '-', file]), 'pg_restore -C -s ' + db)
    .split('\n').filter((line) => ALTER_DATABASE.test(line)).map((line) => line.replace(ALTER_DATABASE, 'ALTER DATABASE ' + copy + ' SET '));
  for (const line of settings) must(psql(id, 'postgres', ['-v', 'ON_ERROR_STOP=1', '-c', line]), 'setting ' + copy);
  // Without --exit-on-error, so one refused statement does not hide the next: pg_restore exits 1 and
  // counts the errors it went past.
  const r = run(['docker', 'exec', id, 'pg_restore', '-U', 'postgres', '-d', copy, file]);
  if (r.error || r.signal || r.status === null) throw new RunFailure('pg_restore of ' + db + ' was interrupted: ' + (r.error?.message ?? r.signal));
  const errors = r.stderr.split('\n').filter((line) => /^pg_restore: error: /.test(line));
  if (r.status !== 0 && !errors.length) throw new RunFailure('pg_restore of ' + db + ' failed (exit ' + r.status + '):\n' + r.stdout + r.stderr);
  const [held, restored] = [inventoryOf(id, db), inventoryOf(id, copy)];
  const objects = (lines) => lines.filter((line) => !line.startsWith('rows '));
  // Split at the last ': ', since a quoted table name may hold one.
  const rows = (lines) => new Map(lines.filter((line) => line.startsWith('rows '))
    .map((line) => [line.slice(5, line.lastIndexOf(': ')), line.slice(line.lastIndexOf(': ') + 2)]));
  const [heldRows, restoredRows] = [rows(held), rows(restored)];
  const findings = [
    ...errors,
    ...lacking(objects(held), objects(restored)).map((line) => 'not restored: ' + line),
    ...lacking(objects(restored), objects(held)).map((line) => 'restored but not dumped: ' + line),
    ...[...heldRows].filter(([table, n]) => restoredRows.has(table) && restoredRows.get(table) !== n)
      .map(([table, n]) => 'rows of ' + table + ': ' + n + ' dumped, ' + restoredRows.get(table) + ' restored'),
  ];
  return findings.length ? findings.join('\n') : null;
}

/**
 * The four steps in a database of their own: all and domain are paths under the mounted directory,
 * every file to load and the domain files among them. Answers what each step found, null where clean.
 */
function checkFiles(id, db, mount, all, domain) {
  // The load first, so a file PostgreSQL refuses is named by its own error, not the parser's.
  const loaded = load(id, db, all, domain);
  if (loaded) return { load: loaded, plpgsql: null, restore: null, dump: null };
  const names = namesIn(mount, domain);
  // A restore brings back every table, the legacy schema's too.
  const restored = namesIn(mount, all);
  return {
    load: null,
    // Passed as JSON arrays: a quoted identifier may hold any separator.
    plpgsql: check(id, db, 'plpgsql-check.sql', { fns: JSON.stringify([...names.functions]) }, 'PLPGSQL_CHECK CLEAN'),
    restore: check(id, db, 'restore-check.sql', { tables: JSON.stringify([...restored.tables]), types: JSON.stringify([...restored.types]) }, 'RESTORE_CHECK CLEAN'),
    dump: dumpAndRestore(id, db),
  };
}

/** Runs `body` on a throwaway server and removes it, with the volume the image makes for its data: a forced removal keeps that volume unless told, --rm or not. */
function withServer(initDir, body) {
  const id = startServer(ensureImage(), initDir);
  try {
    return body(id);
  } finally {
    run(['docker', 'rm', '-f', '-v', id]);
  }
}

function checkRepository() {
  const root = repoFile();
  const domain = domainFiles(root);
  if (!domain.length) {
    console.log('sql-db-check: no domain file in db/init/ beside 01-schema.sql, which the gates leave out: nothing to load');
    return 0;
  }
  const init = join(root, 'db', 'init');
  const all = readdirSync(init).filter((name) => name.endsWith('.sql')).sort();
  const own = domain.map((path) => path.slice(path.lastIndexOf('/') + 1));
  const found = withServer(init, (id) => checkFiles(id, 'gate', init, all, own));
  const steps = Object.entries(found).filter(([, findings]) => findings);
  for (const [step, findings] of steps) console.log('== ' + step + '\n' + findings);
  console.log('sql-db-check: ' + domain.length + ' domain file(s): ' + (steps.length ? steps.map(([s]) => s).join(', ') + ' failed' : 'loaded twice, plpgsql_check clean, restorable, restored whole'));
  return steps.length ? 1 : 0;
}

/** A case expects no finding (null), or findings every one of its patterns matches. */
const asExpected = (expected, findings) => (expected === null ? findings === null : findings !== null && [expected].flat().every((p) => p.test(findings)));

function selfTest() {
  let failed = 0;
  withServer(FIXTURES, (id) => {
    for (const c of CASES) {
      const files = readdirSync(join(FIXTURES, c.dir)).filter((n) => n.endsWith('.sql')).sort().map((n) => c.dir + '/' + n);
      const found = checkFiles(id, c.dir.replaceAll('-', '_'), FIXTURES, files, files.filter((n) => !n.endsWith('/' + LEGACY_SCHEMA)));
      const wrong = ['load', 'plpgsql', 'restore', 'dump'].filter((step) => !asExpected(c[step], found[step]));
      console.log((wrong.length ? 'FAIL ' : 'ok   ') + c.dir + (wrong.length ? ': ' + wrong.map((s) => s + ' found ' + JSON.stringify(found[s])).join('; ') : ''));
      failed += wrong.length ? 1 : 0;
    }
  });
  console.log(failed ? 'sql-db-check self-test: ' + failed + ' case(s) failed' : 'sql-db-check self-test: every case as expected');
  return failed ? 1 : 0;
}

function main(args) {
  try {
    if (args.length === 1 && args[0] === '--self-test') return selfTest();
    if (args.length === 0) return checkRepository();
    console.error('usage: node scripts/sql-db-check.mjs [--self-test]');
    return 2;
  } catch (error) {
    if (!(error instanceof RunFailure)) throw error;
    console.error('sql-db-check: ' + error.message);
    return 2;
  }
}

if (process.argv[1]?.endsWith('sql-db-check.mjs')) process.exitCode = main(process.argv.slice(2));
