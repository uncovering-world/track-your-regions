import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { repoFile } from '../testSupport/repoFile.js';

/**
 * The two schema homes must agree.
 *
 * `db/init/01-schema.sql` is what an empty database gets and what an existing
 * one is re-applied to gain new columns; the numbered files in `db/migrations/` are
 * what a database already holding data gets by hand — named individually below
 * where a guard reads one, and *found* where a list of values has been widened more
 * than once, since only the newest such file states what a column accepts today.
 * A column added to one
 * and forgotten in the other is invisible until a fresh database behaves
 * differently from the dev one — which is exactly the class of bug nobody finds
 * quickly. There is no database in this suite, so this is a text-level guard;
 * it cannot prove the SQL runs, only that neither file lost a column.
 *
 * Every assertion works on the file with its whitespace collapsed, so the
 * statements can be indented and wrapped however the files find readable while
 * the expected text stays a plain literal.
 */
/**
 * Line comments go first, then the whitespace: a `);` inside a `--` comment
 * ended the `experiences` block of `createTable` a hundred lines early, and every
 * "not on experiences" assertion below passed on the truncated block — for
 * nothing. Stripped before collapsing, because a collapsed file has no line
 * ends left to say where a comment stops.
 */
const collapse = (sql: string) => sql.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ');
/**
 * Migration 055 (#819) renamed the source table and its foreign keys after
 * 018 and 046 were written, and migration 230 (#2118) renamed the membership
 * table to `source_records`; a migration is immutable, so the older files
 * still say `experience_categories`, `category_id` and
 * `experience_kind_memberships`, and the schema file says what the database
 * says now. The parity asserted below is over the shape of a guard, not its
 * spelling, so an older file is read under the newer names.
 */
const renamedSince = (sql: string) =>
  sql.replace(/experience_categories/g, 'experience_sources').replace(/\bcategory_id\b/g, 'source_id')
    .replace(/experience_kind_memberships/g, 'source_records');
const schema = collapse(readFileSync(repoFile('db', 'init', '01-schema.sql'), 'utf8'));
const migration = collapse(renamedSince(
  readFileSync(repoFile('db', 'migrations', '018-curation-gate.sql'), 'utf8'),
));
/**
 * The newest migration that restates the curation-log action list, found rather than named.
 *
 * Every migration that widens the list carries the *whole* list, so only the last one states
 * what the column accepts today; the earlier ones are correct history and must not be edited.
 * Naming a file here would pin the guard to whichever migration was newest the day it was
 * written — 019 when the list gained `published`, 022 when it gained `declined_source` — and
 * a guard that quietly checks a superseded file passes for the wrong reason.
 */
const ACTION_CHECK_CONSTRAINT = 'experience_curation_log_action_check';
const migrationsDir = repoFile('db', 'migrations');
const actionMigrationFile = readdirSync(migrationsDir)
  .filter(name => name.endsWith('.sql'))
  // The names come from a listing of a fixed in-repo directory, in a test that no request
  // data reaches — the rule is about paths a caller can steer.
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- listing of a fixed in-repo directory
  .filter(name => readFileSync(join(migrationsDir, name), 'utf8').includes(ACTION_CHECK_CONSTRAINT))
  .sort()
  .at(-1) as string;
// eslint-disable-next-line security/detect-non-literal-fs-filename -- same directory listing
const publishMigrationRaw = readFileSync(join(migrationsDir, actionMigrationFile), 'utf8');
const publishMigration = collapse(publishMigrationRaw);
/** Uncollapsed, for the assertions that are about how a line starts. */
const migrationLines = readFileSync(
  repoFile('db', 'migrations', '018-curation-gate.sql'),
  'utf8',
);
const publishMigrationLines = publishMigrationRaw;
/**
 * The migration that adds the turned-down list's indexes, named rather than found.
 *
 * `actionMigrationFile` above is deliberately dynamic, but its reasoning is about
 * the *action list*: every migration widening that list restates it, so the newest
 * one is the live copy. An index does not move to a later file when the action
 * list does — so reading these two assertions out of "whatever last widened the
 * CHECK" would fail on the next unrelated action migration, which creates no
 * index. Named the way `020` is named below, and for the same reason.
 */
const refusedIndexMigration = collapse(readFileSync(
  join(migrationsDir, '052-curator-takes-back-a-refused-part.sql'), 'utf8',
));
const deferralMigrationRaw = readFileSync(
  repoFile('db', 'migrations', '020-deferred-withdrawal.sql'),
  'utf8',
);
const deferralMigration = collapse(deferralMigrationRaw);
/**
 * The newest migration that restates the changeset's type list, found rather than named.
 *
 * The same lesson the action list above learned: every migration widening the list carries
 * the *whole* list, so only the last one states what the column accepts today, and the
 * earlier ones are correct history that must not be edited. Naming a file here pinned the
 * guard to whichever was newest the day it was written — 021 when the list gained `held`,
 * 025 when it gained `contents` — and a guard checking a superseded file passes for the
 * wrong reason.
 */
const TYPE_CHECK_CONSTRAINT = 'experience_sync_changes_change_type_check';
const typeMigrationFile = readdirSync(migrationsDir)
  .filter(name => name.endsWith('.sql'))
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- same fixed in-repo directory listing
  .filter(name => readFileSync(join(migrationsDir, name), 'utf8').includes(TYPE_CHECK_CONSTRAINT))
  .sort()
  .at(-1) as string;
// eslint-disable-next-line security/detect-non-literal-fs-filename -- same fixed in-repo directory listing
const typeMigrationRaw = readFileSync(join(migrationsDir, typeMigrationFile), 'utf8');
const typeMigration = collapse(typeMigrationRaw);
const contentsMigrationRaw = readFileSync(
  repoFile('db', 'migrations', '023-contents-delta.sql'),
  'utf8',
);
const contentsMigration = collapse(contentsMigrationRaw);
const locationVerdictMigrationRaw = readFileSync(
  repoFile('db', 'migrations', '024-location-verdicts.sql'),
  'utf8',
);
const locationVerdictMigration = collapse(locationVerdictMigrationRaw);

/**
 * The object's own gate columns. Migration 018 put them on `experiences`; since
 * #822 they are the membership's (ADR-0045 decision 7 — a kind holds the gated
 * members per member), moved there by migration 046. So 018 still adds them to
 * `experiences`, as history, while the schema file carries them on
 * `source_records` and never on `experiences` any more.
 */
