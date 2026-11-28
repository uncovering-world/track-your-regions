import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { EVERY_COLUMN, checkOwners, localRefs, readSchema, writesOf } from './check-owners.mjs';

/** The owner table (#2654): what it holds the domain files to, each rule shown failing. */
const SCHEMA = `-- Who reaches a site: written by services/sites/siteWriter.ts, read by the site page.
CREATE TABLE IF NOT EXISTS sites (id int PRIMARY KEY, name text NOT NULL, visits int NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS site_visits (site_id int NOT NULL, at date NOT NULL);
COMMENT ON TABLE site_visits IS 'One row a visit, written by services/sites/visitWriter.ts.';

-- Class (b): the visit count a trigger keeps on every write of a visit.
CREATE OR REPLACE FUNCTION count_visits() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- the site the visit names
  UPDATE sites SET visits = visits + 1 WHERE id = NEW.site_id;
  RETURN NEW;
END
$$;
CREATE TRIGGER visits_counted AFTER INSERT ON site_visits FOR EACH ROW EXECUTE FUNCTION count_visits();

-- Class (a): a visit names no day ahead of today, which a CHECK cannot state against the clock.
CREATE OR REPLACE FUNCTION visit_not_ahead() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.at > current_date THEN RAISE EXCEPTION 'a visit is never ahead of today'; END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER visit_not_ahead BEFORE INSERT ON site_visits FOR EACH ROW EXECUTE FUNCTION visit_not_ahead();
`;

const OWNERS = {
  about: 'a fixture',
  allowed_triggers: [
    { trigger: 'visits_counted', table: 'site_visits', function: 'count_visits', kind: 'cascade' },
    { trigger: 'visit_not_ahead', table: 'site_visits', function: 'visit_not_ahead', kind: 'invariant' },
  ],
  entry_points: [],
  table_writers: [
    { table: 'sites', writer: 'services/sites/siteWriter.ts', reader: 'the site page' },
    { table: 'site_visits', writer: 'services/sites/visitWriter.ts' },
  ],
  column_writers: [
    { table: 'sites', columns: ['visits'], writer: 'count_visits', why: 'a site counts its visits by the trigger alone, never by a writer' },
  ],
};

function problems(sql, owners = OWNERS) {
  const dir = mkdtempSync(join(tmpdir(), 'check-owners-'));
  writeFileSync(join(dir, '10-sites.sql'), sql);
  return checkOwners(owners, readSchema([join(dir, '10-sites.sql')], dir), 'owners.json');
}
/** Where a finding is reported: the fixture file and a line of it. */
const at = (line) => ['10-sites.sql', line].join(':');
const withOwners = (change) => ({ ...structuredClone(OWNERS), ...change });

