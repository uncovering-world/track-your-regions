# Database Migrations

The schema is the files of `db/init/`. `01-schema.sql` is the legacy schema —
tables, indexes, triggers, tile functions and the auth system — and each new
area of the catalogue goes into a domain file beside it
(`10-world-heritage.sql`), gated by the SQL gates (ADR-0227,
`docs/tech/gates.md` § The SQL gates).
Postgres applies every `.sql` file of `db/init/` in name order when a database
is created empty (`docker-entrypoint-initdb.d`, see `docker-compose.yml`), and
`npm run db:create` does the same. Each file is idempotent, since it is
re-applied to a database that already holds it.

The numbered files in this directory carry what a database holding data cannot
get from those files: one-shot cleanups, backfills, and DDL that fails while the
old rows are still there. Every migration up to the number in `BASELINE` is
folded into `db/init/` and has no file here (§ The baseline).

## Applying them

```bash
npm run db:migrate:status   # what this database has been through, and what is pending
npm run db:migrate          # apply every pending file, in filename order, then re-apply the domain files
```

**The domain files are re-applied after the pending migrations.** Once the
pending files are applied, `db:migrate` re-applies every domain file of
`db/init/` — every `.sql` file but `01-schema.sql` — in name order, each in a
transaction of its own, so a database that already holds data gets a new
area's tables and functions with no hand step (ADR-0227). A domain file
holds nothing that does not load inside a transaction: `sql:gate` refuses a
transaction statement and a new enum value in it (the value goes into the
`CREATE TYPE`, and into a migration for a database that holds the type), and
`sql:db` loads it a second time in one transaction, the way `db:migrate`
does, which refuses a statement PostgreSQL runs in no transaction block. No ledger keeps them; the run
prints each file it re-applied.

**A re-apply waits for the near-places pairing drain.** A backend left running
during the migrate reads the tables whose triggers a domain file drops and
re-creates. Its pairing drain does so in back-to-back batches, each a
transaction under the pairing key (`PAIRING_LOCK`, `backend/src/db/locks.ts`),
and the re-apply of `09-placement.sql` deadlocked with them (#2923, #2995). So
each domain file's transaction takes that key first, exclusive, as a batch
does: the file waits for the batch open when it starts, and the next batch
waits for the file. The file holds no lock while it waits, so the two never
meet in a cycle, and the writers that share the key wait for it as they wait
for a batch. A file that waits on a table a session outside the key holds keeps
them waiting too: `09-placement.sql` waits out a placement rebuild that writes
`experience_regions` for minutes, and the drain and those writers stall behind
it for as long, never in a cycle. `scripts/db-migrate.sh` reads the key from
`locks.ts` and stops before the first file when it cannot.

**A re-apply that loses a lock race is tried again.** Any other session can
still deadlock with a re-apply, or hold a lock past a lock timeout.
Postgres ends a deadlock by rolling one transaction back, and a lock timeout
rolls back the one that waited. So a domain file whose re-apply fails with
`40P01` (deadlock detected) or `55P03` (lock not available) is tried again,
up to three tries, after a pause of two seconds before the first retry and
four before the second, and every retry is printed with the file's name, the
pause and the try. That is safe because the failed
transaction was rolled back whole and a domain file is written to load on a
database that already holds it (ADR-0227). Any other failure — a syntax error,
a check the file raises — is the file's own and stops the run at once, as
does a third lost race. `scripts/db-migrate.sh` reads the error's code under
psql's `VERBOSITY verbose`, never its text (`error_sqlstate`), and re-applies
with `client_min_messages` at `error`, so no notice's code — the "already
exists, skipping" of every `IF NOT EXISTS` — can be taken for the failure's.

**A migration that ships a domain file's new tables does not write into
them.** They are created empty and filled by the area's runs (ADR-0227
decision 2), so such a migration holds only what a database that holds data needs
beyond the re-apply: chiefly, dropping the objects the area retires. When it
drops an old table whose name a domain file reuses, the re-apply after it
creates the new table — the order `scripts/test-db-migrate.sh` holds. Its row
in `schema_migrations` records the migration only: the change has reached the
database once the re-apply after it has succeeded too, and a run whose re-apply
fails exits non-zero with the row already written, so the next run re-applies
the domain files again.