const OBJECT_GATE_COLUMNS = ['curation_state', 'published_at', 'pending_change_sync_log_id'];
/** The parts' gate columns, still where 018 put them. */
const PART_GATE_COLUMNS: Array<[table: string, column: string]> = [
  ['experience_locations', 'curation_state'],
  ['experience_treasures', 'curation_state'],
  ['treasures', 'curation_state'],
];
const splitMigrationRaw = readFileSync(
  repoFile('db', 'migrations', '046-a-kind-is-its-own-table-and-a-membership-its-own-row.sql'),
  'utf8',
);
const splitMigration = collapse(renamedSince(splitMigrationRaw));

/**
 * The sources a fresh database publishes from on arrival (#2335): the World
 * Heritage list, UNESCO's own official list, the record of its components,
 * which no run of its own writes, and a curator's word on a part (#2118),
 * read already. Every other seeded source is gated.
 */
const UNGATED_SOURCES = ['UNESCO World Heritage Sites', 'World Heritage components', 'Curators'];

/** Where 018 constrained the state column: the object and its three parts. */
const STATE_TABLES = ['experiences', 'experience_locations', 'experience_treasures', 'treasures'];
/** Where the schema file constrains it today: the parts; the object's is inline on its membership. */
const PART_STATE_TABLES = STATE_TABLES.filter(table => table !== 'experiences');
const STATE_CHECK = "CHECK (curation_state IN ('pending', 'auto', 'verified'))";

/** The seed INSERTs of `01-schema.sql` — what a fresh database learns the rows from. */
const sourceSeeds = schema.match(/INSERT INTO experience_sources .*?ON CONFLICT [^;]*;/g) ?? [];

/**
 * One `CREATE TABLE` block of a collapsed file, from its opening to the `);`
 * that ends it — so a column can be asserted present or absent *in that table*
 * rather than anywhere in a file that declares the same name on three others
 * (`curation_state` lives on four tables).
 */
function createTable(sql: string, table: string): string {
  const opener = `CREATE TABLE IF NOT EXISTS ${table} (`;
  const start = sql.indexOf(opener);
  expect(start, `no CREATE TABLE ${table}`).toBeGreaterThanOrEqual(0);
  const end = sql.indexOf(');', start);
  expect(end, `unterminated CREATE TABLE ${table}`).toBeGreaterThan(start);
  return sql.slice(start, end + 2);
}
/**
 * The `experiences` block, proven whole: its readers assert *absence* (a moved
 * column must not be there), and an extraction cut short at a stray `);` would
 * pass every one of them for nothing — so the block has to reach the arbiter
 * that closes it.
 */
function experiencesTable(sql: string): string {
  const table = createTable(sql, 'experiences');
  expect(table, 'the experiences block was cut short').toContain('UNIQUE(source_id, external_id)');
  return table;
}
const membershipTable = (sql: string) => createTable(sql, 'source_records');

describe('the curation gate exists in both schema homes', () => {
  for (const [table, column] of PART_GATE_COLUMNS) {
    it(`01-schema.sql adds ${table}.${column}`, () => {
      expect(schema).toContain(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column}`);
    });

    it(`migration 018 adds ${table}.${column}`, () => {
      expect(migration).toContain(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column}`);
    });
  }

  for (const column of OBJECT_GATE_COLUMNS) {
    it(`migration 018 adds experiences.${column}, and 046 moves it onto the membership`, () => {
      // 018 is history and keeps adding the column to the object; a database
      // that runs 018 and 046 in order ends with the column on the membership
      // alone, which is what the drop asserts.
      expect(migration).toContain(`ALTER TABLE experiences ADD COLUMN IF NOT EXISTS ${column}`);
      // Delimited, because `admission` is a prefix of `admission_reason`: the
      // bare substring passes for the first with only the second dropped.
      const dropped = [`DROP COLUMN IF EXISTS ${column},`, `DROP COLUMN IF EXISTS ${column};`]
        .some(clause => splitMigration.includes(clause));
      expect(dropped, `${column} is not dropped as a clause of its own`).toBe(true);
      expect(membershipTable(splitMigration)).toContain(` ${column} `);
    });

    it(`01-schema.sql carries ${column} on the membership and not on experiences`, () => {
      // A fresh database must never get the column on `experiences` back: a
      // writer that found it there would write a state nothing reads.
      expect(schema).not.toContain(`ALTER TABLE experiences ADD COLUMN IF NOT EXISTS ${column}`);
      expect(experiencesTable(schema)).not.toContain(` ${column} `);
      expect(membershipTable(schema)).toContain(` ${column} `);
    });
  }

  it('every state column is constrained to the three states, per table, in both files', () => {
    // A column that accepts any string is a column that will eventually hold
    // 'Pending' or 'published' and silently stop matching every predicate.
    // Named per table rather than counted: four occurrences with two on one
    // table and none on another satisfies a count and leaves a column open.
    for (const table of STATE_TABLES) {
      expect(migration).toContain(`ADD CONSTRAINT ${table}_curation_state_check ${STATE_CHECK}`);
    }
    for (const table of PART_STATE_TABLES) {
      expect(schema).toContain(`ADD CONSTRAINT ${table}_curation_state_check ${STATE_CHECK}`);
    }
    // The object's state is on its membership, constrained inline where the
    // column is declared — in both files, since both declare the table.
    expect(schema).not.toContain('experiences_curation_state_check');
    for (const sql of [schema, splitMigration]) {
      expect(membershipTable(sql)).toContain(
        `curation_state VARCHAR(10) NOT NULL DEFAULT 'auto' ${STATE_CHECK}`,
      );
    }
  });

  it('seeds the museum row under its reader-facing name', () => {
    // Migration 045 renamed "Top Art Museums" to "Art Museums" (ADR-0045 §8, #818).
    // The seed is where a fresh database learns the row, so it carries the new name;
    // a seed still carrying the old one would give a fresh database the row under
    // both names. The migration written before the rename never names the new one.
    expect(sourceSeeds.length).toBeGreaterThan(0);
    expect(sourceSeeds.some(seed => seed.includes("VALUES ( 'Art Museums',"))).toBe(true);
    for (const seed of sourceSeeds) {
      expect(seed).not.toContain("'Top Art Museums'");
    }
    expect(migration).not.toContain("'Art Museums'");
  });

  it('ungates no source by an update in the schema: each seed states its gate', () => {
    // A fresh database learns every source's gate from its seed (#2335): the
    // schema adds the column gated by default, and an UPDATE of it anywhere in the
    // schema would silently overrule a seed. Migration 018's guard is its own.
    expect(schema).toContain('ALTER TABLE experience_sources ADD COLUMN IF NOT EXISTS requires_curation BOOLEAN NOT NULL DEFAULT true;');
    expect(schema).not.toMatch(/UPDATE experience_sources SET requires_curation/);
  });

  it('every seeded source decides its own gate in 01-schema.sql', () => {
    // A fresh database gets its sources from these INSERTs and never runs
    // migration 018, so a seed that omits the column takes the `true` default
    // and gates a source the migrated database publishes from — the two homes
    // agreeing about columns while disagreeing about behaviour.
    const seeds = sourceSeeds;
    // Every seed must be captured, or a future one written without ON CONFLICT
    // would slip past the loop below without failing anything.
    expect(seeds.length).toBe((schema.match(/INSERT INTO experience_sources/g) ?? []).length);
    expect(seeds.length).toBeGreaterThan(0);
    for (const seed of seeds) {
      expect(seed).toContain('requires_curation');
    }
    // Naming the column is not enough: what the seed passes is the gate a fresh
    // database runs with. Every place source is gated on arrival but the World
    // Heritage list, UNESCO's own official list, and its components' record, a
    // record in a whole that offers nothing to hold back (#2335, ADR-0156,
    // ADR-0198), and which fills no kind.
    for (const seed of seeds) {
      const name = /VALUES \( (?:\d+, )?'([^']+)'/.exec(seed)?.[1];
      expect(name, `a seed names no source: ${seed.slice(0, 80)}`).toBeDefined();
      const gated = !UNGATED_SOURCES.includes(name!);
      expect(seed, `${name} is seeded ${gated ? 'ungated' : 'gated'}`).toMatch(gated ? /, true, \(SELECT|, true, \d+ ?\)/ : /, false, \(SELECT|, false, NULL,|, false, \d+ ?\)/);
    }
  });

  it('every seeded source declares the scheme of its ids in 01-schema.sql (ADR-0198)', () => {
    // The column has no default: a seed that left it out would fail on a fresh
    // database, and one that named the wrong scheme would hold its records to
    // the wrong shape. The World Heritage list knows a property by its number
    // and a component by its reference, a curator's word carries a curator's
    // key, and every other seeded source is a Wikidata one.
    for (const seed of sourceSeeds) {
      const name = /VALUES \( (?:\d+, )?'([^']+)'/.exec(seed)![1];
      const schemes: Record<string, string> = {
        'UNESCO World Heritage Sites': 'whc-site', 'World Heritage components': 'whc-component', Curators: 'curator',
      };
      const scheme = schemes[name] ?? 'wikidata';
      expect(seed, `${name} declares no id scheme`).toContain('kind_id, id_scheme)');
      expect(seed, `${name} is seeded under another scheme`).toContain(`, '${scheme}' ) ON CONFLICT`);
    }
  });

  it('the migration is not defeated by how it is invoked', () => {
    // db/migrations/README.md: psql exits 0 when a statement in a piped script
    // fails, so the file sets this itself rather than trusting the caller.
    expect(migrationLines).toMatch(/^\\set ON_ERROR_STOP on$/m);
  });
});

