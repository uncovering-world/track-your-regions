# ADR-0227: A slice's schema lives in domain files, and every function there says why it is not TypeScript

**Date:** 2026-11-28
**Status:** Accepted
**Issue:** [#2654](https://github.com/uncovering-world/track-your-regions/issues/2654), queue #2458
**Built by:** #2654

---

## Context

ADR-0226 decision 5 makes the target model's SQL rules gates over the schema the area slices write,
and leaves where that schema lives and where the line between the database and TypeScript runs to the
issue that builds the gates. Today's schema is one file, `db/init/01-schema.sql`, of about 19,000
lines. The same parser the gates use found on it (2026-11-23, #2654) functions far past every
complexity limit and no statement of why any of them is in the database. Holding it to the rules would
need the allowlist the rules refuse, and the slices delete it area by area anyway (ADR-0226 decision 2).

The model's rounds drew the line between the database and TypeScript from ADR-0035 (a derived parent
geometry is cleared by the database) and ADR-0068 (a member change invalidates its region in the same
statement): what must hold on every write, or is derived from the rows, stays where the rows are;
order, choice and policy are code. ADR-0226 is Accepted and cannot carry that line itself.

## Decision

1. **A slice writes its schema as domain files in `db/init/`**, one area or concern per file, named
   after it and numbered after `01-schema.sql` (`10-world-heritage.sql`), each idempotent, since a
   schema file is re-applied to a database that holds it. Every loader that builds a database applies
   every `.sql` file of `db/init/` in name order. `npm run db:migrate` brings a database that already
   holds data level: it applies the pending migrations, then re-applies every domain file (every
   `.sql` file but `01-schema.sql`) in name order, each in a transaction of its own, so a new domain
   file reaches the development database with no hand step. A domain file holds nothing that does not load inside
   a transaction: `sql:gate` refuses a transaction statement and a new enum value in it, and
   `sql:db` loads it a second time in one transaction, the way `db:migrate` does, which refuses a
   statement PostgreSQL runs in no transaction block. No ledger keeps
   the domain files: `db:migrate` prints what it re-applied. `01-schema.sql` is legacy: no gate
   measures or lists its objects, as none reads the migrations before 269, the first one written
   against a domain file. `sql:db` loads it first because the domain files are built on it, and its
   restore check follows a domain object into a legacy function it reaches, which a restore needs
   too.
2. **A slice's migration holds only what a database that holds data needs beyond the re-apply**, and
   it does not write into its area's tables: the tables are created empty and filled by the area's
   runs (`docs/tech/model-transition.md` rule 3). Chiefly, it drops the objects the area retires.
   Where it drops an old table whose name a domain file reuses, the re-apply after it creates the new
   table. Its record in `schema_migrations` records the migration only: the slice has reached the
   database once the re-apply after it has succeeded too.
3. **Every function of a domain file states its class**, in the comment directly above it, as
   `Class (x):` followed by its evidence, one of five:
   - (a) an invariant that must hold on every write, where a CHECK, a key, an EXCLUDE or a generated
     column cannot state it;
   - (b) derived state a trigger keeps;
   - (c) set-based work over many rows, or geometry;
   - (d) a Martin tile function;
   - (e) a reader whose answer needs (b) or (c) in one statement.

   Everything else is TypeScript: the order of steps, which questions to open and when, calls to
   outside services, and policy that will be tuned. A function with no class, or a class outside the
   five, fails `sql:gate`.
4. **The rules have no allowlist.** A function over a limit is decomposed; where decomposing would turn
   one set-based statement into a loop or a round trip, the rule's definition is tightened in
   `scripts/sql-gate.mjs`, with its test and a line in `docs/tech/development-guide.md`
   § SQL in the database. A planner hint fails until a slice that needs one brings its list, each
   entry with its measurement.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Add each slice's tables to `01-schema.sql` and gate the parts the slices wrote | The gates would have to tell new lines from old inside one file; a function a slice edits in place would fall on either side. The file is past the 800-line limit nineteen times over |
| Gate `01-schema.sql` too, with an allowlist of its functions | The allowlist would be the size of the file and outlive the slices that delete it; the issue rules one out |
| A separate directory (`db/target/`) loaded after `db/init/` | Every loader (compose's init directory, the test stack, `db:create`, `db:migrate-on-rows`) would need a second path; `db/init/` already loads every file in it in name order |
| Record the line between the database and TypeScript only in the development guide | A guide describes what exists and changes with it; the line is a decision a review argues from, so it is an ADR's |

## Consequences

**Positive:**
- A slice's schema is held to the rules from its first file, with no exemption to carry.
- A reviewer reads why each function is in the database next to the function.

**Negative / Trade-offs:**
- Until the last slice, the schema is `01-schema.sql` plus the domain files, and a domain file may
  build on a legacy table the gates do not read.
- The class is a statement the gate checks for form, not for truth: a review still judges the evidence.

## References

- Related ADRs: ADR-0226 (decision 5), ADR-0035, ADR-0068, ADR-0062 (the gate map)
- Related docs: `docs/tech/gates.md` § The SQL gates, `docs/tech/development-guide.md` § SQL in the database
- PR / issue: #2654
