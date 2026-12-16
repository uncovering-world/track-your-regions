import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  LEDGER_PATH, NOT_READ, READ, entryPattern, judge, ledgerFaults, lintRetiredModel, mentionsIn,
} from './lint-retired-model.mjs';

/**
 * The retired-model gate's own rule, held here as fixtures: what a mention of
 * an entry is, what is not one, how a mention is judged, and what a
 * well-formed ledger holds. Whether the tree names a retired entry
 * is the gate's to answer on every run; this spec holds the ruler.
 */
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const ledger = JSON.parse(readFileSync(root + '/' + LEDGER_PATH, 'utf8'));

const entry = (overrides) => ({ id: 'x', what: 'x', issue: 2584, ...overrides });
const compiled = (entries) => entries.map((e) => ({ entry: e, pattern: entryPattern(e) }));
const mentionsOf = (path, text, entries) => mentionsIn(text, compiled(entries)).map((m) => ({ path, ...m }));

describe('a mention of an entry', () => {
  it('is a name as a whole identifier, never a part of a longer one', () => {
    const place = entry({ names: ['place_stands', 'admitted_for', 'experiences.existence'] });
    const text = [
      'DROP FUNCTION IF EXISTS place_stands(INTEGER);',
      'CREATE TRIGGER trg_new_place_stands',
      'SELECT admitted_for_item, admitted_for_label FROM source_records',
      "UPDATE experiences SET admitted_for = '{}'",
      'COMMENT ON COLUMN experiences.existence IS',
    ].join('\n');
    expect(mentionsIn(text, compiled([place])).map((m) => m.line)).toEqual([1, 4, 5]);
  });

  it("is found by the ledger's patterns where the model retires it, and not in a word that merely shares it", () => {
    const entries = compiled(ledger.entries);
    const hits = (text) => mentionsIn(text, entries).map((m) => m.entry.id);
    // A point's existence, as a column, a value and a type.
    expect(hits("WHERE el.existence <> 'lost'")).toContain('point-existence');
    expect(hits("{ membership: 'present', existence: 'extant', flagged: true }")).toContain('point-existence');
    expect(hits("import type { Existence } from '@tyr/shared/lifecycle';")).toContain('point-existence');
    // A place's existence (#2584).
    expect(hits('ALTER TABLE experiences ADD COLUMN existence; SELECT experiences.existence')).toContain('place-existence');
    expect(hits("-- recount when a place's existence changes")).toContain('place-existence');
    // A retired column added back on its own table, with no qualified name on the line.
    expect(hits('ALTER TABLE experiences ADD COLUMN existence VARCHAR(16);')).toContain('place-existence');
    expect(hits('ALTER TABLE ONLY experiences ADD COLUMN state_note TEXT;')).toContain('place-state-verdict');
    expect(hits('ALTER TABLE experience_parts ADD COLUMN external_ref TEXT;')).toContain('part-relation-reference');
    // A column declared on a line of its own inside a CREATE TABLE, whichever type it is given.
    expect(hits('    existence TEXT NOT NULL,')).toContain('point-existence');
    expect(hits('    existence varchar(16),')).toContain('point-existence');
    // A point's state verdict is found by the point's entries, not the place's.
    expect(hits('ALTER TABLE experience_locations ADD COLUMN state_note TEXT;')).not.toContain('place-state-verdict');
    // A region's metadata, read or added back, and not a place's.
    expect(hits('SELECT r.metadata FROM regions r')).toContain('region-metadata');
    expect(hits('ALTER TABLE regions ADD COLUMN metadata JSONB;')).toContain('region-metadata');
    expect(hits("pool.query<Pick<RegionsRow, 'id' | 'metadata'>>(")).toContain('region-metadata');
    expect(hits("SELECT e.metadata->'imageCredit' FROM experiences e")).not.toContain('region-metadata');
    expect(hits('CREATE OR REPLACE TRIGGER trigger_region_metadata BEFORE INSERT ON regions')).not.toContain('region-metadata');
    // The same word in what the model keeps: a page that exists on Wikivoyage,
    // a handler's check that a row exists, Wikidata's end of existence, and
    // the gone places an issue once asked a virtual kind for.
    for (const text of [
      'if (options?.pageExistence && options.pageExistence.size > 0) {',
      'async function backfillPageExistence(',
      'Wikivoyage page existence is read once per tree',
      '// The existence check ran on the pool, on another connection',
      '/** A state of use that agrees with an end of existence: closed, for good or since. */',
      "Old Bridge in Mostar states no end of existence, and reads 1566",
      "#2009's body asked for a virtual kind of gone places",
      'const known = graph.facts(qid);',
    ]) {
      expect(hits(text), text).toEqual([]);
    }
  });

  it('is found on a line a pattern anchors to its start or end, inside a file as on its own', () => {
    const writes = ledger.entries.find((e) => e.id === 'listing-writes');
    const text = ['UPDATE source_records', 'SET other_column = 1,', '  source_membership = $1;'].join('\n');
    expect(mentionsIn(text, compiled([writes])).map((m) => m.line)).toEqual([3]);
    const ending = entry({ id: 'ending', pattern: 'existence$' });
    expect(mentionsIn('ALTER TABLE x DROP existence\nSELECT 1;', compiled([ending])).map((m) => m.line)).toEqual([1]);
  });
});