/**
 * Every word a run's changeset can use, in both schema homes.
 *
 * `experience_sync_changes.change_type` is a CHECK, and `recordSyncChanges`
 * writes a run's whole per-object record as one batched INSERT — so a single row
 * whose type the list does not carry loses the **entire** breakdown for that run,
 * and the admin is left with a "per-object record could not be written" alert
 * beside real counters and nothing to read. Exactly the screen #519 exists to
 * fix, empty.
 *
 * The homes are SQL: the inline CHECK, and the DROP/ADD that re-applies to an
 * existing database — plus the newest type migration, for a database that gets
 * only the migration. Widen some of them and a fresh database accepts a value a
 * migrated one rejects, invisible until a real run hits it.
 *
 * The TypeScript side — `ChangeRecord.changeType`, what the recorder will insert,
 * and the `type` filter's zod enum, what the admin API will accept — reads the
 * list from `schema.generated.ts` (`CHECK_VALUES`, `CheckValue`), which
 * `db:types:check` holds against `01-schema.sql`; a tenth word there is a
 * compile error rather than a lost changeset, and nothing here needs to read
 * those files as text.
 */
describe('the changeset accepts every type a run records', () => {
  const CHANGE_TYPES = [
    'created', 'updated', 'conflict',
    // #519 — the gate refused the write, and a verdict is waiting. Distinct from
    // 'conflict', which is a claim a person made on purpose.
    'held',
    // ADR-0026 — every field came through and what the object holds moved. Also
    // distinct from 'conflict', and for a sharper reason: without a word of its own
    // such a row *was* written as `conflict`, so the admin report's `?type=conflict`
    // filter answered with a disagreement that never happened.
    'contents',
    'missing', 'returned', 'failed', 'filtered',
  ];
  const quoted = CHANGE_TYPES.map(type => `'${type}'`).join(', ');
  const typeCheck = `CHECK (change_type IN (${quoted}))`;

  it('01-schema.sql names them in both of its two copies', () => {
    // Counted, because `toContain` is satisfied by either copy alone, and the
    // inline one is the only thing a fresh database ever reads.
    expect(schema.split(typeCheck)).toHaveLength(3);
  });

  it('the newest type migration names the same list', () => {
    expect(typeMigration).toContain(typeCheck);
  });

  it('the newest type migration is not defeated by how it is invoked', () => {
    expect(typeMigrationRaw).toMatch(/^\\set ON_ERROR_STOP on$/m);
  });

  it('the newest type migration re-adds the constraint it drops, so either file may run first', () => {
    // A bare ADD would fail on a database `01-schema.sql` reached first, and a
    // bare DROP would leave the column unconstrained. The pair is what makes both
    // orders, and any number of re-applications, come out the same.
    const drop = 'ALTER TABLE experience_sync_changes DROP CONSTRAINT IF EXISTS experience_sync_changes_change_type_check;';
    expect(typeMigration).toContain(drop);
    expect(typeMigration).toContain(
      `ALTER TABLE experience_sync_changes ADD CONSTRAINT experience_sync_changes_change_type_check ${typeCheck}`,
    );
    expect(typeMigration.indexOf(drop)).toBeLessThan(typeMigration.indexOf(typeCheck));
  });
});

/**
 * Every action a curator's write records, in both schema homes.
 *
 * `experience_curation_log.action` is a CHECK, so an endpoint writing a value
 * the list does not carry does not merely lose its audit row — the insert sits
 * inside the write's own transaction, so the whole decision rolls back. That
 * makes the list part of the contract of every curator endpoint, and adding an
 * action a code change alone.
 */
