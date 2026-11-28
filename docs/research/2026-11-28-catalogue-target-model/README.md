# The catalogue's target model, frozen on 2026-11-28

A dated snapshot of the revised catalogue model of #2634, cited by
[ADR-0226](../../decisions/0226-the-catalogues-target-model-is-a-reference-map-adopted-area-by-area.md).
It is a **reference map**: the area slices (#2648 to #2653) take from it what their area needs, with the
model's cases for those rules. It is not a schema adopted whole, and it is not edited after this date.
A rule here that differs from an Accepted ADR is not in force until the slice that builds it lands with
its own ADR or amendment (ADR-0226 decision 3).

The model is frozen at hash `63b5b61d1838`: the first twelve hex digits of the sha256 of `model.sql`
followed by its 58 schema files in load order. From this directory:

```sh
cat model.sql $(sed -n 's/^\\ir //p' model.sql) | sha256sum | cut -c1-12
```

## What is here

| Path | What it is |
|---|---|
| `model.sql`, `schema/` | the schema: a driver and 58 files, one per domain, each under 800 lines; PostgreSQL 18 and PostGIS 3.7, in a database created with the builtin C.UTF-8 collation |
| `smoke.sql`, `smoke/`, `suite-login.sql` | the suite: a driver, one file per domain, the fixture maps under `smoke/fixtures/`, and the login role the suite runs as |
| `case-ids.tsv` | every case's label with its earlier id and its file |
| `run/smoke-docker.sh` | the runner: loads the model twice, runs plpgsql_check, regenerates the row types, runs the suite, then dumps and restores the database and compares every table's row count |
| `run/sql-gate/` | the SQL complexity gate (`sql-gate.mjs`, libpg-query), its tests, its hint allowlist, the plpgsql_check run and its allowlist, and the Dockerfile of the image the runner uses |
| `owners.json`, `check-owners.mjs` | the owner table: every trigger with its table, function and kind, the entry points a job calls, the tables a copier writes and the columns one function writes; the check of its form |
| `db-app-ledger.md` | every function and trigger, classed by why it lives in the database and not in TypeScript |
| `writers.md` | the shape writers measured on the real layer |
| `fields.ts`, `maps.ts`, `runStatuses.ts`, `curationLog.ts`, `db-fields.mjs`, `run/model-files.mjs` | the field registry and the vocabularies, and the generator that emits them into the schema |
| `gen-rowtypes.sql`, `rowtypes.generated.ts` | the row shapes of the readers, generated from the loaded schema |
| `concepts.md` | the model in prose: its mechanisms, names, tables, decisions and risks |
| `perf.sql`, `scale-inventory.tsv` | the performance lanes (the catalogue, the scaling lane at 1 and 1,000 travellers) and the inventory of every table, view and function that holds or reads a traveller's rows, which the scaling lane must cover |
| `run/workload/` | the session lane: twenty concurrent sessions over a period, with a catalogue run and a release inside it, and its report |
| `targets.md` | the users, the load, the budgets and the box the model was measured against |

The copies differ from the working files in five ways, none in `model.sql` or `schema/`. A machine's
name became "the measuring machine", and the quotes in `targets.md` were translated into English. One
code span in `concepts.md` was fixed so that it renders. One fixture line carries a `gitleaks:allow`
comment: its statement key is not a credential. Three patterns built from a name now escape it
(`run/sql-gate/sql-gate.mjs`, the measurement check of a hint) or test it without a pattern
(`check-owners.mjs`, a case label's domain), as CodeQL asked. One condition that always held, in the
sql-gate's dollar-quote branch, was dropped. Scripts that reached a named machine over ssh were left
out.

### Running it

The suite runs with Docker: `sh run/smoke-docker.sh . NAME` from this directory. It writes
`smoke-NAME.log`, prints `SMOKE PASSED` when every check holds, and builds its image from
`run/sql-gate/Dockerfile` when the machine has none. Two case files read the full maps export,
`export/`, which is not in this snapshot: the cases in `smoke/19-maps-load.sql` and
`smoke/19-maps-committed.sql` that compare the database with the export's own files. Every other case
reads `smoke/fixtures/`.

The checks that need no database (`check-owners.mjs`, `db-fields.mjs`, `run/sql-gate/`) read the paths
of the working folder they were written in. #2654 moves them into `scripts/` as gates. Here they are a
record, and no gate of the repository runs them.

## The model in short

Every fact is a **statement** with **versions** (`claims`, `claim_versions`). A gated source's version
waits for a curator, and readers see only accepted versions through one shown rule. Everything a list or
a map reads across many places is derived by one function, `settle()`, at the commit of the
transaction that marked it. Regions are **ground**: a flat canon in yearly releases, cut into
**bricks**, with views above, below and beside it. A country is a reading under a **point of view**,
never a stored column. A traveller's visits keep a stored derived state, kept by their own writes and
derived again after a rare event. Every invariant is a constraint or a trigger, and the grants close
the derived tables to the application's role.

`concepts.md` § 0 is the one-page summary, § 1 the names, § 2 the mechanisms, § 3 what lives in SQL and
what in TypeScript, § 5 every table, § 9 where the model departs from ADR-0225 and from eight other
ADRs, and § 10 the risks.

| Domain | Schema files | Slice area | Read first |
|---|---|---|---|
| time, geometry helpers, accounts | `00` to `04` | time and gone (#2649) for `01-time`; every slice for the rest | `concepts.md` § 2.3 |
| sources, records, statements, the gate, the queue, merges, the shown rule | `06` to `09`, `12`, `14-*` | admission and curation (#2650); World Heritage (#2648) is its first user | § 2.1, § 2.2, § 2.6, § 2.7 |
| settle: marks, commit, memberships, names, crowding, pins and wholes, lies within | `11`, `15-commit`, `15-marks`, `15-settle`, `15-memberships`, `15-names`, `15-crowding`, `15-pins-and-wholes`, `15-lies-within` | every slice that writes a catalogue row | § 2.4, § 2.5 |
| works | `15-works` | works (#2651) | § 2.1 |
| regions, releases, bricks, views, geometry, placement, tiles | `05`, `13-*`, `15-placement`, `15-views`, `15-outline-measures`, `15-settlement-readers`, `19-tiles` | regions and shape (#2652) | § 2.8 |
| structural maps | `07a-maps`, `15-nodes`, `16-map-pages`, `16-map-progress` | none yet | § 2.9 |
| visits, trips, answers, sightings, the traveller's stored state | `10`, `16-sightings`, `16-traveller-store`, `16-visit-*` | visits (#2653) | § 2.8.9 |
| roles, grants, reference rows | `17`, `18` | every slice | § 0 |

**The owner table** is `owners.json` with `db-app-ledger.md`. `owners.json` names every trigger and
its kind (an invariant, a local derivation, a mark, the one settle at commit, a traveller derivation),
the entry points a job calls, and the one writer of each column only one function may write. The suite
holds the loaded schema to it. `db-app-ledger.md` gives every function its class: an invariant,
derived state a trigger keeps, set-based or geometric work, a tile function, or a reader that needs one
of those in one statement. Everything else belongs to TypeScript.

## How a slice uses it

1. **It takes what its area needs now.** The slice reads its area's files and the sections named above,
   and ports the tables, columns, functions and triggers its screens and runs use. It ports nothing
   ahead of a reader.
2. **It brings the cases of the rules it ports.** A case label (`traveller-460`, `regions-860`) is
   found in `case-ids.tsv` and in its `smoke/` file. The slice writes it as a test of the repository,
   against its own schema. A rule ported without its case is ported untested.
3. **It may simplify.** Where the code shows that a part is built for more than the product needs, the
   slice builds less and says why in its pull request. The snapshot stays as it is.
4. **It deletes the old in the same pull request** (#2647), and its SQL passes #2654's gates.
5. **It names the ADR it departs from.** A rule that differs from an Accepted ADR lands with its own ADR
   or amendment. `concepts.md` § 9 lists the known departures. The traveller's stored state departs from
   ADR-0219 decision 9 ("a region's visited state is read, never stored").

## What holds on the frozen hash

On `63b5b61d1838`, run r29c, with the suite as it stood at 13:40Z that day:

- the model loaded twice, with `check_function_bodies` on and `ON_ERROR_STOP`;
- `SMOKE PASSED`: 2,607 PASS rows, no FAIL, every case label with a PASS;
- plpgsql_check clean, against its allowlist;
- the round trip: `pg_dump`, then a plain `pg_restore` into an empty database with an empty
  `search_path`, restored 135 tables with every row count equal;
- the release-load probe ran through its last pass with no ERROR.

## Cases written after r29c

These cases are in `smoke/` but the full suite never ran green with them:

| Case | State |
|---|---|
| `traveller-724` | red. The stored paint and a fresh derivation agree, but neither paints the parent. The case's setup is suspected: its border point does not give a tick on two leaves with one parent |
| `traveller-732` | red in run r31; fixed, not run again |
| `time-701`, `time-702` | red in run r31; fixed and passing on a working copy, not in a full run |
| `smoke/27-maps-lists.sql` | run r31 stopped there (`map_nodes_leads_check`); fixed and passing on a working copy, not in a full run |
| `geometry-702`, `geometry-707` | fixed (each tested a boolean that `\gset` printed as `t`), not run again |
| `geometry-708` to `geometry-710` | hang. The helper session holds its transaction open (`dblink` BEGIN), and the main session's COMMIT waits on it. The design must change: the helper draws in autocommit |
| the other cases of `smoke/27-*.sql`, `traveller-460`, `settle-780`, `regions-860` | written for the last review; passing where noted below, never in one full run |

Run r31 gave 2,632 PASS rows and 4 FAIL before it stopped. The suite's copy that runs with the clock
in 2031 held its round trip, with 2 FAIL from older forms of two cases, and was not run again. The case
ids of the readers-by-day group are not yet in `case-ids.tsv`.

## What was measured

All figures are raw, on the measuring machine. `targets.md` § 4 states the rule: measured latencies are
multiplied by 1.7 before they are compared with the budgets of § 3 and § 6, and every report also gives a
×2.3 column for a CX-class box. A budget that holds at ×1.7 and fails only at ×2.3 is a question for the
hosting slice. A catalogue run's batch of 1,000 binds raw, at 3,000 ms, with ×1.7 reported beside it.

| Budget (`targets.md`) | Value |
|---|---|
| a traveller's write | p95 50 ms |
| the map's paint, the progress | p95 100 ms |
| the past-trip picker | p95 300 ms |
| the heaviest traveller's own lines | 2× the budget |
| a catalogue run's batch of 1,000 | 3,000 ms raw |
| an admin's simple save / structural save / open | p95 300 ms / 1 s / 2 s |
| a publish's act | p95 2 s |

- **The scaling lane at 1 and 1,000 travellers** (the heaviest about 3,000 ticks), on the target box's
  caps, at `eb6a7d16253e`, three model changes before the frozen hash:
  - 76 lines, 6 flagged. T03 is a stated false positive. W01, W03, W04, W07 and W08 grow ×1.20 to ×1.31
    for the heaviest traveller from 1 to 1,000 travellers, at 35 to 51 ms at ×1.7 against 100.
  - W14, a tick on a view's root, heaviest: 151.4 ms (257 at ×1.7), a stated overrun: the tick touches
    every leaf of the view.
  - W02, a tick on a continent, heaviest 54.9 ms; T13, a view's paint, heaviest 46.1 ms.
  - T46, a write waiting on the traveller's own re-derive, heaviest 5.11 s (8.7 s at ×1.7).
  - T35, the drift check, which is on no path: heaviest 4.44 s.
  - The background pass after a release, 1,000 travellers: 229.8 s wall, a median traveller 143 ms, the
    longest 5.17 s.
- **The catalogue**: the perf of record's catalogue lines (the full lane, and the first batch of 1,000
  three times) and its tile serving were run at `836ed0199b0a`. Their outputs stayed on the measuring
  machine. The last first batch the working notes hold is 2,811 ms raw at `41792cbb5272` (4,779 ms at
  ×1.7) against 3,000 raw.
- **The writers on the real layer** (GADM 4.1, 356,488 bricks), earlier in the same round: seeding the
  bricks 354.2 s; the base layer's drawing 3,048 s in 64 batches; the canon's shapes 705 s; a view of 25
  sets 660 s; every peak under the 5 GB cap. Canon tiles p95 9.8 ms (main) and 19.6 ms (walk).
- **Session runs, none of record:**
  - r24b: the onboarding tick p95 31 to 36 ms and a trip 34 to 37 ms, over at ×1.7 against 50; the
    admin's lines within (a move p95 409 ms, max 6.2 s behind a curator's settle). The other pgbench
    classes aborted on a script error, since fixed.
  - r26: an admin's move p95 196.3 ms, merge 124.5 ms, cut 137.4 ms; the rule batch at 200 places p50
    1,012 ms.
  - Probes: the onboarding tick's tail came from CPU shared with the admin's worker (p95 36.0 ms beside
    it, 13.7 ms after it) and from sessions made and ended beside the ticks (p95 39.2 ms with a new
    session every 3 s, 12.2 ms without). A warm tick takes 3.3 ms at the median and 22.0 ms for the
    heaviest; a replanned one 23.3 and 42.9 ms. A pooled connection pays the planning once.
- **The rule batch's size**, over 10,000 travellers, ten times the target: a batch commit's work at p50
  is 508.9 ms for 25 places, 741.4 for 50, 884.9 for 75, 1,084.6 for 100 and 1,353.4 for 200. About 320 ms
  does not shrink with the batch. The size stays 200: at the lane's population its p95 is about 250 to 273
  ms and its max 440 ms.
- **Mutations**: every object changed in the round, at earlier hashes: 173 of 173 red, then 17 of 17.
  23 of the 173 were red only on a stale generated file. They were queued to run again, and that run is not
  recorded.

## What was not measured

- the session run of record at 1,000 travellers on the target box's caps: it needs 18 GB available and
  was cancelled while it waited;
- the tile lane on real geometry: the drawing of Brazil, the United Kingdom, Canada and the Canada group,
  and the writers' times on the frozen hash;
- the final mutation run on the frozen hash, control first;
- the counts of the loaded schema (`counts.sql`).

## Mutations not shown caught

Each line names the rule a mutation breaks and the case written for it. None of these was shown to turn
its case red on the frozen model. **A slice that ports a rule writes its case.**

**The traveller's stored state** (#2653). On the model every case passes but `traveller-724` and
`traveller-732`.

- LST2-M01 (`traveller-720`): the pass takes first the traveller whose oldest mark is oldest.
- M02 (`traveller-721`): the pass skips a traveller another call derived meanwhile.
- M03 (`traveller-722`): an erased traveller is never derived again.
- M05 (`traveller-723`): a write derives again the ticks answered back twice.
- M06 (`traveller-724`): a write repaints the regions that hold the regions its ground moved.
- M08 (`traveller-725`): a tick group gone derives again the stretches walked.
- M10 to M14 (`traveller-726` to `traveller-730`): an event on a place, a whole, ground, a work or a
  venue reaches its holders.
- M15 (`traveller-732`): a change of a point of view's kind, party or days marks every traveller.
- M17, M18 (`traveller-733`, `traveller-735`): the drift check names a basis off today's release, and a
  traveller with visits and no state.
- M51 (`traveller-460`): an erasure takes every stored row.
- FRT-M17, FRT-M19, BUILDER-M19 (`settle-720`, `settle-362`, `settle-363`): a proposed version marks no
  holder.
- FRT-M18 (`settle-721`): marked to reach and not to reach in one transaction, a traveller is reached.
- FRT-M27 (`traveller-734`): the drift check names a state off today's axis.
- L3-M29 (`traveller-736`): a sighting reaches the bricks within its radius.

**Readers by day** (#2649, #2653). Each case passes on the model and turned red under its mutation on a
working copy.

- LST2-M20 (`time-700`): a span's countries are read in the borders of its last day.
- M21 (`traveller-781`): the map of a day holds that day's trips.
- M22 (`traveller-782`): a trip's ground holds the trip-less rows of a tick that holds a trip on those days.
- M27 (`time-701`): the picker's "ticked then" is a trip that meets the days.
- M28 (`traveller-780`): a traveller with no rows reads the release of the day.
- M46 (`time-702`): the picker places places as the release of the days placed them.
- M26 (`regions-825`): a view's paint reads the ground of the basis day.
- FRT-M02 (`regions-823`): the map of a day paints in the release its rows read.
- L3-M31, L3-M35 (`regions-824`): the paint is derived and read on the basis it names.
- FRT-M22 (`traveller-783`): a merge moves ticks as `tyr_settle`.

**Drawing and tiles** (#2652). `geometry-700`, `701`, `703` to `706`, `settle-780` and `regions-860`
pass on the model; no mutation was run.

- LST2-M31 (`geometry-709`): a drawing deletes only the names it read.
- M32 (`geometry-704`): a bump takes away the older bump rows.
- M33 (`geometry-703`): a rename alone bumps the tile version.
- M34 (`geometry-705`): a one-leaf region takes the leaf's shape only while its outline is the leaf's.
- M35 (`geometry-706`): a leaf over a drawing at sea is no one leaf.
- M36 (`geometry-707`): a parent takes no bricks of a whole leaf its outlined child holds.
- DRAW-M06 (`geometry-702`): a set that owes a sibling's outline draws the named region alone.
- WL-M04 (`geometry-708`): no shape is written for a region closed before the drawing writes.
- WL-M01 (`geometry-950`): a drawing takes its key locks without waiting.
- L3-M34 (`geometry-701`): a view's tile draws its polygons from the pieces.
- TL-M12 (`geometry-700`): the tile server's role reads the pieces.
- LG-M11 (`regions-822`, red under it on a working copy): the tile bump runs as the settle role.
- FRG-M07 (`regions-826`): equivalent at the suite's size: a one-leaf region's outline equals the union of
  its parts.

**Registers, lists and the release** (#2650, #2652, the maps).

- LST2-M38 (`settle-780`): the register batch takes at most n.
- M39, M40 (`settle-750`, `settle-751`, red on a working copy): a source's register change and a kind made
  captive name their subjects for the worker.
- M41 (`regions-860`): a release's act marks no view for its own commit.
- M43, M44, M55, M58 (`maps-602`, `maps-604`, `maps-601`, `maps-603`, red on a working copy): a whole's
  settle settles its leaves; a settle locks every tree an entry names; it composes again the nodes its
  compositions hold, and those that name a folded record.
- PATH-M03 (`maps-600`, red): every node above a reached node is composed again.
- L3-M01, L3-M02 (`regions-820`, `regions-821`; not run, since they need a fresh load): a release region
  that states no fighting flag, or no lapsed-rule mark, holds it as not stated.

**Restore safety** (#2654, every slice). `grants-831` and `grants-832` pass on the model; the mutation
harness was not run. SP-M01 to M04: a function that a CHECK, an index or a trigger's condition reaches is
schema-qualified or carries its `search_path`, and geometry is compared by its named operator.

## A suspected defect: traveller-731

Not confirmed, not probed, and kept out of `smoke/`. A work ticked without a trip, whose venue has no
pin, marks no one when the venue later gets its pin. The visits slice (#2653) checks it before it ports
the traveller's marks.

## Open items by slice area

The reviews of the last round left these items open. They are kept here rather than filed, so that each
slice picks up its own when it starts. Items a review raised and the model then fixed are not listed.

**World Heritage (#2648), time and gone (#2649), works (#2651).** No open item. #2649 and #2653 share the
readers by day above.

**Admission and curation (#2650).**

- A rule re-applied to a whole kind grows with the kind: a batch of 1,000 took 3,968 ms raw at p95 (9.1 s
  at ×2.3). The batch is now 200, stated and in the background.

**Regions and shape (#2652), with tiles and the admin's geometry.**

- What keys a canon tile and a base-layer tile in a cache. A view's tile carries its tile version; the
  canon's and the base layer's tiles change meaning when a release goes live, and the model offers no key
  but the release id. The slice decides what the web sends and what Martin or a CDN may cache. Martin
  v0.14.2 has no tile cache of its own.
- Whether the product draws the canon above zoom 8. The answer decides whether the pieces are built or
  the zoom ladder is cut.
- Storage per live release, about 0.75 GB of shapes and edges a release, plus about 0.8 GB of pieces.
  At a few releases a year that is a few GB a year; declined at the target.
- One drawing worker takes sets in the order they were named. A view with many large sets delays the
  sets behind it, for minutes at the target; a second worker or an order by size is for more admins.
- Old tile bumps deleted (LST2-M32) and a register batch of at most n (LST2-M38) cannot be told apart at
  the suite's size: a count check in the performance lane would hold them.

**Visits (#2653).**

- A traveller's public map is undecided. `users` has no column for it, visits are the owner's only, and
  `visit_paint(other)` is open to the application's role with no check. Which travellers share, what of
  theirs is shown, and the reader that checks it are a product call.
- What the screen says while a traveller's rows are older than the live release, during the pass after a
  release: nothing, a notice, or the old release's borders. A product call; `traveller_marked()` exists.
- An admin's comparison of a traveller's map under a staged release, if wanted: a slice with a role that
  may derive it.
- The store's concurrency rules (the pass's order, a traveller derived meanwhile, SKIP LOCKED in the
  write, the drawing's NOWAIT) share one `dblink` case, `traveller-369`. A small concurrency suite would
  hold LST2-M01 and M02 with them.
- The commit marks every walker when any settled place has a line. A correlated reach is needed only once
  walkers are many.
- The pass after a run or a release derives each marked traveller again whole, about 0.18 to 0.25 s raw a
  traveller: about 4 minutes at 1,000 travellers, over an hour at 10,000. It also chases the traffic:
  66 travellers were still marked at the end of a pass after a run, and 472 after a release.
- The readers that scan `visit_answers` or read other travellers' rows (T03, T07, T09, T10, T13, T14, T36,
  T42, W03) are flat at 1,000 travellers and would grow past it.
- The drift check T35 took 12.0 s at ×1.7 for the heaviest traveller, over the lane's own 10 s. It is on
  no path.
- The traveller store's tables and `node_compositions` have no measured size in the ledger.

**The SQL gates (#2654).**

- An `ANALYZE` inside a function, under a row-count threshold (`settle_work_tables`, `settle_works`,
  `refresh_world_view_ground`), is a planner lever the hint gate does not see: allowlist it with its
  measurement, or rule it out of scope.
- Two mutation pairs whose equivalence is open (L3-M01 and M02 on DEFAULTs; FRT-M22 and LG-M11 on list
  names) can be closed by a static check of the definer list.

**The session lane** (whoever measures next).

- The lane reads targets.md's budgets, server clocks and the spike's defaults. Not confirmed: the
  re-derive's "rows written" counter is still summed where it should be differenced, and the old repros
  A and B are still in the period although neither was reproduced in 5 tries each.
- A review that reads the application's code names the commit it reads (origin/main at a stated hash).

**The hosting slice.**

- At ×2.3 (a CX-class box): the heaviest traveller's writes W05 to W10 at 102 to 129 ms and W10's median at
  54.6 ms; the reads `visit_paint`, `view_paint`, `other_paint`, `country_progress` and `date_paint` at
  107 to 127 ms; a release's publish act at 2,153 ms; T13's view paint for the heaviest at 121.7 ms.

**Maps (no slice yet).** No open item beyond the mutations above.
