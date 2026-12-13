# Database Migrations

The schema is the files of `db/init/`. `01-schema.sql` is the legacy schema —
tables, indexes, triggers, tile functions and the auth system — which shrinks
area by area; each new area of the catalogue's target model goes into a domain
file beside it (`10-world-heritage.sql`), gated by the SQL gates (ADR-0227,
`docs/tech/gates.md` § The SQL gates).
Postgres applies every `.sql` file of `db/init/` in name order when a database
is created empty (`docker-entrypoint-initdb.d`, see `docker-compose.yml`), and
`npm run db:create` does the same. Each file is idempotent, since it is
re-applied to a database that already holds it.

The numbered files in this directory carry what a database holding data cannot
get from that file: one-shot cleanups, backfills, and DDL that fails while the
old rows are still there.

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

**A slice's migration does not write into its area's tables.** The tables are
created empty and filled by the area's runs (`docs/tech/model-transition.md`
rule 3), so the migration holds only what a database that holds data needs
beyond the re-apply: chiefly, dropping the objects the area retires. When it
drops an old table whose name a domain file reuses, the re-apply after it
creates the new table — the order `scripts/test-db-migrate.sh` holds. Its row
in `schema_migrations` records the migration only: the slice has reached the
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
piped script fails, so without it a migration that aborts on purpose — 006
refuses to run when a row it would delete still has dependents — reports success
to the shell. `006` also sets `\set ON_ERROR_STOP on` in the file itself so it
cannot be defeated by the way it is invoked; `001`-`005` predate that habit. A
migration from `FIRST_TARGET_MIGRATION` on (`scripts/sql-gate/targets.mjs`) is
read by the SQL gate, which parses it as SQL and so refuses a psql
meta-command: it leaves the flag to `db:migrate`.

Applying one file by hand still works and is sometimes what you want — a long
migration you are watching, or one you are stepping through:

```bash
npm run db:run-sql -- -v ON_ERROR_STOP=1 < db/migrations/006-single-default-world-view.sql
```

The ledger does not see it. It is a record, not a lock: tell it afterwards with
`npm run db:baseline -- --through NNN`, naming the file you actually ran, or the
file stays pending and the next `db:migrate` runs it again. Say `--through`:
plain `db:baseline` records *every* pending file, which after a hand-applied 041
would also assert that 042 was applied — the "somebody was sure" failure, written
down.

## Two rules for a new migration

**Name it `NNN-slug.sql`** — three digits, then lowercase words joined by
dashes. Filename order is the order they are applied in, so a name outside that
shape, or a number already used, makes the order a guess; the runner refuses
both, and `backend/src/db/migrationLedger.test.ts` fails the gate before it
gets that far.

**Declare your own transaction.** The runner wraps nothing, because a file knows
whether its work is one step or several and nothing outside it does — 36 of the
files here open a `BEGIN`/`COMMIT` of their own. A wrapper would not even hold:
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
to keep: every change of shape first, then the backfill (232 is the example).
The gate below fails a file that breaks it, where the fixture holds rows in the
table.

## The gate that applies a new migration to rows