describe('the curation log accepts every action a curator endpoint writes', () => {
  const ACTIONS = [
    'created', 'rejected', 'unrejected', 'edited', 'added_to_region', 'removed_from_region',
    'marked_former', 'marked_lost', 'state_restored', 'accepted_source',
    // What POST /:id/decline-source records: a curator standing by their own value,
    // which without a row of its own is the absence of an action and leaves no trace.
    // Beside its opposite, because the SQL lists it there and this is a literal
    // comparison — the list's *order* is part of what the two files must agree on.
    'declined_source',
    // What POST /:id/decline-held records (#722): a curator saying "not this" to
    // a value a source's *gate* held, where nobody claimed anything. Beside
    // its neighbour above because the SQL lists it there, and a separate action
    // because a history that showed one word for both would not say which
    // question was answered.
    'declined_held',
    'missing_dismissed', 'admission_confirmed', 'admission_overridden',
    // ADR-0025 § 4.4 — what POST /:id/publish records.
    'published',
    // A verdict about one point inside the object, not about the object
    // (ADR-0026, #541). Prefixed, so a trail cannot read a component's departure
    // as the whole site's — the four mirror the four above them one for one, the
    // restore included, because a location verdict has to stay correctable for the
    // same reason an experience's does.
    'location_marked_former', 'location_marked_lost',
    'location_state_restored', 'location_missing_dismissed',
    // A correction to the point itself rather than a verdict about its standing:
    // the name it is listed under, or where it actually is. It could not exist
    // before contents carried claims (migration 027), because until then the next
    // run took the correction back and there was nothing to record.
    'location_edited',
    // The same correction to a work rather than to a point (#720): who made it,
    // what it is called, when. Its own action, and not `location_edited` widened,
    // because a trail that said "edited a part" would not say which kind of part
    // — a work is shared by every museum holding it, and a point is not.
    'work_edited',
    // A person's no to what a gated source proposed (#852, ADR-0053): keeping
    // out an object nobody has passed — one word apart from confirming a rule's
    // refusal, because a history has to tell "agreed with the rule" from
    // "turned it down myself" — and turning down the unread points and works
    // under an object, which stay hidden and stop being asked about.
    'arrival_refused', 'contents_refused',
    // And the way back from the second of those (#859): a curator asking again
    // about a point or work they had turned down. Named after `unrejected`
    // rather than after the `*_restored` verdicts, which belong to a point the
    // source stopped offering and read as "a reader sees it now" — this one
    // only puts the question back.
    'contents_unrefused',
    // Two rows that are one place made one, and that taken back (#1247,
    // ADR-0086): written on both places' histories, the first with no curator
    // where the catalogue merged two places sharing a Wikidata item.
    'merged', 'merge_undone',
    // A curator's choice between two data sources' views of a place (#1246).
    'views_chosen',
    // A curator's answer to the candidate Wikidata items the finder proposed
    // for a serial site's components (#1272): the ones confirmed and the ones
    // turned down, in one act.
    'component_items_answered',
    // And one of them taken back (#1317): the item and the claim off the
    // point, the candidate left turned down.
    'component_item_taken_back',
    // A pin one unread batch answer made, released once a curator had read the
    // list (#1365, ADR-0096): the rule's verdict written in its place.
    'admission_pin_released',
    // A curator's pin kept over a run that asked about it again (#1367): the
    // pin now answers what the run says, until a run says something else.
    // Its other answer, letting the rule decide, is the release above.
    'admission_pin_kept',
    // A pin a curator handed back with no question asked (#1369): the claim
    // off, and the next run of the source decides.
    'admission_pin_handed_back',
    // A curator's answer to two near places with similar names (#1249): one
    // place, which ran the merge the `merged` row records; two places; or one
    // part of the other, with which. Written on the place that stays.
    'merge_proposal_answered',
    // A curator's answer to a run's question about an offered place with
    // nothing to see (#1770): refused from the kind, or kept.
    'visit_question_answered',
    // A curator's word on one of a place's identifiers (#1896, ADR-0143
    // decision 5): it names the place, only refers to it, is taken off, or
    // is the sources' to decide again.
    'identifier_settled',
    // One kind's membership separated into a place of its own (ADR-0144,
    // #1885): written on both places' histories, the way back from a merge or
    // a run's join that a shared identifier misled.
    'separated',
    // A published place taken out of one of its kinds from its own card, with
    // no question asked (#2022): the membership's refusal, pinned.
    'kept_out',
    // A near pair's part of or two places taken back from the history
    // (#1991, ADR-0150): the pair open again, never answered by the pass again.
    'merge_proposal_taken_back',
    // A place put into a kind no run offers it in, from its own card (#2035):
    // the membership admitted, published and pinned.
    'kind_added',
    // A site's curator said whether a find comes from the site (#2242): a
    // proposal confirmed or refused, or a confirmed link taken back.
    'find_site_answered', 'crowding_answered',
    // A curator's word on a place in a whole (#2118): a part added, taken
    // out, or put back after it was kept out, on both places' histories.
    'part_added', 'part_taken_out', 'part_put_back',
    // A list line moved from the place that held it to the place it names
    // (#2527), on all three places' histories.
    'part_replaced',
    // A curator's answer to a list of a place's dates a run held back (#2649).
    'held_period_answered',
    // A curator's answer to a closure or a season OpenStreetMap proposed, and
    // a confirmed one ended, corrected or removed from the curate dialog (#2649).
    'time_proposal_answered', 'closure_changed', 'season_changed',
    // A run that refuses a membership it had admitted, which asks the curator
    // again: the catalogue's own act, naming the run (#2650).
    'admission_changed',
  ];
  const quoted = ACTIONS.map(action => `'${action}'`).join(', ');
  const actionCheck = `CHECK (action IN (${quoted}))`;

  it('01-schema.sql names them in both of its two copies', () => {
    // The file states the list twice on purpose: once inline, for a fresh
    // database, and once as a DROP/ADD, for an existing one being re-applied.
    // Widening only the second leaves a fresh database with the old list —
    // until the ALTER two lines later happens to fix it, which makes the inline
    // copy look optional and is exactly how it would come to drift. Counted,
    // because `toContain` is satisfied by either one alone.
    expect(schema.split(actionCheck)).toHaveLength(3);
  });

  it('the newest action migration names the same list', () => {
    expect(publishMigration).toContain(actionCheck);
  });

  it('the newest action migration is not defeated by how it is invoked', () => {
    // A migration the SQL gate reads (scripts/sql-gate/targets.mjs) is parsed as SQL, so it holds no
    // psql meta-command and stops on an error by the flag db:migrate applies every file under; an
    // older one sets the flag itself (db/migrations/README.md).
    const firstTarget = Number(/FIRST_TARGET_MIGRATION = (\d+)/.exec(readFileSync(repoFile('scripts', 'sql-gate', 'targets.mjs'), 'utf8'))?.[1]);
    if (Number.parseInt(actionMigrationFile, 10) >= firstTarget) {
      expect(publishMigrationLines).not.toMatch(/^\\/m);
      expect(readFileSync(repoFile('scripts', 'db-migrate.sh'), 'utf8')).toContain('-v ON_ERROR_STOP=1');
    } else {
      expect(publishMigrationLines).toMatch(/^\\set ON_ERROR_STOP on$/m);
    }
  });

  it('the newest action migration re-adds the constraint it drops, so either file may run first', () => {
    // A bare ADD would fail on a database `01-schema.sql` reached first, and a
    // bare DROP would leave the column unconstrained. The pair is what makes
    // both orders, and any number of re-applications, come out the same.
    const drop = 'ALTER TABLE experience_curation_log DROP CONSTRAINT IF EXISTS experience_curation_log_action_check;';
    expect(publishMigration).toContain(drop);
    expect(publishMigration).toContain(
      `ALTER TABLE experience_curation_log ADD CONSTRAINT experience_curation_log_action_check ${actionCheck}`,
    );
    expect(publishMigration.indexOf(drop)).toBeLessThan(publishMigration.indexOf(actionCheck));
  });
});