`scripts/db-migrate.sh` applies the pending files and records each one in
`schema_migrations`, so the database itself says which of them it has seen
(#435, [ADR-0041](../../docs/decisions/0041-a-database-says-which-migrations-it-has-seen.md)).
`npm run db:status` prints the same summary alongside the row counts.

A file is recorded only when psql reached the end of it: the `INSERT` into the
ledger is appended to the migration and handed to the same invocation under
`ON_ERROR_STOP=1`. That flag is the point. psql exits 0 when a statement in a
piped script fails, so without it a migration that aborts on purpose — one that
refuses to run when a row it would delete still has dependents — reports success
to the shell. Every migration is read by the SQL gate (`scripts/sql-gate/targets.mjs`),
which parses it as SQL and so refuses a psql meta-command such as
`\set ON_ERROR_STOP on`: the file leaves the flag to `db:migrate`.

Applying one file by hand still works and is sometimes what you want — a long
migration you are watching, or one you are stepping through:

```bash
npm run db:run-sql -- -v ON_ERROR_STOP=1 < db/migrations/NNN-slug.sql
```

The ledger does not see it. It is a record, not a lock: tell it afterwards with
`npm run db:baseline -- --through NNN`, naming the file you actually ran, or the
file stays pending and the next `db:migrate` runs it again. Say `--through`:
plain `db:baseline` records *every* pending file, which after one hand-applied
file would also assert that every later one was applied — the "somebody was
sure" failure, written down.

## Two rules for a new migration

**Name it `NNN-slug.sql`, numbered past the baseline** — three digits, then
lowercase words joined by dashes. Filename order is the order they are applied
in, so a name outside that shape, or a number already used, makes the order a
guess; a number at or below `BASELINE` is one a folded migration had, which a
database at the baseline would take for a file it carries. The runner refuses
all three, and `backend/src/db/migrationLedger.test.ts` fails the gate before it
gets that far.

**Declare your own transaction.** The runner wraps nothing, because a file knows
whether its work is one step or several and nothing outside it does — most
migrations open a `BEGIN`/`COMMIT` of their own. A wrapper would not even hold:
`psql --single-transaction` over such a file warns that a transaction is already
in progress, and the file's own `COMMIT` then ends psql's outer one, leaving
everything after it unwrapped. That is atomicity you can see and cannot rely on.
Write the file to be re-runnable while you are there: a run interrupted between a
migration's commit and its ledger row leaves the file pending, and the next run
applies it again.

**Change a table's shape before you write its rows.** A table with a deferred
constraint trigger (`source_records` carries two, the crowding triggers) holds
the events of every row write until the commit, and Postgres refuses an
`ALTER TABLE` or a `CREATE INDEX` on it while they are pending ("cannot ALTER
TABLE ... because it has pending trigger events"). A database built from the
schema never meets this, since its tables are empty, so the order is the file's
to keep: every change of shape first, then the backfill. The gate below fails a
file that breaks it, where the fixture holds rows in the table.

## The gate that applies a new migration to rows

`npm run db:migrate-on-rows` (`scripts/migrate-on-rows.mjs`, #2464) is a
check-tier gate: `npm run check` runs it whenever a file here, `db/init/` or the
image `docker-compose.yml` pins changes, and CI runs it in `Lint & Type Check`.
It builds a throwaway database from the base's `db/init/`, seeds the base's
smoke fixture into it, applies every file the change adds here the way the
runner does, re-applies the head's domain files as the runner does, and compares
the schema with a fresh database built from the head's `db/init/`. `docs/tech/gates.md` § A migration on rows
has the mechanics.

The gate never re-applies `01-schema.sql`, as `db:migrate` does not. A change
of that file reaches a database that holds data only by a migration, which holds
the same statement: a new column of a table the file creates, a new body of a
function it defines. What needs no legacy file goes into a domain file instead,
where the re-apply carries it. A migration therefore never waits for the schema
file: what it needs from it goes into the migration itself.

What it proves:

- **The file runs on a database that holds rows.** A statement that only fails
  on rows — an ALTER TABLE after a backfill of a table with deferred triggers, a
  constraint the rows violate, a premise the file asserts and the rows break —
  fails the gate, named, with Postgres's error.
- **The database lands on the schema files' schema.** After the file and the
  re-application of the domain files, every table, column (type, nullability,
  default), constraint, index, trigger, function, view and extension is the
  one a fresh database gets. A column left behind, a constraint under its old
  name, a trigger the schema no longer declares or a function only
  `01-schema.sql` gained fails it. Comments, column order and seeded rows are
  not compared.

What it does not prove, and a hand-run on the development database is still
owed for:

- **Duration and locks on real volumes.** The fixture holds a handful of rows,
  so a file finishes in a fraction of a second whatever it locks. A backfill of
  `source_records` held an exclusive lock on it for 61 seconds on the
  development database, which no gate reports. A file that rewrites or locks a large table
  is run there by hand first, inside a transaction that is rolled back, with
  `lock_timeout` set, agreed with the dev stack's keeper.
- **Rows the fixture does not hold.** The run prints, before each file, the
  tables its text writes or alters and how many rows each held. A table that
  held none is a warning: the file met no row there, so the rows the
  development database holds are the only test it gets.
- **The fixture's rows are made up.** A file that asserts a premise of the real
  catalogue can fail on the fixture's own rows: a file that refused every record
  whose id fits no scheme stopped on the fixture's records keyed `e2e-9001`.
  Such a file either answers for the rows the base's fixture holds or the
  fixture changes in an earlier pull request.

## The baseline

Migrations `001` to `325` were folded into `db/init/` on 2026-12-16 (#2132).
`db/init/` already was the schema at `325`: ADR-0225 decision 3 holds a database
built from it equal to one migrated to the same point, and every database in use
was rebuilt from it (#2129). So the files were deleted rather than kept for a
replay no database makes; their text stays in git history, and
`git log --diff-filter=D -1 --format=%h -- 'db/migrations/325-*.sql'` prints the
commit that deleted them.

**`BASELINE`** holds the number of the last folded migration, three digits on a
line of its own. It is not a `.sql` file, so the runner never takes it for a
migration. `scripts/db-migrate.sh` reads it before anything else and stops when
it is missing or malformed, and `backend/src/db/migrationLedger.test.ts` holds it
to its shape and to every file here being numbered past it.

**A new database records that it starts at the baseline.** On an empty ledger,
`npm run db:baseline` writes one marker row, `325-baseline.sql`, before any
pending file: `ran = false`, since it is a person's assertion rather than
something this database was observed doing, and the SHA-256 of `BASELINE` as its
checksum. Every file past the baseline that is on disk is recorded after it, the
same way, since a database built from `db/init/` already carries what they do
and their backfills have no rows to repair. `npm run db:create` baselines the
database it creates, and `scripts/setup.sh` the one Compose creates
(`--only-if-empty`); run `npm run db:baseline` once by hand on a database built
another way. `db:migrate` refuses an empty ledger rather than guess where the
database stands, and `db:status` says to baseline it.

**A database migrated before the fold keeps its ledger.** Its rows for
`001`–`325` stay as they were written, `ran` true or false, and the row of `325`
says it stands at the baseline. `npm run db:migrate:status` counts them on one
line, *folded into the baseline: N ledger row(s)*, and never lists them as
recorded but no longer on disk; a row numbered past the baseline whose file has
gone is still listed by name. Measured on the development database on the day
of the fold: 322 rows folded, nothing pending.

**A database behind the baseline is refused.** A ledger that holds rows but none
numbered at the baseline or past it — neither the marker nor the last folded
file — lacks migrations no file here holds. `db:migrate:status` says so,
`db:migrate` and `db:baseline` refuse it, and all three name the two ways
forward: rebuild it from `db/init/` (`npm run db:create`, or `npm run
build:project`, `docs/tech/first-run-setup.md`), or migrate it from a checkout
that still holds the folded files — the parent of the commit the `git log` above
prints — and come back. A database with no `schema_migrations` table at all was
not built from `db/init/`, where the table is created, and is told to build one
that was.

**A later migration starts from the schema at the baseline.** It is numbered
from `326` on and written against `db/init/` as it stands, the domain files
beside `01-schema.sql` included. The SQL gates read every migration on disk
(`docs/tech/gates.md` § The SQL gates), and `db:migrate-on-rows` applies it to
the base's schema with the base's fixture.

## Re-applying the schema files

`db:migrate` re-applies the domain files and never `01-schema.sql`: what that
file gains reaches a database in use by a migration (§ The gate that applies a
new migration to rows). Re-applying it is a repair done by hand, on a database
that fell behind it, and the domain files are re-applied by every `db:migrate`.
That is why each of them has to stay idempotent — DDL uses `IF NOT EXISTS` / `OR REPLACE`,
and every seed `INSERT` names an explicit `ON CONFLICT` arbiter backed by a real
unique index. A bare `ON CONFLICT DO NOTHING` is not a guard: on a table whose
only unique constraint is a serial primary key it never fires, and the seed row
is inserted again on every run. That is exactly how a second default world view
appeared (#434). `backend/src/db/schemaSeeds.test.ts` guards the rule.

A migration that clears rows a constraint of `01-schema.sql` refuses has to run
*before* any re-application of that file by hand, which fails on the same rows
otherwise. Each such migration says so in its header.