describe('a judgement', () => {
  const retired = entry({ id: 'place-existence', names: ['experiences.existence'] });

  it('fails a retired entry named in living code', () => {
    const mentions = mentionsOf('backend/src/a.ts', "pool.query('SELECT experiences.existence FROM experiences')", [retired]);
    const { failures } = judge(mentions, { entries: [retired], allow: [] });
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({ path: 'backend/src/a.ts', line: 1, entry: { id: 'place-existence' } });
  });

  it('lets an allow line cover the line it names, and fails one that covers nothing', () => {
    const mentions = mentionsOf('frontend/src/log.ts', '// an old entry carries experiences.existence', [retired]);
    const allow = { entry: 'place-existence', path: 'frontend/src/log.ts', text: 'an old entry carries', why: 'an old log entry' };
    const stale = { entry: 'place-existence', path: 'frontend/src/gone.ts', why: 'nothing here any more' };
    const result = judge(mentions, { entries: [retired], allow: [allow, stale] });
    expect(result.failures).toEqual([]);
    expect(result.allowed).toHaveLength(1);
    expect(result.stale).toEqual([expect.objectContaining({ path: 'frontend/src/gone.ts' })]);
  });

  it("fails a schema file's drop of a retired name, as any other mention", () => {
    const stands = entry({ id: 'standing', names: ['place_stands'] });
    const line = 'DROP FUNCTION IF EXISTS place_stands(INTEGER);';
    const inSchema = judge(mentionsOf('db/init/08-ground.sql', line, [stands]), { entries: [stands] });
    expect(inSchema.failures).toMatchObject([{ path: 'db/init/08-ground.sql', line: 1, entry: { id: 'standing' } }]);
  });
});

describe('the tree', () => {
  it('reads on past a tracked file deleted from the working tree and not yet staged', () => {
    const tree = mkdtempSync(join(tmpdir(), 'retired-model-'));
    try {
      const git = (...args) => execFileSync('git', ['-C', tree, ...args], { stdio: 'ignore' });
      git('init', '-q');
      mkdirSync(join(tree, 'scripts'));
      mkdirSync(join(tree, 'backend'));
      const stands = entry({ id: 'standing', names: ['place_stands'] });
      writeFileSync(join(tree, LEDGER_PATH), JSON.stringify({ entries: [stands] }));
      writeFileSync(join(tree, 'backend/gone.ts'), 'export const a = 1;\n');
      writeFileSync(join(tree, 'backend/kept.ts'), 'SELECT place_stands(1);\n');
      git('add', '.');
      rmSync(join(tree, 'backend/gone.ts'));
      const result = lintRetiredModel(tree);
      expect(result.failures).toEqual([expect.objectContaining({ path: 'backend/kept.ts', line: 1 })]);
    } finally {
      rmSync(tree, { recursive: true, force: true });
    }
  });
});

describe('the ledger', () => {
  it('is well formed', () => {
    expect(ledgerFaults(ledger)).toEqual([]);
  });

  it('refuses an entry with no issue, a field it does not hold or a pattern that does not compile, and an allow line with no reason', () => {
    const faults = ledgerFaults({
      entries: [
        { id: 'a', what: 'a', names: ['a'], issue: 1, state: 'pending' },
        { id: 'b', what: 'b', pattern: '(', issue: null },
      ],
      allow: [{ entry: 'c', path: 'x.ts' }],
    });
    expect(faults).toEqual(expect.arrayContaining([
      expect.stringMatching(/entry a: state is not a field of an entry/),
      expect.stringMatching(/entry b: issue is not a number/),
      expect.stringMatching(/entry b: Invalid regular expression/),
      expect.stringMatching(/allow x\.ts \(c\): names no entry/),
      expect.stringMatching(/allow x\.ts \(c\): gives no reason/),
    ]));
  });

  it('fails a source\'s country read in living code, and lets the country a place\'s leaves are read as pass (ADR-0252)', () => {
    const sourceCountries = ledger.entries.find((e) => e.id === 'source-countries');
    const borderCountries = ledger.entries.find((e) => e.id === 'border-countries');
    const entries = [sourceCountries, borderCountries];
    const named = mentionsOf('backend/src/a.ts', 'SELECT m.reported_countries FROM source_records m', entries);
    expect(judge(named, { entries, allow: [] }).failures).toMatchObject([{ entry: { id: 'source-countries' } }]);
    const asked = mentionsOf('frontend/src/b.ts', "if (row.kind === 'border-countries') return null;", entries);
    expect(judge(asked, { entries, allow: [] }).failures).toMatchObject([{ entry: { id: 'border-countries' } }]);
    const read = 'FROM place_countries(ARRAY[e.id], ${neutralPovSql}) pc JOIN countries reg ON reg.id = pc.country_id';
    expect(mentionsOf('backend/src/c.ts', read, entries)).toEqual([]);
  });

  it('gives every allow line a reason of its own', () => {
    for (const allow of ledger.allow) expect(allow.why, allow.path).toMatch(/\S+ \S+ \S+/);
  });
});

describe('what the gate reads', () => {
  it('is the living text, never a point-in-time record', () => {
    for (const record of ['docs/decisions/', 'docs/research/', 'db/migrations/']) {
      expect(READ.some((prefix) => prefix.startsWith(record) || record.startsWith(prefix)), record).toBe(false);
    }
    for (const living of ['db/init/', 'backend/', 'frontend/', 'packages/', 'docs/tech/', 'docs/vision/', 'CLAUDE.md', '.claude/skills/']) {
      expect(READ, living).toContain(living);
    }
    expect(NOT_READ.map(([path]) => path)).toContain(LEDGER_PATH);
  });
});