/**
 * How the turned-down list finds its rows, in both schema homes (#859).
 *
 * The review page's third answered list asks, per object, whether it holds a part
 * a curator turned down. Without the pair below that question is a sequential scan
 * of every point and every link in the catalogue per page of the queue — and it is a question asked
 * on every read of the page, since the list's count is stated whether or not anyone
 * opens it. Indexes drift the way columns do and nothing else compares the two files.
 */
describe('a turned-down part is indexed in both schema homes', () => {
  const pointsIndex =
    'CREATE INDEX IF NOT EXISTS idx_experience_locations_refused '
    + 'ON experience_locations(experience_id) WHERE refused_at IS NOT NULL;';
  const worksIndex =
    'CREATE INDEX IF NOT EXISTS idx_experience_treasures_refused '
    + 'ON experience_treasures(experience_id) WHERE refused_at IS NOT NULL;';

  it('both files index the refused points the same way, partially', () => {
    // Partial for the reason every other mark's index is: the column is NULL on
    // all but a handful of rows, and no read wants the unmarked ones through it.
    expect(schema).toContain(pointsIndex);
    expect(refusedIndexMigration).toContain(pointsIndex);
  });

  it('both files index the refused work links the same way', () => {
    // The other half of the same list, and it has to arrive with the first:
    // a card that lists points quickly and works slowly is one slow card.
    expect(schema).toContain(worksIndex);
    expect(refusedIndexMigration).toContain(worksIndex);
  });
});

/**
 * Where a held withdrawal is recorded, in both schema homes.
 *
 * One nullable self-reference on `experience_locations`, carried by the arrival
 * and naming the point it replaces. Absent from either file, a gated run writes
 * the pairing into a column that is not there and the whole location write for
 * that experience rolls back on every sync — which is the loudest possible
 * failure and still worth a text-level guard, because the two files are edited
 * separately and nothing else compares them.
 */
describe('a held withdrawal has a column in both schema homes', () => {
  const addColumn =
    'ALTER TABLE experience_locations ADD COLUMN IF NOT EXISTS ' +
    'withdrawal_deferred_for_location_id INTEGER REFERENCES experience_locations(id) ' +
    'ON DELETE SET NULL;';

  it('both files add the column, with the same reference behaviour', () => {
    // `ON DELETE SET NULL` and not `CASCADE`, stated as one literal so the two
    // cannot drift: cascading would make deleting the point a curator wants gone
    // delete the arrival that replaces it — the row a reader is waiting for.
    // `ADD COLUMN IF NOT EXISTS` carries the REFERENCES inside it, so a second
    // application adds neither the column nor a duplicate constraint, whichever
    // file reached the database first.
    expect(schema).toContain(addColumn);
    expect(deferralMigration).toContain(addColumn);
  });

  it('both files index it the same way, partially', () => {
    // The withdrawal statement asks, for each stored row, whether anything is
    // waiting on it — a predicate with no `experience_id` to narrow it, so
    // without this index every changed object of every run scans the table.
    // Partial because the column is NULL on every row today and every query
    // asks only about the ones that are not.
    const index =
      'CREATE INDEX IF NOT EXISTS idx_experience_locations_deferred_withdrawal ' +
      'ON experience_locations(withdrawal_deferred_for_location_id) ' +
      'WHERE withdrawal_deferred_for_location_id IS NOT NULL;';
    expect(schema).toContain(index);
    expect(deferralMigration).toContain(index);
  });

  it('migration 020 is not defeated by how it is invoked', () => {
    // db/migrations/README.md: psql exits 0 when a statement in a piped script
    // fails, so the file sets this itself rather than trusting the caller.
    expect(deferralMigrationRaw).toMatch(/^\\set ON_ERROR_STOP on$/m);
  });

  it('nothing on experiences can move a column out from under the upsert', () => {
    // The object upsert reads the row it is about to write under a lock it
    // takes first, and its `RETURNING` reads the post-write tuple to label the
    // changeset (`experienceUpsert.ts`). A BEFORE trigger on `experiences` that
    // touched a content column would make what the changeset reports describe
    // a different row version than the one the statement acted on — the shape
    // of #519, with nothing failing.
    //
    // So a trigger on `experiences` fires AFTER the row is written, which can
    // change other tables and never the row: the identifier registry's, which
    // follows a merge (`place_identifiers_follow_place`, ADR-0143). Asserted
    // rather than assumed, because the invariant lives nowhere else in code and
    // the next person to add a trigger here has no reason to know it exists.
    // `OR REPLACE` is optional in the grammar, and the first version of this
    // guard split on the literal `CREATE OR REPLACE TRIGGER` — so a plain
    // `CREATE TRIGGER … ON experiences` produced no segment, the loop body ran
    // zero times, and the test passed by inspecting nothing. Every trigger in
    // the file happens to carry `OR REPLACE`, which is exactly what made the
    // hole invisible: green for the right reason today, green for the wrong one
    // the moment someone writes the other form.
    // Sliced rather than matched with a lazy quantifier: `[\s\S]*?` over a
    // 2000-line file is what `security/detect-unsafe-regex` objects to, and it
    // is right that a guard about safety should not itself be the backtracking
    // risk. Each `CREATE … TRIGGER` is found by a bounded pattern and its
    // definition read forward to the `EXECUTE FUNCTION` that ends it.
    // Literal spaces, not `\s+`: this file's `schema` already has its
    // whitespace collapsed (see the header), and `\s+(?:…\s+)?` is the nested
    // quantifier `security/detect-unsafe-regex` objects to — fairly, since a
    // guard about safety should not be the backtracking risk in the file.
    const starts = [...schema.matchAll(/CREATE (?:OR REPLACE )?TRIGGER\b/g)];
    const definitions = starts.map((match) => {
      const from = match.index ?? 0;
      const end = schema.indexOf('EXECUTE FUNCTION', from);
      return schema.slice(from, end === -1 ? schema.length : end);
    });

    // Every start yielded a definition, because the previous version's own
    // guard — "at least one was found" — proves that *some* trigger exists
    // rather than that the one just added is among them.
    expect(definitions.length, 'no trigger definitions found at all — has the schema moved?')
      .toBe(starts.length);
    expect(definitions.length).toBeGreaterThan(0);

    const onPlaces = definitions.filter(definition => /\bON experiences\b/.test(definition));
    for (const definition of onPlaces) {
      expect(definition, `a trigger fires on experiences before the row is written: ${definition.slice(0, 120)}`)
        .toMatch(/ AFTER /);
    }
  });
});

