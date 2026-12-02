import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { CASES, createdBy } from './sql-db-check.mjs';
import { repoFile } from './repo-root.mjs';

/**
 * The database checks of the SQL gates (#2654). Their runs need Docker and are CI's (`npm run sql:db`,
 * the negative tests included); what is held here needs none.
 */
describe('the database checks', () => {
  it('run on the PostGIS image the test stack runs', () => {
    const compose = readFileSync(repoFile('docker-compose.yml'), 'utf8');
    const stack = /^ {2}db:\n(?: {4}.*\n)*? {4}image: (\S+)/m.exec(compose)?.[1];
    const base = /^FROM (\S+?)(?:@sha256:[0-9a-f]{64})?$/m.exec(readFileSync(repoFile('scripts', 'sql-gate', 'Dockerfile'), 'utf8'))?.[1];
    expect(stack).toMatch(/^postgis\/postgis:/);
    expect(base).toBe(stack);
  });

  it('give every fixture directory a case, and every case a directory', () => {
    const dirs = readdirSync(repoFile('scripts', 'sql-gate', 'fixtures', 'db')).sort();
    expect(CASES.map((c) => c.dir).sort()).toEqual(dirs);
  });

  it('name what the domain files create, schema-qualified, a function by the types it is called with', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sql-db-check-'));
    writeFileSync(join(dir, '10-x.sql'), 'CREATE TABLE workbench.caps (n int);\nCREATE DOMAIN workbench.cap AS int;\nCREATE TABLE IF NOT EXISTS empty AS SELECT 1 AS id WITH NO DATA;\nCREATE MATERIALIZED VIEW mv AS SELECT 1;\n'
      + 'CREATE FUNCTION workbench.f(a text[], OUT b int, INOUT c geometry, VARIADIC d int[]) LANGUAGE sql AS $$ SELECT 1, c $$;\n'
      + 'CREATE FUNCTION g(p workbench.caps.n%TYPE, q caps.n%TYPE) RETURNS int LANGUAGE sql RETURN p;\n');
    expect(createdBy([join(dir, '10-x.sql')])).toEqual({
      functions: new Set(['"workbench"."f"("text"[], "geometry", "pg_catalog"."int4"[])', '"public"."g"(%TYPE("workbench"."caps" "n"), %TYPE("caps" "n"))']), tables: new Set(['"workbench"."caps"', '"public"."empty"']), types: new Set(['"workbench"."cap"']),
    });
  });

  it('name a domain a DO block creates, and the file the parser refuses', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sql-db-check-'));
    writeFileSync(join(dir, '10-x.sql'), 'DO $$ BEGIN IF true THEN CREATE DOMAIN workbench.cap AS int; END IF; EXCEPTION WHEN duplicate_object THEN NULL; END $$;\n'
      + "DO $b$ BEGIN PERFORM '$gate_do$'; CREATE DOMAIN tag AS text; END $b$;\n");
    expect(createdBy([join(dir, '10-x.sql')]).types).toEqual(new Set(['"workbench"."cap"', '"public"."tag"']));
    writeFileSync(join(dir, '20-y.sql'), 'CREATE TABEL t (id int);\n');
    expect(() => createdBy([join(dir, '20-y.sql')])).toThrow(/20-y\.sql: syntax error/);
  });

  it('name what the fixtures create: their functions, tables and domains', () => {
    const named = createdBy(['clean/10-readings.sql', 'plpgsql-error/10-sites.sql'].map((f) => repoFile('scripts', 'sql-gate', 'fixtures', 'db', f)));
    expect([...named.functions].sort()).toEqual([
      '"public"."ReviewFn"()', '"public"."at_least"("pg_catalog"."int4", "pg_catalog"."int4")', '"public"."reading_value"(%TYPE("readings" "v"))', '"public"."readings_moved"()', '"public"."readings_value"()', '"public"."rows_of"("text")', '"public"."site;count"()',
      '"public"."site_id"("pg_catalog"."int4")', '"public"."site_name"("pg_catalog"."int4")', '"public"."under_cap"("pg_catalog"."int4")', '"public"."under_limit"("pg_catalog"."int4")', '"public"."within_limit"("pg_catalog"."int4")',
    ]);
    expect([...named.tables].sort()).toEqual(['"public"."gauges"', '"public"."limits"', '"public"."readings"', '"public"."sites"', '"public"."tallies"']);
    expect([...named.types]).toEqual(['"public"."positive"']);
  });
});