describe('the owner table', () => {
  it('passes a schema held to it', () => {
    expect(problems(SCHEMA)).toEqual([]);
  });

  it('reads a table CREATE TABLE … AS creates, and none a migration creates', () => {
    const dir = mkdtempSync(join(tmpdir(), 'check-owners-'));
    mkdirSync(join(dir, 'migrations'));
    writeFileSync(join(dir, '10-x.sql'), 'CREATE TABLE IF NOT EXISTS empty_sites AS SELECT 1 AS id WITH NO DATA;\nCREATE MATERIALIZED VIEW IF NOT EXISTS mv AS SELECT 1;\n');
    writeFileSync(join(dir, 'migrations', '269-x.sql'), 'BEGIN;\nCREATE TABLE bridge (id int);\nDROP TABLE bridge;\nCOMMIT;\n');
    expect([...readSchema([join(dir, '10-x.sql'), join(dir, 'migrations', '269-x.sql')], dir).tables.keys()]).toEqual(['empty_sites']);
  });

  it('fails a table listed twice in table_writers', () => {
    const twice = withOwners({ table_writers: [{ table: 'sites', writer: 'services/sites/other.ts' }, ...OWNERS.table_writers] });
    expect(problems(SCHEMA, twice)).toEqual(['table_writers (sites): listed more than once: a table has one writer']);
  });

  it('fails a table name created in two schemas', () => {
    const twice = SCHEMA + '\n-- Who reaches a site: written by services/sites/siteWriter.ts, read by the site page.\nCREATE TABLE IF NOT EXISTS workbench.sites (id int);\n';
    expect(problems(twice)).toEqual([at(2) + ': table sites is created in public and workbench: owners.json names a table by its name alone, so each table has a name of its own']);
  });

  it('passes an empty table over no domain file', () => {
    expect(checkOwners({ about: 'empty', allowed_triggers: [], entry_points: [], table_writers: [], column_writers: [] }, readSchema([], '.'))).toEqual([]);
  });

  it('fails a table with no named writer, and one whose comment does not name it', () => {
    const extra = SCHEMA + '\n-- a table nobody owns\nCREATE TABLE IF NOT EXISTS orphans (id int);\n';
    expect(problems(extra)).toEqual([at(27) + ': table orphans names no writer in owners.json table_writers']);
    const renamed = withOwners({ table_writers: [{ ...OWNERS.table_writers[0], writer: 'services/sites/other.ts' }, OWNERS.table_writers[1]] });
    expect(problems(SCHEMA, renamed)).toEqual([at(2) + ': the comment of table sites does not name its writer services/sites/other.ts']);
  });

  it('fails a trigger that is not listed, one listed with another function, and one listed that nothing creates', () => {
    expect(problems(SCHEMA, withOwners({ allowed_triggers: [OWNERS.allowed_triggers[0]] })))
      .toEqual([at(24) + ': trigger visit_not_ahead ON site_visits is not in owners.json allowed_triggers with its kind']);
    const moved = withOwners({ allowed_triggers: [{ ...OWNERS.allowed_triggers[0], function: 'other_fn' }, OWNERS.allowed_triggers[1]] });
    expect(problems(SCHEMA, moved)).toEqual([at(15) + ': trigger visits_counted runs count_visits, and owners.json names other_fn']);
    const ghost = withOwners({ allowed_triggers: [...OWNERS.allowed_triggers, { trigger: 'ghost', table: 'sites', function: 'count_visits', kind: 'mark' }] });
    expect(problems(SCHEMA, ghost)).toEqual(['allowed_triggers (ghost ON sites): no target file creates it']);
  });

  it('fails a trigger of kind invariant whose function writes a row', () => {
    const owners = withOwners({ allowed_triggers: [{ ...OWNERS.allowed_triggers[0], kind: 'invariant' }, OWNERS.allowed_triggers[1]] });
    expect(problems(SCHEMA, owners)).toEqual([
      'allowed_triggers (visits_counted ON site_visits): kind invariant, but count_visits writes sites.visits: an invariant refuses and writes no row; name the kind of what it writes',
    ]);
  });

  it('fails a column written by another function than its one writer', () => {
    const second = SCHEMA + `
-- Class (c): resets every site's count in one statement.
CREATE OR REPLACE FUNCTION reset_visits() RETURNS void LANGUAGE sql AS $$ UPDATE sites SET visits = 0 $$;
`;
    expect(problems(second)).toEqual(['column_writers[0] (sites): reset_visits writes sites.visits, whose one writer is count_visits']);
    const atomic = SCHEMA + `
-- Class (c): resets every site's count in one statement.
CREATE OR REPLACE FUNCTION reset_visits() RETURNS void LANGUAGE sql BEGIN ATOMIC UPDATE sites SET visits = 0; END;
`;
    expect(problems(atomic)).toEqual(['column_writers[0] (sites): reset_visits writes sites.visits, whose one writer is count_visits']);
    const farAtomic = SCHEMA.replace('-- Who reaches a site:', '-- Wer erreicht einen Ort, über Brücken und Straßen — ' + 'ü'.repeat(200) + '\n-- Who reaches a site:') + atomic.slice(SCHEMA.length);
    expect(problems(farAtomic)).toEqual(['column_writers[0] (sites): reset_visits writes sites.visits, whose one writer is count_visits']);
    const overload = SCHEMA + `
-- Class (c): counts n visits at once on a site, in one statement.
CREATE OR REPLACE FUNCTION count_visits(n int) RETURNS void LANGUAGE sql AS $$ UPDATE sites SET visits = visits + n $$;
`;
    const elsewhere = SCHEMA + `
-- Class (c): resets every site's count in one statement, in another schema.
CREATE OR REPLACE FUNCTION other.count_visits() RETURNS void LANGUAGE sql AS $$ UPDATE public.sites SET visits = 0 $$;
`;
    expect(problems(elsewhere)).toEqual(['column_writers[0] (sites): count_visits names 2 functions (overloads, or one in each of several schemas): the one writer is one routine, under a name of its own']);
    expect(problems(overload)).toEqual(['column_writers[0] (sites): count_visits names 2 functions (overloads, or one in each of several schemas): the one writer is one routine, under a name of its own']);
  });

  it('reads quoted names as PostgreSQL does, and a SET list past a subquery', () => {
    expect(writesOf('UPDATE "sites" SET "visits" = 0')).toEqual([['sites', 'visits']]);
    expect(writesOf('INSERT INTO public."Sites" ("Name", id) VALUES (1, 2)')).toEqual([['Sites', 'Name'], ['Sites', 'id']]);
    expect(writesOf('DELETE FROM "public"."sites"')).toEqual([['sites', '*']]);
    expect(writesOf('UPDATE sites SET name = (SELECT max(name) FROM sites), visits = 0 WHERE id = 1')).toEqual([['sites', 'name'], ['sites', 'visits']]);
    expect(writesOf('UPDATE sites SET "from" = 0, visits = 1 WHERE id = 1')).toEqual([['sites', 'from'], ['sites', 'visits']]);
    expect(writesOf('UPDATE sites SET "other(" = 0, "a,b" = 2, visits = 1')).toEqual([['sites', 'other('], ['sites', 'a,b'], ['sites', 'visits']]);
    expect(writesOf('UPDATE sites SET ("other)", visits) = (0, 1), "x=y" = 2')).toEqual([['sites', 'other)'], ['sites', 'visits'], ['sites', 'x=y']]);
    expect(writesOf('INSERT INTO sites ("other)", "a,b", visits) VALUES (1, 2, 3)')).toEqual([['sites', 'other)'], ['sites', 'a,b'], ['sites', 'visits']]);
    expect(writesOf('UPDATE sites AS "target" SET visits = 0')).toEqual([['sites', 'visits']]);
    expect(writesOf('UPDATE sites SET slots[1] = 42, pair.a = 1, "a.b" = 2')).toEqual([['sites', 'slots'], ['sites', 'pair'], ['sites', 'a.b']]);
    expect(writesOf('INSERT INTO sites (slots[1], "x[y]") VALUES (1, 2)')).toEqual([['sites', 'slots'], ['sites', 'x[y]']]);
  });

  it('reads the writes of a MERGE\'s arms on its target', () => {
    const merge = 'MERGE INTO public.sites s USING incoming i ON s.id = i.id WHEN MATCHED AND i.gone THEN DELETE '
      + 'WHEN MATCHED THEN UPDATE SET visits = 0, name = CASE WHEN i.name IS NULL THEN s.name ELSE i.name END '
      + 'WHEN NOT MATCHED THEN INSERT (id, name) VALUES (i.id, i.name)';
    expect(writesOf(merge)).toEqual([['sites', '*'], ['sites', 'visits'], ['sites', 'name'], ['sites', 'id'], ['sites', 'name']]);
    expect(writesOf('MERGE INTO sites USING s ON true WHEN NOT MATCHED THEN INSERT VALUES (1)')).toEqual([['sites', EVERY_COLUMN]]);
    expect(writesOf('MERGE INTO sites USING s ON true WHEN NOT MATCHED THEN INSERT ("a)", visits) VALUES (1, 2)')).toEqual([['sites', 'a)'], ['sites', 'visits']]);
    expect(writesOf('MERGE INTO sites USING s ON true WHEN MATCHED THEN UPDATE SET "WHEN MATCHED" = 1, visits = 0')).toEqual([['sites', 'WHEN MATCHED'], ['sites', 'visits']]);
    expect(writesOf('MERGE INTO sites USING s ON true WHEN MATCHED THEN UPDATE SET "part;name" = 1, visits = 0')).toEqual([['sites', 'part;name'], ['sites', 'visits']]);
    expect(writesOf('INSERT INTO sites (id) VALUES (1) ON CONFLICT (id) DO UPDATE SET "a;b" = 1, visits = 0')).toEqual([['sites', 'id'], ['sites', 'a;b'], ['sites', 'visits']]);
  });

  it('reads a write through a schema-qualified name, and an INSERT with no column list', () => {
    expect(writesOf('INSERT INTO public.audit (a, b) VALUES (1, 2)')).toEqual([['audit', 'a'], ['audit', 'b']]);
    expect(writesOf('UPDATE public.sites SET name = 1 WHERE id = 2')).toEqual([['sites', 'name']]);
    expect(writesOf('INSERT INTO audit SELECT * FROM sites')).toEqual([['audit', EVERY_COLUMN]]);
    expect(writesOf('DELETE FROM ONLY public.audit WHERE true')).toEqual([['audit', '*']]);
    const qualified = SCHEMA + `
-- Class (c): resets every site's count in one statement.
CREATE OR REPLACE FUNCTION reset_visits() RETURNS void LANGUAGE sql AS $$ UPDATE public.sites SET visits = 0 $$;
-- Class (c): copies every site in one statement.
CREATE OR REPLACE FUNCTION copy_sites() RETURNS void LANGUAGE sql AS $$ INSERT INTO sites SELECT * FROM sites $$;
`;
    expect(problems(qualified)).toEqual([
      'column_writers[0] (sites): reset_visits writes sites.visits, whose one writer is count_visits',
      'column_writers[0] (sites): copy_sites writes sites.' + EVERY_COLUMN + ', whose one writer is count_visits',
    ]);
  });

  it('reads a SET list past a string that holds a keyword, and the SET of an ON CONFLICT DO UPDATE', () => {
    expect(writesOf("UPDATE sites SET name = 'from', visits = 0 WHERE id = 1")).toEqual([['sites', 'name'], ['sites', 'visits']]);
    expect(writesOf('MERGE INTO sites USING s ON true WHEN MATCHED THEN UPDATE SET "part\';name" = 1, visits = 0, name = \'x\';')).toEqual([['sites', "part';name"], ['sites', 'visits'], ['sites', 'name']]);
    expect(writesOf('SELECT $msg$UPDATE sites SET visits = 0$msg$; UPDATE sites SET name = $$x$$')).toEqual([['sites', 'name']]);
    expect(writesOf("INSERT INTO sites (id, name) VALUES (1, 'x') ON CONFLICT (id) DO UPDATE SET visits = 0"))
      .toEqual([['sites', 'id'], ['sites', 'name'], ['sites', 'visits']]);
  });

  it('fails a trigger of kind invariant that assigns a column of NEW', () => {
    const assigning = SCHEMA.replace("IF NEW.at > current_date THEN RAISE EXCEPTION 'a visit is never ahead of today'; END IF;", 'NEW.at := current_date;');
    expect(problems(assigning)).toEqual([
      'allowed_triggers (visit_not_ahead ON site_visits): kind invariant, but visit_not_ahead writes site_visits.at: an invariant refuses and writes no row; name the kind of what it writes',
    ]);
    expect(problems(assigning.replace('NEW.at := current_date;', 'NEW.at = current_date;'))).toHaveLength(1);
    const comparing = SCHEMA.replace('IF NEW.at > current_date THEN', "IF (CASE WHEN TG_OP = 'UPDATE' THEN NEW.at = OLD.at ELSE NEW.at > current_date END) THEN");
    expect(problems(comparing)).toEqual([]);
    expect(problems(assigning.replace('NEW.at := current_date;', 'SELECT current_date INTO NEW.at;'))).toHaveLength(1);
    expect(problems(assigning.replace('NEW.at := current_date;', 'NEW := OLD;'))).toEqual([
      'allowed_triggers (visit_not_ahead ON site_visits): kind invariant, but visit_not_ahead writes site_visits.' + EVERY_COLUMN + ': an invariant refuses and writes no row; name the kind of what it writes',
    ]);
    expect(writesOf('IF NEW.at = current_date THEN RETURN NULL; END IF; NEW."at" = 1; ELSE NEW.b = 2;', ['t'])).toEqual([['t', 'at'], ['t', 'b']]);
  });

  it('counts an INSERT with no column list as the owner writing every column', () => {
    const copy = SCHEMA + `
-- Class (c): copies every site in one statement.
CREATE OR REPLACE FUNCTION copy_sites() RETURNS void LANGUAGE sql AS $$ INSERT INTO sites SELECT * FROM sites $$;
`;
    const owners = withOwners({ column_writers: [{ ...OWNERS.column_writers[0], writer: 'copy_sites' }] });
    expect(problems(copy, owners)).toEqual([
      'column_writers[0] (sites): count_visits writes sites.visits, whose one writer is copy_sites',
    ]);
  });

  it('fails an owners.json out of its form', () => {
    const owners = withOwners({
      extra: [],
      allowed_triggers: [
        { ...OWNERS.allowed_triggers[0], kind: 'settle', note: 'a second home for the invariant' },
        { ...OWNERS.allowed_triggers[1], kind: 'adr-held derivation' },
        { trigger: 'visits_counted', table: 'site_visits', function: 'count_visits', kind: 'settle' },
      ],
      entry_points: [{ function: 'count_visits', does: 'counts', called_by: [] }],
    });
    expect(problems(SCHEMA, owners)).toEqual([
      'owners.json: extra is no section of owners.json (about, allowed_triggers, entry_points, table_writers, column_writers)',
      "allowed_triggers[0] (visits_counted ON site_visits): carries note, which is not a trigger's: the invariant a trigger holds is stated once, in the comment above its function",
      'allowed_triggers[1] (visit_not_ahead ON site_visits): an adr-held derivation names its ADR',
      'allowed_triggers[2] (visits_counted ON site_visits): listed twice',
      'allowed_triggers: one trigger of kind settle at most, found 2',
      'entry_points[0] (count_visits): names no caller',
      'entry_points[0] (count_visits): says nothing of what it does',
    ]);
  });

  it('fails a comment, a raised message or an owners.json text that cites what the repository does not hold', () => {
    const cited = SCHEMA.replace('-- the site the visit names', '-- the site the visit names (R14-23, case X13)')
      .replace("'a visit is never ahead of today'", "'a visit is never ahead of today (DEC-12)'")
      .replace('RETURN NEW;\nEND\n$$;\nCREATE TRIGGER visit_not_ahead', () => 'RAISE NOTICE $msg$see FUT-3$msg$;\n  RETURN NEW;\nEND\n$$;\nCREATE TRIGGER visit_not_ahead');
    expect(problems(cited, withOwners({ about: 'see questions.md' }))).toEqual([
      at(10) + ': a comment cites R14-23 (review), which the repository does not hold: cite the ADR or the issue, or state the rule alone',
      at(10) + ': a comment cites X13 (label), which the repository does not hold: cite the ADR or the issue, or state the rule alone',
      at(20) + ': a raised message cites DEC-12 (register), which the repository does not hold: state the rule in words',
      at(21) + ': a raised message cites FUT-3 (register), which the repository does not hold: state the rule in words',
      'owners.json about: cites questions.md (local document), which the repository does not hold',
    ]);
  });
});

describe('what a committed text may cite', () => {
  it.each([
    ['ADR-0226 decision 5, #2654, D012, R034, P17, Q217 and PostgreSQL PG18', []],
    ['docs/research/2026-11-28-catalogue-target-model/concepts.md § 2', []],
    ['R14-23 and S9-01', ['R14-23', 'S9-01']],
    ['labels M05 and UF01, choice 2, FUT-3', ['FUT-3', 'choice 2', 'M05', 'UF01']],
  ])('%s', (text, tokens) => {
    expect(localRefs(text).map((r) => r.token).sort()).toEqual([...tokens].sort());
  });
});