/**
 * Where a run records what the object holds, in both schema homes (ADR-0026).
 *
 * Missing from `01-schema.sql`, a fresh database takes every insert of a run that
 * moved any contents and fails on an unknown column — every object of every run,
 * since the recorder names the column unconditionally. Missing from the migration,
 * the dev database does the same while a fresh one is fine, which is the harder
 * direction to find.
 */
describe('the contents delta has a column in both schema homes', () => {
  const addColumn = 'ALTER TABLE experience_sync_changes ADD COLUMN IF NOT EXISTS contents JSONB;';

  it('both files add the column', () => {
    // Stated as an ALTER in `01-schema.sql` as well as in the CREATE TABLE:
    // `CREATE TABLE IF NOT EXISTS` is a no-op on a database that already holds
    // the table, so re-applying that file is the only way an existing database
    // gains a column and the ALTER is what carries it.
    expect(schema).toContain(addColumn);
    expect(contentsMigration).toContain(addColumn);
  });

  it('both files say what NULL means, because the data cannot', () => {
    // A row written before this column existed is indistinguishable from a run
    // that moved nothing, and only one of those is true. Nothing can be
    // backfilled — `experience_locations.created_at` was overwritten wholesale on
    // 2026-08-04 — so the column comment is where that warning lives, in both
    // files, or a later reader counts absent deltas as quiet runs.
    for (const sql of [schema, contentsMigration]) {
      expect(sql).toContain('COMMENT ON COLUMN experience_sync_changes.contents IS');
      expect(sql).toContain('NULL means the run recorded nothing here');
    }
  });

  it('the column is added before it is commented on', () => {
    // On a database that already holds the table, the COMMENT is the statement
    // that would fail: the column reaches it through the ALTER above, and a file
    // that commented first would abort there and never run the ALTER at all.
    for (const sql of [schema, contentsMigration]) {
      expect(sql.indexOf(addColumn))
        .toBeLessThan(sql.indexOf('COMMENT ON COLUMN experience_sync_changes.contents'));
    }
  });

  it('migration 023 is not defeated by how it is invoked', () => {
    // db/migrations/README.md: psql exits 0 when a statement in a piped script
    // fails, so the file sets this itself rather than trusting the caller.
    expect(contentsMigrationRaw).toMatch(/^\\set ON_ERROR_STOP on$/m);
  });
});

/**
 * A curator's verdict on a point, in both schema homes (ADR-0026, #541).
 *
 * Five columns and two constraints, mirroring the axes `experiences` has carried
 * since ADR-0020. Absent from either file, the endpoint writes to a column that is
 * not there and every verdict 500s — loud, but only for whoever runs the file that
 * lacks them, which is how the dev database and a fresh one come to disagree.
 */
describe('a point has verdict columns in both schema homes', () => {
  const VERDICT_COLUMNS: Array<[column: string, definition: string]> = [
    ['source_membership', "VARCHAR(10) NOT NULL DEFAULT 'present'"],
    ['existence', "VARCHAR(10) NOT NULL DEFAULT 'extant'"],
    ['state_decided_by', 'INTEGER REFERENCES users(id)'],
    ['state_decided_at', 'TIMESTAMPTZ'],
    ['state_note', 'TEXT'],
  ];

  for (const [column, definition] of VERDICT_COLUMNS) {
    it(`both files add experience_locations.${column}`, () => {
      const addColumn =
        `ALTER TABLE experience_locations ADD COLUMN IF NOT EXISTS ${column} ${definition};`;
      expect(schema).toContain(addColumn);
      expect(locationVerdictMigration).toContain(addColumn);
    });
  }

  it('both files constrain the two axes to the same words an experience uses', () => {
    // A column accepting any string is one that eventually holds 'Former', which
    // silently stops matching every predicate. The words are shared with
    // `experiences` on purpose: one vocabulary for the same two questions.
    for (const sql of [schema, locationVerdictMigration]) {
      expect(sql).toContain(
        'ALTER TABLE experience_locations ADD CONSTRAINT experience_locations_source_membership_check '
        + "CHECK (source_membership IN ('present', 'former'))",
      );
      expect(sql).toContain(
        'ALTER TABLE experience_locations ADD CONSTRAINT experience_locations_existence_check '
        + "CHECK (existence IN ('extant', 'lost'))",
      );
    }
  });

  it('both files carry the rules the two axes have nowhere else', () => {
    // Neither rule is expressible as a constraint, and neither lives anywhere a
    // person reading `\d+ experience_locations` can reach — so the column comment
    // is the whole of it, in both files. The restore clause is the string most
    // prone to drift: a spelling that claims a curator is the only writer, or
    // one that credits the `returned` arm alone, is wrong and reads fine.
    // Pinning the phrase and not the sentence, because the wording
    // will keep being improved and the rule must not move under it.
    for (const sql of [schema, locationVerdictMigration]) {
      expect(sql).toContain('COMMENT ON COLUMN experience_locations.source_membership IS');
      expect(sql).toContain('sets it back to present, wherever that point is');
      expect(sql).toContain('what a reader sees also needs existence <> lost');
      expect(sql).toContain('COMMENT ON COLUMN experience_locations.existence IS');
      expect(sql).toContain('Independent of whether the source still lists it.');
    }
  });

  it('both files index the points still waiting for a verdict', () => {
    // The queue asks for exactly these rows on every page load, and the predicate
    // has no experience_id to narrow it. Partial for the same reason as the
    // experience-level pair: the answered rows are the rare ones and no read asks
    // for them alone.
    const index =
      'CREATE INDEX IF NOT EXISTS idx_experience_locations_undecided '
      + 'ON experience_locations(experience_id) '
      + "WHERE missing_since IS NOT NULL AND source_membership = 'present' AND existence = 'extant';";
    expect(schema).toContain(index);
    expect(locationVerdictMigration).toContain(index);
  });

  it('the four location actions are in every copy of the log CHECK', () => {
    // Two copies live in 01-schema.sql — the CREATE TABLE and the drop/add ALTER —
    // and a fresh database takes the first. A verdict whose action the CHECK
    // rejects rolls back the whole endpoint, audit insert and all.
    for (const action of [
      'location_marked_former', 'location_marked_lost',
      'location_state_restored', 'location_missing_dismissed',
    ]) {
      // Counted by splitting rather than with a built regex: a non-literal pattern
      // is what `security/detect-non-literal-regexp` objects to, and a guard about
      // the schema has no business being the exception.
      expect(schema.split(`'${action}'`)).toHaveLength(3);
      expect(locationVerdictMigration).toContain(`'${action}'`);
    }
  });

  it('migration 024 is not defeated by how it is invoked', () => {
    expect(locationVerdictMigrationRaw).toMatch(/^\\set ON_ERROR_STOP on$/m);
  });
});