`npm run db:migrate-on-rows` (`scripts/migrate-on-rows.mjs`, #2464) is a
check-tier gate: `npm run check` runs it whenever a file here, `db/init/` or the
image `docker-compose.yml` pins changes, and CI runs it in `Lint & Type Check`.
It builds a throwaway database from the base's `db/init/`, seeds the base's
smoke fixture into it, applies every file the change adds here the way the
runner does, re-applies the head's `db/init/`, and compares the schema with a
fresh database built from the head's. `docs/tech/gates.md` § A migration on rows
has the mechanics.

The gate applies an added file before it re-applies the head's `db/init/`, so a
new file runs **before** the next re-application of `01-schema.sql`, as every
file since 044 says it does. A file written to run only after it, whose guard
refuses until the schema file has added its column or function — 032 and 033
below were — cannot pass the gate and is not written any more: what it needs
from the schema file goes into the file itself.

What it proves:

- **The file runs on a database that holds rows.** A statement that only fails
  on rows — 232's ALTER TABLE after a backfill of a table with deferred
  triggers, a constraint the rows violate, a premise the file asserts and the
  rows break — fails the gate, named, with Postgres's error.
- **The database lands on the schema file's schema.** After the file and the
  re-application of `01-schema.sql`, every table, column (type, nullability,
  default), constraint, index, trigger, function signature and extension is the
  one a fresh database gets. A column left behind, a constraint under its old
  name or a trigger the schema no longer declares fails it. Comments, function
  bodies and column order are not compared.

What it does not prove, and a hand-run on the development database is still
owed for:

- **Duration and locks on real volumes.** The fixture holds a handful of rows,
  so a file finishes in a fraction of a second whatever it locks. 232 held an
  exclusive lock on `source_records` for 61 seconds on the development
  database, which no gate reports. A file that rewrites or locks a large table
  is run there by hand first, inside a transaction that is rolled back, with
  `lock_timeout` set, agreed with the dev stack's keeper.
- **Rows the fixture does not hold.** The run prints, before each file, the
  tables its text writes or alters and how many rows each held. A table that
  held none is a warning: the file met no row there, so the rows the
  development database holds are the only test it gets.
- **The fixture's rows are made up.** A file that asserts a premise of the real
  catalogue can fail on the fixture's own rows: on 2026-11-13, applying
  everything from 231 on to the base before 232 stopped at 239, which refused
  the fixture's records keyed `e2e-9001` that the fixture of that day still
  wrote. Such a file either answers for the rows the base's fixture holds or
  the fixture changes in an earlier pull request.

## A database that predates the ledger

`schema_migrations` arrives with the canonical schema, so an existing database
needs it re-applied once. Then state what that database already carries:

```bash
npm run db:baseline                  # every pending file, recorded without being run
npm run db:baseline -- --through 040 # or only up to a given one
```

A baselined row is marked `ran = false`, because it is an assertion by a person
and not something this database was observed doing; `db:status` reports the two
apart.

**A database built from the canonical schema needs the same baseline, and for
the same reason.** Everything here is already in the file it was built from, and
the backfills have no rows to repair. Two paths build one: `npm run db:create`,
which baselines it itself, and Docker Compose, which mounts `db/init/` into
`docker-entrypoint-initdb.d` and creates `track_regions` on first start —
`scripts/setup.sh` baselines that one, so run `npm run db:baseline` once by hand
if you brought the stack up another way.

Getting this wrong is the failure worth naming. An unbaselined database of that
kind stands with every file here pending and none it may run: `015-museum-clean-slate.sql`
deletes catalogue rows by volume rather than by whether it has run before, so
applying it after an import takes the freshly imported rows with it — its own
header says it is a one-time manual action, not a repeatable step. So an empty
ledger never means "apply everything": `db:status` says to baseline, and
`db:migrate` refuses outright on a database that has recorded nothing and either
already has a table one of these files creates — any database built from the
canonical schema, empty or not (#2073) — or holds a catalogue. Replaying them
there would also cost hours for nothing.

Re-applying `01-schema.sql` to an existing database is the other half of the
workflow: it is how new tables and columns arrive between migrations. That is
why the file has to stay idempotent — DDL uses `IF NOT EXISTS` / `OR REPLACE`,
and every seed `INSERT` names an explicit `ON CONFLICT` arbiter backed by a real
unique index. A bare `ON CONFLICT DO NOTHING` is not a guard: on a table whose
only unique constraint is a serial primary key it never fires, and the seed row
is inserted again on every run. That is exactly how a second default world view
appeared (#434). `backend/src/db/schemaSeeds.test.ts` guards the rule.

A migration that adds a constraint the existing rows violate has to run *before*
the next re-application of `01-schema.sql`, since the schema file will otherwise
fail on the same constraint. Each such migration says so in its header.

`039-held-decisions.sql` adds `experience_held_decisions` and the `declined_held` audit action —
where a curator's answer to *one row* of a held proposal is recorded (#722,
[ADR-0038](../../docs/decisions/0038-a-held-proposal-is-answered-per-field.md)). Both verdicts,
keyed on the experience, the part the record names and the field, storing the value answered
about: the queue, the panel's count and publishing suppress a row only while the proposal is
jsonb-equal to it, so a source that changes its mind is heard. `UNIQUE NULLS NOT DISTINCT` is
load-bearing rather than tidy — the object's own row carries three NULLs and the one referenceless
point carries one, and under the default rule no two such rows would ever collide. Nothing to
backfill: every held proposal on disk is unanswered by definition, because until this file there
was no way to answer one field of one. Applying it changes nothing a reader sees.

`038-sync-log-total-held.sql` adds `experience_sync_logs.total_held` — how many rows a reader
can already see the run proposed a change to and the gate kept whole, each waiting on a verdict —
and fills it for the runs that predate the column from the `held` rows they recorded (#523). A
subset of `total_unchanged`, counted again, because a held row moved nothing and that counter's
meaning is fixed; the code writes it from the same predicate that files a changeset row as `held`,
so the count and the rows are one decision and the fill is exact wherever the changeset landed. On
the dev database: UNESCO run 68 reported `unchanged 1272` about 1272 held sites, Public Art run 67
held 199 of its 200, museum run 64 held 15. A run whose changeset was lost, or landed only in part
— the insert goes in batches of 500 with no transaction around them — is left at 0 and listed by
the closing query with the held rows that did land, because a count taken from a partial record
would read as exact everywhere afterwards. Adds the column itself, so it may run before or after
the next re-application of `01-schema.sql`, any number of times — a second run finds nothing to
fill.

`037-topology-preserving-rungs.sql` rebuilds every rendered rung of `regions` and
`administrative_divisions` (#685). `simplify_for_zoom()` simplified with `ST_SimplifyVW`,
which moves each ring on its own: the simplified outline crosses itself, two parts that
were disjoint come to overlap, and the `ST_MakeValid` every geometry write ends with then
resolves the overlap by carving it out as an interior ring. So each rung drew holes that
are in no data, and more of them the coarser the rung — 1,933 across the eight root regions
of the Administrative world view, which hold 610, and 66 over north-eastern Thailand where
the data has 8. The function now uses `ST_CoverageSimplify` (ADR-0036) and this file
recomputes what the old one wrote: per row first, then the coverage pass over each sibling
set, because only that pass can keep a border shared between two rows (rule 15). It repairs
no data and drops no column — every value in it is derived, and a second run arrives at the
same shapes. It refuses to run against the old function definition, since it would
otherwise spend its whole runtime writing back the shapes it exists to replace, and it
checks the rows before committing. It is hours rather than minutes — 2 h 24 m on a development
database, since every rung is recomputed from full resolution — and raises a NOTICE with the
elapsed time as each pass finishes, so a long run can be told from a stuck one. Follow it with
`VACUUM (ANALYZE)` on both tables, as 008 and 030 say.

`036-parent-geometry-invalidation-trigger.sql` moves ancestor geometry invalidation into
the database, so that no writer of `regions.geom` can bypass it (#680). A region's outline
is the union of what is under it, so a write leaves every derived ancestor covering a
smaller world than it contains; #667 established that the writer nulls those ancestors and
the next world-view run rebuilds them bottom-up, and #679 enforced that by hand at each
writer — whose review found seven writers beyond the one the issue described, one round at
a time. A write that skipped the call consumed the `NULL` its own convergence depended on:
the parent kept a stale outline with nothing `NULL` beneath it and fell outside every later
run's closure, while every run reported Complete. The file adds one trigger function and
its two arms (`UPDATE OF geom`, and `INSERT` for a region born with a drawn shape), which
`01-schema.sql` carries as well; it repairs no row and touches no data, so it may run in
either order against that file, any number of times. What it has not repaired it reports:
the closing queries name the parents still short of their children and the derived regions
still holding no geometry — #667's rows, waiting on #459.

`035-in-danger-flag.sql` sets `metadata.inDanger` on the sites the catalogue already
tags as `in_danger` (#600). One fact is stored twice and the import wrote the two halves
from different fields: the tag from either of UNESCO's, the flag from the boolean alone —
compared against the number `1` while the portal sends the string `"True"`. So the tag was
right on 58 of 1272 rows and the flag was false on all of them, and the "In Danger" badge
three surfaces draw off the flag has never appeared for anyone. The reading was widened on
2026-08-21 and both writers now ask one predicate, which fixes what a run imports and
nothing that is already stored — and on a gated source a run cannot fix it: `inDanger` is
not a key a run owns outright, so the hold refuses to overwrite a row a reader can see and
the 58 flips would queue as 58 major changes for a curator to answer for. They are not the
source changing its mind. Keyed on the tag rather than on UNESCO's field, so the file
speaks about two columns of one catalogue; the two agree on every row today (58 tagged, 58
carrying a dated listing, 58 flagged `True` in `whc001` itself, measured 2026-08-27) and
the query at the end reports any row where they do not rather than repairing a shape
nobody has seen. A repair of data and not of shape, so it may run in either order against
`01-schema.sql`, any number of times.

`034-unnamed-gadm-rows.sql` gives back the polygons the loader folded into their parents,
and fills the holes they left above them (#665). GADM 4.1 leaves the deepest `NAME` empty on
2831 rows that carry a valid `GID` and a polygon; the loader read only the names, so such a
row ended one level early and its polygon was stored on the division above it — which then
sat as a leaf holding one tambon while its named siblings arrived as its children and reached
no ancestor at all. 86 divisions on the dev database are in that state (66 Thai districts,
all 16 Uruguayan departments, 4 in the United Arab Emirates), and Thailand's country polygon
carries 54 interior rings, 20 742 km² of them. The file materialises each folded polygon as a
division of its own — called after the row it was folded into with `" (rest)"` on the end, since
that is what it holds and the row it hangs under has other children by definition — rebuilds the row above it from its children, and unions the missing area
back into every ancestor — *unions* rather than recomputes, because rebuilding a continent from
its countries is precisely what times out (#459), while what the ancestors lack is area and
nothing else. The regions built on those divisions are the one thing it does not union: they are
rebuilt from what they are made of, their members together with the regions under them and
deepest first, because unioning a region computed from its provinces with district polygons of
another provenance leaves thousands of interior rings along the seams. A region whose whole
boundary a curator drew is skipped and listed for a person, as the compute path skips it. The geometry triggers stay enabled and the
coverage-aware pass (`simplify_coverage_siblings`, the same function
`precalculate-geometries.py` calls) puts the touched sibling groups back to gap-free borders.
What it cannot repair is a polygon that never reached the database: 24 of GADM's 356 508 did
not, 21 of them to name paths resolving to more than one GID and 3 where the folded district
had a single same-named child and `merge_single_children` deleted it, polygon included. The
loader change recovers those 3 on the next load; the 21 want their own repair (#681), and they are
why Thailand keeps two interior rings (379 km², at Bang Sai in Phra Nakhon Si Ayutthaya)
where 54 and 20 742 km² stood before.
It may run before or after the next re-application of `01-schema.sql` — it adds no DDL — and
a re-run is inert: a repaired row is no longer a leaf and carries no `gadm_uid`, and a row it
could not rebuild — one whose children carry no geometry, which is every folded row on a
database loaded without `-g` — keeps its flag and its uid on purpose, so the checks go on
naming it, while the insert that gave it a child declines to repeat. Its closing statements report
what it changed, every leaf that still has children (zero, or the repair missed one), and any
region whose member is a curator's hand-drawn cut of a division that has just changed shape:
those are deliberately left alone and want recomputing by hand.

`033-division-focus-data.sql` fills `administrative_divisions.focus_bbox` and `anchor_point` —
the focus data regions have always had, now stored for divisions too (#674) — from
`geometry_focus()`, the one rule, for every division with geometry. It writes the two columns
directly rather than re-firing the geometry trigger, which would drag the simplification and 3857
triggers through 392 112 rows, and it disables `trg_admin_div_geom_3857` around the write, since
that trigger fires on any UPDATE and compares geometries byte for byte to find it has nothing to
do. About five minutes on the dev database. Runs *after* the next re-application of
`01-schema.sql`, which defines the function and adds the column; its guard refuses otherwise. A
re-run fills only what is still empty and takes seconds. Its closing SELECT lists every division
whose box is global — the two Antarctica rows, and nothing else, on a database holding GADM 4.1.

`032-antimeridian-focus-data.sql` recomputes `focus_bbox` and `anchor_point` for the
regions the antimeridian fix in `update_region_focus_data()` reaches (#666; the measurement has since moved into `geometry_focus()`, which the guard accepts). The trigger
fires only on `geom` and `hull_geom`, so a database already holding rows keeps the wrong
boxes until something re-fires it: on the dev database the Far Eastern Federal District and
Fiji each claimed every longitude on Earth and anchored the camera in the wrong ocean. This
one runs *after* the next re-application of `01-schema.sql`, not before — it needs the fixed
function to be the one that answers, and its guard refuses to run otherwise rather than
writing the same wrong boxes back in place. Re-running it is a no-op.

`031-data-assertion-acceptances.sql` adds `data_assertion_acceptances`, the ledger
behind the admin panel's catalogue checks: one row per act of accepting what an
assertion currently finds, so the newest row per assertion is the debt this
catalogue is knowingly carrying and the rows behind it are the history of who
said so (ADR-0032). Nothing to backfill — an assertion with no accepted number is
reported in full, which is the correct starting state on a database nobody has
answered for yet. Adding a table cannot fail on rows already there, so it may run
before or after the next re-application of `01-schema.sql`.

`013-locations-mark-not-delete.sql` adds `experience_locations.missing_since` and drops
`ordinal`'s NOT NULL, so a point a source stops offering can be marked instead of deleted —
deleting it cascaded away the visit record and every region assignment on it. There is nothing
to backfill: until this file, anything missing was removed rather than recorded, so no existing
row has ever been observed missing. Adding a nullable column and dropping a NOT NULL cannot
fail on rows already there, so unlike the ordering rule above it may run before or after the
next re-application of `01-schema.sql`.

`012-new-badge-views.sql` adds `user_new_badge_views`, which records when a reader was
first shown the "New" chip. Nothing to backfill: an absent row means "not yet shown", which
is the correct starting state for every existing reader and experience. No retention job
either — the personal clause is bounded by the age of these rows themselves, so one that
ages past its seven days stops being read rather than needing to be swept.

Nothing to backfill *here*, but 009's backfill decided what the chip would show on day one,
and the answer would have been "everything": it credited every pre-existing row to the newest
run of its category, which was then the value the chip compared against. That is no longer
what the chip asks — #529 re-anchored it on `published_at`, which nothing backfills — so the
1547 rows credited without ever being observed wear no chip because they were never published,
not because of what a changeset says about them. The `created` clause that used to carry this
paragraph is gone with it.

`011-curation-lifecycle-actions.sql` widens the curation log's action check to
admit the five verdicts a curator can now record — `marked_former`,
`marked_lost`, `state_restored`, `missing_dismissed`, `accepted_source`. Widening a CHECK cannot fail
on rows already there, so unlike the ordering rule above it may run before or
after the next re-application of `01-schema.sql`; it exists because
`CREATE TABLE IF NOT EXISTS` leaves the old constraint alone on a database that
already holds the table.

`010-sync-filtered-entities.sql` separates filtering from failing: the museum
query answers with collections as well as museums, and dropping the ones with no
address is the filter working rather than the run breaking. It adds a counter and
widens the changeset's type check; there is nothing to backfill, because no run
before it distinguished the two.

`040-every-creator-of-a-work.sql` converts four stores that name one field at once —
`treasures.artist` becoming `artists`, the claims on it, the change records carrying
it, and the answers to those records — because their match is the field name *and* the
value, and a half-converted set is worse than either end of it: an unconverted record
lands in `publishHeldParts`'s `unwritable` and refuses the whole card it belongs to. It
leaves `experience_curation_log` alone on purpose: that table records what a curator
did and what the field was called when they did it. Order-independent with
`01-schema.sql` — that file adds the column empty, this fills it and drops the old one,
each step guarded so either order arrives at the same place — and it widens the
curation-log action CHECK, so it is also the newest file that states that list whole.

`041-a-work-is-marked-not-deleted.sql` adds the two columns behind a work leaving a museum
(ADR-0044): `experience_treasures.missing_since`, the mark on a link the source stopped placing
here — the observation a point carries, hidden from readers by the same predicate — with a partial
index on the offered links, and `experience_sync_logs.withdrawal_skipped_reason`, why a run marked
nothing when the works coverage floor refused it. One file for both because they are one decision:
a mark is only safe behind the floor, and a refusal that lands nowhere a person reads is a run that
"found nothing to withdraw". No backfill — every link stored before it is one no run has
contradicted, which is what NULL means — and re-running it is a no-op.

`042-refused-row-keeps-no-iconic-badge.sql` clears `is_iconic` on every refused row that still
carries it, a flag a curator pinned excepted (#760). The run's refusal writes clear the flag on the
rows they may touch, and a curator's confirmation of a refusal does so since #760; what the file
reaches is the rows refused before either did — eight museums on the development catalogue,
refused on the day the admission writes landed and then confirmed, whose pin on `admission` had
kept every later run off them. No DDL, so it is order-independent with `01-schema.sql`, and
re-running it touches nothing.

`043-a-cached-answer-belongs-to-the-source-that-asked.sql` empties `wikidata_query_cache` and
corrects the comment on its `query_hash` column, after the key became the asking source's
`category_id` and the query text together rather than the query text alone
([ADR-0047](../../docs/decisions/0047-a-cached-answer-belongs-to-the-source-that-asked.md),
#754): every row keyed the old way is unreadable from then on and would sit as dead weight,
counted by the panel against whichever source last wrote it, until its lifetime passed. It is a
cache, so the next run of each source asks Wikidata again; re-running the file clears it again,
and the next run of each source starts cold. The comment is the one thing `01-schema.sql` also
states, for a fresh database.

`044-an-object-has-a-type-not-a-category.sql` renames `experiences.category` to `type` — the
column was the type within a kind (cultural / natural / mixed, monument / sculpture) carrying
the word the code uses for the kind and its source — and moves everything that names the
field by name with it in one transaction: a curator's claim in `curated_fields`, the
`field` of every stored proposal in `experience_sync_changes.changed_fields`, a curator's
answers in `experience_held_decisions.field` and `experience_conflict_decisions.field` — which
the queue matches against the proposal entry by name, so an answer left under the old name
would re-ask an answered question — and the three shapes in which
`experience_curation_log.details` names a field (an edit's column keys, a publication's field
list, a refusal's or an acceptance's `field` objects), so each keeps its identity under the
new name. It runs before the next re-application of `01-schema.sql`, which now comments and
indexes `experiences.type`. Two vocabularies end with it: a museum's type becomes NULL (the literal `art`
every row carried said nothing the kind does not — an art museum is a kind, ADR-0045), and
public art stops holding its type twice (`metadata.type` is removed from the rows and the
duplicate entry from the stored proposals; 124 of 1,685 public-art proposals on the
development catalogue carried both). Guarded on the column's current name, so re-running it
on a database already renamed changes nothing (#814, Epic #815).

`045-the-museum-row-reads-art-museums.sql` renames the museum source row from "Top Art Museums"
— the works-first selection rule's name — to "Art Museums", the kind's name a reader browses by
(ADR-0045 decision 8, #818). Every surface that shows the row's name follows without a code
change; `01-schema.sql` seeds the new name. Migration 018's `requires_curation` guard keeps the
old one on purpose — a database that reaches that guard predates migration 018 and this file alike;
the schema file no longer carries that guard (#2335).
It runs before the next re-application of `01-schema.sql`, whose seed would otherwise
add a second museum row beside one still carrying the old name — and a database found in
that state is refused with an error rather than renamed around, so the duplicate is removed
by hand before the file is run again.

`046-a-kind-is-its-own-table-and-a-membership-its-own-row.sql` lands the place/membership split
of ADR-0045 decision 4 (#822). A row of `experiences` was at once the place and its membership in
a source, so the Statue of Liberty was two rows and a second source of a kind had nowhere to say
which source brought a row. The file adds `experience_kinds` (seeded with the three kinds under
the ids of the three sources that fill them), `experience_categories.kind_id` (the kind each
source fills, required once every row names one — a source it cannot place is refused rather than
left filling nothing), and `experience_kind_memberships`, one row per (place, kind) carrying what
moved off `experiences`: `admission` and `admission_reason`, `metadata.admittedFor` as
`admitted_for`, `is_iconic`, the curator's pins on those two out of `curated_fields`, and the
gate state — `curation_state`, `published_at`, `pending_change_sync_log_id`. It backfills one
membership per row, strips what moved from the rows and from the stored proposals — the
`metadata.admittedFor` entries, and the key inside the catch-all `metadata` entries of cards filed
before ADR-0039 (143 of those on the development catalogue, on 100 museums), which publishing
would otherwise spread back onto the place — as 044 did for `metadata.type`, drops
the six columns, and refuses to commit if any place is left without a membership or any
membership names a source other than the one its row is keyed on. `experiences.category_id`
stays as the identity arbiter until #755. Re-runnable — the backfill runs only while the moved
columns exist — and order-independent with `01-schema.sql`, which creates the same tables empty
and no longer touches the moved columns; the backend of the same change reads memberships, so
run this before starting it against a database that holds a catalogue.

`047-a-name-is-stored-as-a-person-would-type-it.sql` brings every stored name to the
store rule the writers now apply (`tidyLabel`, #835): edges trimmed, a run of whitespace
inside collapsed to one plain space, case and dashes untouched. Every source is a label
service and passes runs through, and until this change every writer stored the label as it
came — *St. John  on Patmos* with two spaces, eighteen World Heritage component names with a
run, 98 Arabic local names, a no-break space in Getbol's English name. HTML collapses all of
it, so a reader who typed what the screen showed found nothing. The file rewrites a place's
name, every language of its local names, a monument's `metadata.creators`, a point's name,
and a work's title and makers — 121 rows on the development catalogue, measured in a
rolled-back run — and touches no claim, hold or provenance: a tidied name is the same name.
It converts the four stores a name lives in, the shape 040 set: the rows; the change records
that carry the names (a `changed_fields` entry for `name`, a `nameLocal.<lang>` or
`metadata.creators`, and the contents entries' `item.name` and `name` / `artists` fields,
`old` and `new` alike), since every run from now on records the tidied form and a reader
matches a record to a row and to an answer; the answers to those records
(`experience_held_decisions`, keyed by the part's name and by the proposed value — two answers
that become one name under the rule keep the newer — and `experience_conflict_decisions`, a
claimed field's refusal keyed by the proposed value); and, in code, the writers that record an
answer or publish a proposal tidy at the write. `experience_curation_log` is left alone, for
040's reason. The readers still compare a record's name to a row's and to an answer's by the
rule on both sides, so a record a pre-change backend writes after this file has run is found
all the same.
Run it before the first sync after the code change, because the writers tidy before their
diff: against untidied rows that run would file a rename card for each of the 118 place and
point names about nothing. Re-runnable — a tidy row is its own tidied form. The catalogue
check `name-carries-whitespace-nobody-typed` reads zero afterwards, and its test pins this
file's whitespace spelling to the constant the check composes.

`048-a-region-without-geometry-has-no-area.sql` makes a region's stored area go with the
geometry it measures (#763). `update_region_metadata()` computed `geom_area_km2` only from a
geometry that was there and did nothing otherwise, so the write that clears a derived parent's
geometry — ancestor invalidation, ADR-0035 — left the area of the outline that was no longer
there: Europe of the Administrative world view read as `geom IS NULL` and 4,095,971 km² at once,
and Catalogue Checks saw two worlds, `parent-short-of-its-children` reporting it at 41 % of its
children while `region-without-geometry` reported it holding nothing. The file installs the
trigger function that now clears the area when the geometry is cleared or empty — so a database
holding data does not wait for the next re-application of `01-schema.sql` while the next
invalidation writes the same stale row again — and clears the area on every row whose geometry
is already gone: one row on the development database, Europe, named by the closing report. The
area alone is written, never the geometry, so no geometry trigger fires and the walk of
ADR-0035 is not set off; `uses_hull` is left as it is, since the trigger preserves it on every
UPDATE on purpose. The rows it clears are still #667's, waiting on #459 for their geometry — a
`NULL` area is the truthful reading of a region with nothing on the map, not a repair of the
map. Order-independent with `01-schema.sql`, which carries the same function, and re-running it
finds nothing to clear.

`050-places-of-worship-kind-and-source.sql` seeds the fourth kind a traveller browses by —
Places of worship — and the one source that fills it (#753, ADR-0052): cathedrals, churches,
mosques, temples and shrines the world knows, and the works inside them, read from Wikidata.
`01-schema.sql`'s seeds carry the same two rows, but a database already holding a catalogue
does not see them until the file is re-applied, so this file gets there first. Both ids are
pinned — kind 4 and source 4, each with a `setval` moving its sequence past it — because the
sync service the source's own task adds hardcodes 4 the way the other three services hardcode
their ids, and an unpinned insert on a database whose `experience_categories_id_seq` has already
moved past 4 would seed the row under a number the service never reads. Re-runnable: both
inserts are guarded by `ON CONFLICT (name)`. Order-independent with `01-schema.sql`, which seeds
the identical rows.

`051-curator-refusal-of-arrival-and-contents.sql` gives a curator a *no* to what a gated
source proposed (#852, ADR-0053). Two acts join the closed list the curation log's `CHECK`
admits — `arrival_refused`, a person keeping out an object nobody has passed, and
`contents_refused`, a person turning down the unread points and works under an object — and
the two part tables gain `refused_at`, the one column the second act writes. The refusal of
an arrival needs no column: it is written on the membership the way a rule's refusal is,
and only its name in the log is new. The refusal of a part is a mark beside the part's
state rather than a fourth state, because every reader hides a part by the one word
`pending`, spelled in a dozen statements, and a new word would leak through each; a refused
part stays `pending` and hidden, and what the mark changes is the question — the queue and
the publish stop offering it. Re-runnable: `ADD COLUMN IF NOT EXISTS`, and the `CHECK` is
dropped and re-added to the list `01-schema.sql` declares, so the two are order-independent.

`052-curator-takes-back-a-refused-part.sql` is the way back from the second of those
refusals (#859), and closes what ADR-0053 recorded as its own trade-off: *a refused part
has no screen yet*. One act joins the log's `CHECK` — `contents_unrefused`, named after the
`rejected` / `unrejected` pair the list already carries rather than after the `*_restored`
verdicts, which belong to a point the source stopped offering and would read as "a reader
sees it now". No column: the mark is a column already, so the take-back is one `UPDATE`
setting it back to NULL. What is new besides the action is the pair of partial indexes the
list is read through — `idx_experience_locations_refused` and
`idx_experience_treasures_refused`, both on `experience_id WHERE refused_at IS NOT NULL` —
because the review page asks per object whether it holds a turned-down part, and asks it on
every read of the page whether or not anyone opens the list. Re-runnable throughout:
`CREATE INDEX IF NOT EXISTS`, and the `CHECK` dropped and re-added as 051 does it.

`055-sources-are-named-as-sources.sql` gives the source table and its keys their word (#819;
ADR-0045 decisions 3 and 8): `experience_categories` becomes `experience_sources` with its sequence
and constraints, and every `category_id` that pointed at it becomes `source_id` — on `experiences`
(still `UNIQUE(source_id, external_id)`, the row's identity until #755), `experience_sync_logs`,
`curator_assignments`, `wikidata_query_cache` and `wikidata_cache_policy`. The curator scope that
names a source is `'source'` again, the word 001 created it with and `CuratorScopeType` never
stopped saying (#452): the rows are updated and both CHECK constraints and the partial unique index
re-created under it. No row moves and nothing else changes value; a reader that means the kind reads
`experience_kind_memberships.kind_id` from here on. Every rename is guarded on the old name still
being there, so the file is re-runnable and a database provisioned from 001 ends in the same place.
**Run it before the next re-application of `01-schema.sql`**, which creates `experience_sources` if
absent and would otherwise stand an empty second source table beside the full one — the schema file
refuses to run while `experience_categories` exists and names this file. The entries above keep the
names their migrations were written with.

`230-memberships-are-named-source-records.sql` gives the membership table the name of what a row
is, one source's record of a place (#2118, Epic #2115): `experience_kind_memberships` becomes
`source_records`, with its sequence and every constraint and index named after it, and every
function whose body names the table is rewritten from its own definition under the new name, so a
database migrated and not yet re-applied keeps its triggers and its tile function working. No row
moves and no value changes. It refuses both tables at once, and is re-runnable otherwise. **Run it
before the next re-application of `01-schema.sql`**, which refuses to run while
`experience_kind_memberships` exists and names this file. The entries above keep the names their
migrations were written with.

`232-a-part-record-is-a-record-in-a-whole.sql` makes a serial site's part's record a record in its
whole and retires the virtual kind (#2118, ADR-0198). It adds `experience_sources.id_scheme` (the
World Heritage list's properties `whc-site`, its components `whc-component`, the Wikidata sources
`wikidata`) and lets a source fill no kind; adds `source_records.whole_id`, lets `kind_id` be NULL,
holds a record to one of the two, keys a record in a whole by `(source, whole, place)` and keeps the
`(source, external id)` key for a record in a kind only, since the list gives `985ter-001` to two
parks. It rewrites the functions that read kind 10, then turns each kind-10 membership into its
relation's record in the relation's whole under the component's reference, keeping its id, item,
view and claims, asserts one record per relation, and deletes kind 10 and `is_virtual`. No
reader-facing row changes. **Run it before the next re-application of `01-schema.sql`**, which
declares `id_scheme` required and no longer seeds kind 10.

`233-part-of-follows-the-records.sql` derives "part of" from the records that claim it (#2118,
ADR-0198 decision 5): one trigger on `source_records` (`parts_follow_records()`) writes
`experience_parts`, `part_site_components()` writes a part's record rather than its relation, the
registry reads a component's reference off its record, and the relation's own `external_ref` and
`membership_id` go. It writes no row of the catalogue: it asserts that the relations the records
derive are the ones the table holds and that each relation's reference and membership are its
record's and its whole's, drops the old triggers before the columns their lists name, replaces the
functions, and asserts the derivation again. Merges recorded before it named the relations they moved
(`moved.parts`), and their undo now moves records: the file refuses a database holding one that moved
a relation as its whole, and gives each one that moved a part the id of that part's record among its
memberships where it lacks it, so its undo moves the record and the relation back (174 merges of
2026-10-18 to 23 on the development catalogue, recorded before parts had records), then refuses a
database where a standing old merge would still not undo a relation it moved. **Run it before the next
re-application of `01-schema.sql`**, which refuses to run while `experience_parts` still carries
either column.

`234-every-list-line-is-a-record.sql` makes every line of the World Heritage list a record (#2118,
ADR-0200): a site that shows a line of its own (a site of one component, a component that stands
for its whole site) gets World Heritage components' record of the site in itself under that line's
reference, which places it in no whole and makes no part; `source_records.listing_ordinal` holds
where a line comes in the list; and a point's Wikidata item is its line's record's, so
`experience_locations.wikidata_item` goes. It replaces the registry's functions and the point
trigger before the rows, refuses a database where a point carries an item no line's record would
hold, writes the 807 records of the development catalogue in one insert with the registry's row
trigger off and refreshes their values once, gives each the item and claim its line's point read —
the point's own, or for a site that is also another site's part (Zacatecas, part of the Camino Real
de Tierra Adentro) its part record's until the site's next run — gives each part's record its line's
ordinal, drops the column, and asserts that every point reads the item and claim it read before, that `experience_parts` is unchanged and that the
registry holds what it expects for every value refreshed. **Run it before the next re-application of
`01-schema.sql`**, which refuses to run while `experience_locations` still carries `wikidata_item`.

`239-a-kind-record-fits-its-scheme.sql` holds a record in a kind to its source's id scheme, as a
record in a whole already was (#2118, ADR-0198 decision 2): `source_record_fits_scheme()` stops
letting a record in a kind through, so an id that fits neither the source's scheme nor a curator's
key is refused on write. It writes no row: it asserts first that every record in a kind fits, and
refuses a database where one does not, naming up to twenty (none of the 20,402 on the development
catalogue on 2026-11-12).

`054-leaf-pieces-for-placement.sql` adds `region_geom_pieces` — each leaf region's geometry cut by
`ST_Subdivide` into pieces of at most 256 vertices — with the trigger that keeps it, and cuts every
leaf that has a geometry (#851, [ADR-0054](../../docs/decisions/0054-placement-reads-leaves-through-their-pieces.md)).
Placement tested every point against every region of a world view, continents included, and a
bounding box does not narrow that where the box spans every longitude: Russia's parts reach both
sides of the antimeridian, so a point in Paris was read against the whole of Asia, and the first run
of the Places of worship source spent 25 minutes placing its 1078 points. Placement now tests the
leaves through the pieces. The cut is one function, `cut_region_geom_pieces()`, which the trigger and
the backfill both call, and the trigger replaces a region's pieces on every write of its geometry —
only then, not when `is_leaf` changes — so the pieces a region has are always those of its current
geometry. The backfill holds writes to `regions` while it runs, because a geometry written meanwhile
would keep a stale cut beside its fresh one, and prints a NOTICE every 250 leaves:
21½ minutes on a loaded machine for the 3594 leaves of the development database, which it cut
into 456 135 pieces. **Run it before
starting the backend of the same change**, which reads the table — against a database without it
every placement fails, and every run that moved something ends partial. A database that re-applies
`01-schema.sql` gets the table and the trigger empty and places correctly until this file runs, only
more slowly — 31 s rather than 5 for the direct step of the development world view, far from the
hours the previous statement took — so recording it with `db:baseline` instead of running it is the
one wrong answer, since nothing afterwards says why placement is slower. Re-runnable — the backfill cuts only the leaves
without pieces — and order-independent with `01-schema.sql`.

`056-archaeology-kind-and-source.sql` seeds the fifth kind a traveller browses by —
Archaeology — and the one source that fills it
(#581, [ADR-0058](../../docs/decisions/0058-archaeology-is-one-kind-of-sites-and-museums.md)):
sites and museums the world knows, and the finds inside the museums, read from Wikidata. The
source row carries two lines rather than one: `enterSitelinks` / `staySitelinks` for a place at
22 and 18, `findEnterSitelinks` / `findStaySitelinks` for a find at 18 and 15, a find having
fewer Wikipedia articles than the museum that holds it. `01-schema.sql`'s seeds carry the same
two rows, but a database already holding a catalogue does not see them until the file is
re-applied, so this file gets there first. Both ids are pinned — kind 5 and source 5, each with
a `setval` moving its sequence past it — for the reason 050 pins 4: the sync service the
source's own task adds hardcodes the id the way the other sources' services do. Re-runnable:
both inserts are guarded by `ON CONFLICT (name)`. Order-independent with `01-schema.sql`, which
seeds the identical rows. The **source** is seeded gated (`requires_curation = true`), so what its
first live run writes waits for a curator; and no live run has been made, so the kind holds no
place and nothing a reader is shown draws it — a kind with no site in it is not one a traveller can
trust (ADR-0058 decision 7). The kind itself is not hidden: `GET /api/experiences/kinds` lists
every kind an active source fills, so it answers Archaeology with a count of 0.

`009-experience-change-provenance.sql` is the current example of the other kind:
its DDL is a copy of what `01-schema.sql` already carries and re-applying the
schema file achieves the same thing. What only exists in the migration is the
backfill — every source-derived row that predates change provenance is attributed
to the newest run of its category that wrote anything, which is how it got
there. Rows a curator created by hand are the exception: they were inserted
outside any run and keep NULL provenance permanently, since manual creation
writes none either. `COALESCE` guards each column, so running it twice is inert.