/**
 * A work's link is marked, not deleted, and a run says when it withdrew nothing
 * (ADR-0044, #588). Two columns in one migration because they are one decision:
 * the mark is only safe behind the coverage floor, and the floor's refusal has to
 * land somewhere a person reads — a run that marked nothing because it saw too
 * little is not a run that found nothing to mark.
 */
describe('a withdrawn link and a skipped withdrawal have columns in both schema homes', () => {
  const withdrawalMigrationRaw = readFileSync(
    repoFile('db', 'migrations', '041-a-work-is-marked-not-deleted.sql'),
    'utf8',
  );
  const withdrawalMigration = collapse(withdrawalMigrationRaw);
  const markColumn =
    'ALTER TABLE experience_treasures ADD COLUMN IF NOT EXISTS missing_since TIMESTAMPTZ;';
  const reasonColumn =
    'ALTER TABLE experience_sync_logs ADD COLUMN IF NOT EXISTS withdrawal_skipped_reason TEXT;';
  const offeredIndex =
    'CREATE INDEX IF NOT EXISTS idx_experience_treasures_offered '
    + 'ON experience_treasures(experience_id) WHERE missing_since IS NULL;';

  it('both files add the mark on a link', () => {
    expect(schema).toContain(markColumn);
    expect(withdrawalMigration).toContain(markColumn);
  });

  it('both files add the reason on a run', () => {
    expect(schema).toContain(reasonColumn);
    expect(withdrawalMigration).toContain(reasonColumn);
  });

  it('both files index the links still offered, the way the points are indexed', () => {
    // Every reader-facing read of a museum's works now carries the predicate, and
    // the withdrawal arm asks it per museum on every run. Partial, because no
    // read asks for the marked rows alone.
    expect(schema).toContain(offeredIndex);
    expect(withdrawalMigration).toContain(offeredIndex);
  });

  /**
   * The one COMMENT statement for a column, so a phrase is asserted inside it
   * and not anywhere. Cut out with string searches rather than a built regex,
   * for the reason the action-list guard above counts by splitting: a
   * non-literal pattern is what `detect-non-literal-regexp` objects to, and a
   * guard about the schema has no business being the exception. The literal
   * ends at the first `';` — an escaped quote inside it is `''`, never `';`.
   */
  function commentOn(sql: string, column: string): string {
    const opener = `COMMENT ON COLUMN ${column} IS '`;
    const start = sql.indexOf(opener);
    expect(start, `no COMMENT ON COLUMN ${column}`).toBeGreaterThanOrEqual(0);
    const end = sql.indexOf("';", start + opener.length);
    expect(end, `unterminated COMMENT ON COLUMN ${column}`).toBeGreaterThan(start);
    return sql.slice(start, end + 2);
  }

  it('both files say the mark is an observation and the reason is a refusal, each on its own column', () => {
    // The two columns most likely to be misread: a link's missing_since looks
    // like a verdict and is not, and a NULL reason looks like "nothing left" and
    // means only that nothing was refused. Each phrase is asserted inside its
    // own statement: a point's missing_since carries the first phrase too, so a
    // file-wide match would stay green after the link's comment lost it.
    for (const sql of [schema, withdrawalMigration]) {
      expect(commentOn(sql, 'experience_treasures.missing_since'))
        .toContain('A machine observation, not a verdict');
      expect(commentOn(sql, 'experience_sync_logs.withdrawal_skipped_reason'))
        .toContain('worksCoverageSkipReason()');
    }
  });

  it('each column is added before it is commented on', () => {
    for (const sql of [schema, withdrawalMigration]) {
      expect(sql.indexOf(markColumn))
        .toBeLessThan(sql.indexOf('COMMENT ON COLUMN experience_treasures.missing_since'));
      expect(sql.indexOf(reasonColumn))
        .toBeLessThan(sql.indexOf('COMMENT ON COLUMN experience_sync_logs.withdrawal_skipped_reason'));
    }
  });

  it('migration 041 is not defeated by how it is invoked', () => {
    expect(withdrawalMigrationRaw).toMatch(/^\\set ON_ERROR_STOP on$/m);
  });
});

/**
 * A kind and a place's membership in it, in both schema homes (ADR-0045
 * decision 4, #822).
 *
 * Two tables and a column, plus six columns that *left* `experiences` for the
 * membership. The direction is what makes this guard worth having: a column
 * added to one home and forgotten in the other is loud, but a column dropped
 * from the migration and quietly kept by the schema file gives a fresh database
 * an `admission` on the place that no reader asks and every writer of the
 * membership ignores — the two homes agreeing about the new table while
 * disagreeing about where the verdict lives.
 */
describe('a kind and a membership exist in both schema homes', () => {
  // admission_reason moved with them, and migration 276 dropped it for a code and its figures (#2650).
  const MOVED_COLUMNS = [
    'admission',
    'curation_state', 'published_at', 'pending_change_sync_log_id',
  ];
  // Kind 3 under the name each file seeds it by: migration 144 renamed it
  // Public art (#1807), and the schema file seeds the new name.
  const kindSeed = (third: string) =>
    "INSERT INTO experience_kinds (id, name, display_priority) VALUES "
    + `(1, 'World Heritage Sites', 1), (2, 'Art Museums', 2), (3, '${third}', 3) `
    + 'ON CONFLICT (name) DO NOTHING;';

  it('both files create the kinds table and seed the kinds under the sources\' ids', () => {
    // The ids are the contract: `kindColors.ts` keys a colour on the kind's id
    // and the sync services key on the source's, and the seed is what keeps a
    // fresh database's kinds under the same numbers as its sources, so the two
    // readings land on the same colour. Explicit ids need the sequence moved
    // past them, in both files, or the next kind collides with the last seeded.
    for (const [sql, third] of [[schema, 'Public art'], [splitMigration, 'Public Art & Monuments']] as const) {
      expect(createTable(sql, 'experience_kinds')).toContain('name VARCHAR(255) NOT NULL UNIQUE');
      expect(sql).toContain(kindSeed(third));
      expect(sql).toContain("SELECT setval('experience_kinds_id_seq'");
    }
  });

  it('both files give every source the kind it fills', () => {
    // `ADD COLUMN IF NOT EXISTS` for a database that predates the column; the
    // schema file also declares it inline for a fresh one, and its seeds name
    // it — a seed without it would leave a source filling nothing.
    const addColumn =
      'ALTER TABLE experience_sources ADD COLUMN IF NOT EXISTS kind_id INTEGER REFERENCES experience_kinds(id);';
    expect(schema).toContain(addColumn);
    expect(splitMigration).toContain(addColumn);
    expect(createTable(schema, 'experience_sources')).toContain('kind_id INTEGER REFERENCES experience_kinds(id)');
    // A source fills a kind, but one whose records place a part in a whole
    // (ADR-0198): migration 046 required the kind, and the schema file now
    // holds a source to one or the other.
    for (const seed of sourceSeeds) {
      expect(seed).toContain('kind_id');
      expect(seed).toMatch(/\(SELECT id FROM experience_kinds WHERE name = '[^']+'\)|, NULL, '(whc-component|curator)' \)/);
    }
    expect(splitMigration).toContain('ALTER TABLE experience_sources ALTER COLUMN kind_id SET NOT NULL');
    expect(schema).toContain(
      "CHECK ((kind_id IS NULL) = (id_scheme IN ('whc-component', 'wikidata-statement', 'curator')))",
    );
  });

  it('both files declare the membership table with the same key', () => {
    // One membership per (place, kind): the row a merge moves (ADR-0046
    // decision 5) and a kind's count counts (decision 8). The schema file's
    // kind is nullable since a record may place its place in a whole instead
    // (ADR-0198), which a check holds to one of the two.
    expect(membershipTable(splitMigration)).toContain('kind_id INTEGER NOT NULL REFERENCES experience_kinds(id)');
    expect(membershipTable(schema)).toContain('kind_id INTEGER REFERENCES experience_kinds(id)');
    expect(membershipTable(schema)).toContain('CONSTRAINT source_records_kind_or_whole CHECK (num_nonnulls(kind_id, whole_id) = 1)');
    for (const sql of [schema, splitMigration]) {
      const table = membershipTable(sql);
      expect(table).toContain('experience_id INTEGER NOT NULL REFERENCES experiences(id) ON DELETE CASCADE');
      expect(table).toContain('source_id INTEGER NOT NULL REFERENCES experience_sources(id) ON DELETE CASCADE');
      expect(table).toContain("admission VARCHAR(10) NOT NULL DEFAULT 'admitted' CHECK (admission IN ('admitted', 'refused'))");
      expect(table).toContain("curated_fields JSONB NOT NULL DEFAULT '[]'::jsonb");
      expect(table).toContain('pending_change_sync_log_id INTEGER REFERENCES experience_sync_logs(id) ON DELETE SET NULL');
      expect(table).toContain('UNIQUE (experience_id, kind_id)');
    }
  });

  for (const column of MOVED_COLUMNS) {
    it(`${column} is the membership's, and no longer the place's, in both files`, () => {
      for (const sql of [schema, splitMigration]) {
        expect(membershipTable(sql)).toContain(` ${column} `);
      }
      expect(experiencesTable(schema)).not.toContain(` ${column} `);
      expect(schema).not.toContain(`ALTER TABLE experiences ADD COLUMN IF NOT EXISTS ${column}`);
      // Delimited, because `admission` is a prefix of `admission_reason`: the
      // bare substring passes for the first with only the second dropped.
      const dropped = [`DROP COLUMN IF EXISTS ${column},`, `DROP COLUMN IF EXISTS ${column};`]
        .some(clause => splitMigration.includes(clause));
      expect(dropped, `${column} is not dropped as a clause of its own`).toBe(true);
    });
  }

  it('admission_reason left the place for the membership, and the membership holds a code instead', () => {
    expect(membershipTable(splitMigration)).toContain(' admission_reason ');
    expect(membershipTable(schema)).not.toContain(' admission_reason ');
    expect(experiencesTable(schema)).not.toContain(' admission_reason ');
  });

  it('the migration trims the moved key out of the catch-all proposals too, not only the dotted entries', () => {
    // A card filed before ADR-0039 carries one `metadata` entry whose payloads
    // are the whole object; publishing spreads `new` over the stored object, so
    // a key left inside it would come straight back onto the place the step
    // above just cleared. Both sides, and only where the side is an object, so
    // a null side stays null rather than becoming `{"old": null}`.
    expect(splitMigration).toContain("CASE WHEN f->>'field' = 'metadata' THEN f");
    expect(splitMigration).toContain("jsonb_build_object('old', (f->'old') - 'admittedFor')");
    expect(splitMigration).toContain("jsonb_build_object('new', (f->'new') - 'admittedFor')");
    expect(splitMigration).toContain("WHEN jsonb_typeof(f->'old') = 'object'");
    expect(splitMigration).toContain("AND ((f->'old') ? 'admittedFor' OR (f->'new') ? 'admittedFor')");
  });

  it('the migration backfills only while the moved columns still exist', () => {
    // A second run, or a run after the schema file was re-applied first, finds
    // the columns gone; the guard is what lets the file be re-runnable rather
    // than fail on `e.admission` at step 4.
    expect(splitMigration).toContain(
      "IF EXISTS ( SELECT 1 FROM information_schema.columns WHERE table_name = 'experiences' AND column_name = 'admission' ) THEN INSERT INTO source_records",
    );
    expect(splitMigration.indexOf('INSERT INTO source_records'))
      .toBeLessThan(splitMigration.indexOf('DROP COLUMN IF EXISTS admission'));
  });

  it('the migration refuses a place without a membership, or one keyed on another source', () => {
    // The two facts every reader now rests on, checked before COMMIT rather
    // than discovered by a reader that hides every place at once.
    expect(splitMigration).toContain('hold no membership after the backfill');
    expect(splitMigration).toContain('name a source other than the one their row is keyed on');
  });

  it('migration 046 is not defeated by how it is invoked', () => {
    expect(splitMigrationRaw).toMatch(/^\\set ON_ERROR_STOP on$/m);
  });
});
