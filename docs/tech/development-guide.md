# Development Guide

Conventions and patterns for writing code in this project. Follow these to keep the codebase consistent and avoid large refactoring sessions.

## Core Principles

### 1. Reuse Before You Create

Before implementing anything new, **search the codebase for similar patterns**:

- **A rule both sides apply:** Check `packages/shared/src/` first — the picture hosts and file types, a held picture's credit pairing, when a moved coordinate is a move and when it matters, the label fold and store rule, the near-global threshold, the curation-log action vocabulary, the changeset equality, the whole-region ceiling, the user roles and the auth providers (`USER_ROLES`, `AUTH_PROVIDERS`), the wording of an elapsed time (`elapsedText`) — imported as `@tyr/shared/<module>` by backend and frontend alike (ADR-0065; § A rule both sides apply, below). A rule you are about to write on one side that the other side already applies goes there, not beside its twin.
- **An endpoint's answer:** Check `backend/src/api/responses/` for a success body's schema before typing one on either side. The frontend imports its generated type from `frontend/src/api/client.generated.ts` (`adminClient.generated.ts` for an `admin` operation) through the client module that calls the endpoint (ADR-0066, ADR-0073; § API Layer, below).
- **Backend utilities:** Check `backend/src/services/sync/experienceUpsert.ts` (the object upsert and its membership), `syncUtils.ts` (single-location write, sync log), `wikidataUtils.ts` (SPARQL, QID parsing), `backend/src/db/membership.ts` (the one spelling of "admitted" and "passed" over a place's memberships), and service-level shared code before writing new helpers.
- **Frontend utilities:** Check `frontend/src/utils/` (kindColors, dateFormat, imageUrl, coordinateParser, mapUtils) before creating inline helpers.
- **Frontend hooks:** Check `frontend/src/hooks/` for app-level hooks and component directories for co-located hooks.
- **Frontend components:** Check `frontend/src/components/shared/` (CurationDialog, AddExperienceDialog, LocationPicker) before building new dialogs or UI patterns.

If similar functionality exists:
- **Extend it** — add a parameter or variant to the existing code.
- **Extract to shared** — if code is duplicated in 2+ places, move it to a shared utility or component.
- **Don't fork** — never copy-paste a function and tweak it. Refactor the original to handle both cases.

### 2. Keep Files Small

**Keep files under ~500 lines of code, and never over 800.** Lines are counted the way the linter counts them: blank lines and comment lines are skipped, so a dense docblock costs nothing — the repo asks for those comments and a raw-line count would tax them. When a file approaches 500, split proactively. 800 is the ceiling `npm run check` enforces: the `max-lines` entry in `backend/eslint.config.mjs` and `frontend/eslint.config.mjs` states that number and names this section, so the guide and the linter are one rule in two places, and a change to either is a change to both (#530). To measure a file with the gate's own ruler rather than `wc -l`, ask the rule for its count:

```bash
cd backend   # or: cd frontend — the config and the eslint binary are the stack's own
npx eslint --rule '{"max-lines":["error",{"max":0,"skipBlankLines":true,"skipComments":true}]}' src/path/to/file.ts
# → "File has too many lines (975). Maximum allowed is 0."
```

The files that were over 800 on the day the ceiling was set (#530) were listed by name in a last block of the config that owned them, at the ceiling they were written under (1000), and that list only shrank: #933 split every one of them, the last — `backend/src/types/index.ts` — along the world-view import's seam, and both blocks are gone. No hand-written file is exempt now, and none is ever added back: a file that would need an exemption is a file to split first. The one relaxation left is `backend/src/db/schema.generated.ts`, whose length is the schema's and which nobody writes (ADR-0064).

Exceptions: files with dense, non-decomposable JSX can exceed the ~500 target if splitting would only add prop-drilling overhead without clarity gain. Use judgment — if a file has distinct responsibilities, it should be split. The 800 ceiling has no such exception for a hand-written file.

### 3. Keep Docs in Sync

**Every code change must update relevant documentation.** This is non-negotiable — do it in the same work session, not as a follow-up.

| What changed | What to update |
|---|---|
| Any code | `docs/tech/` — create or update the relevant technical doc |
| User-facing behavior (UI, workflows, inputs) | `docs/vision/vision.md` — describe what users/curators/admins see or do |
| New/changed API endpoints, auth flows, input surfaces | `docs/security/SECURITY.md` and/or `docs/security/asvs-checklist.yaml`; a door of a new kind (a published port, a tile function, a path outside the declared routes) also its line in `docs/security/api-checklist.yaml` |
| A workflow that runs a model, `CLAUDE.md`, a skill (what an agent is made of) | the agent's rows in `docs/security/agentic-checklist.yaml` (ADR-0249) |
| A call the product makes to a language model: a new one, or its prompt, tools, parser or where its answer goes | its row in `docs/security/llm-threat-model.md` and its surface's rows in `docs/security/llm-checklist.yaml` (#1059) |
| A `Dockerfile`, a service of a compose file: its user, its limits, its ports | its rows in `docs/security/container-checklist.yaml` (#3013) |
| A workflow, an action, a secret CI reads, an app or a webhook on the repository, a setting that decides a merge | its rows in `docs/security/cicd-checklist.yaml` (#3012) |
| A new kind of dependency, a package repository, a way of installing one | its rows in `docs/security/scvs-checklist.yaml` (#3014) |
| A PR that carries a local plan merges | File what the plan holds and the branch did not build as issues, then delete or archive `docs/local/plans/<N>-*.md` (`docs/README.md` § Where things live) |
| New tech doc | Add it to `docs/README.md` index table |
| A line pointer, a count of places or a tally in living prose | Replace it with the symbol, the names or the class (§ What a living document may not say, below) |
| A comment narrating how the rule arrived | State the invariant and link the record (§ What a source comment says, below) |

### What a living document may not say

A living document — `docs/tech/*`, `docs/security/SECURITY.md`, `CLAUDE.md` (and `AGENTS.md`, which links to it), the skill files under `.claude/skills/`, and a code comment — is read as current. A fact copied out of the code into it is a claim that expires without anything looking broken: the sentence stays readable and true-sounding while the thing it pins moves underneath it. Three shapes, one rule (#579, #797):

- **No line numbers.** Reference code as file + symbol, or as `§ Section`: "`RegionList`'s `useVirtualizer`", "`SECURITY.md` § Known Gaps". Every edit above a cited line breaks the pointer while the claim it supports stays true, and nothing checks a pointer between reviews — #578's review re-synced `docs/tech/experience-map-ui.md`'s pointer at the virtualiser twice in one afternoon. A name is searchable and survives edits for free. This one is a gate: `lint:pointers` (`scripts/lint-line-pointers.mjs`, in the `check` tier) refuses a file name followed by a line number wherever living prose lives — a Markdown page, a code comment, a workflow's `#` line — and exempts the records named in its `RECORDS` list, each with its reason. The two shapes below are not mechanised, because no pattern tells a catalogue total from a schema width or an API ceiling; they are the reviewer's, and the review bot reads them as Notes.
- **No count of places — name the places.** "Seven statements read `paired_rows`" is falsified by the eighth writer without a character of the sentence changing (PR #548), and the module inventory in `docs/tech/experiences.md` went stale on five consecutive pushes of PR #495. Name what is counted ("`markVisited`, `markLocationVisited` and `markTreasureViewed` all carry it"), or name the class ("every writer of `image_url`"), or put the enumeration in the same sentence as the count, so the sentence checks itself. A number that does not drift stays: an external contract (Commons answers 50 titles per request), a declared constant or a rule's threshold, a schema width, an id, a date, a named real example. A tally measured from the database — rows, works, sites — is the same defect one step over, with one boundary (#579): a measurement that carries its date or its run number ("dry run 109 of 2026-09-13 admitted…", "on 2026-09-22 the catalogue held 8 842 places") is a record and stays, since a reader can see what it was true of; the same figure stated as a bare present fact ("1382 of 1604 objects", "the catalogue's 8 830 places") is restated as the class it stands for, or re-measured and dated where the figure is the argument — a ceiling's headroom, a threshold's justification. A count of what the code or the prose itself holds never stays in either form.
- **One file, not twins.** A rule stated for more than one reader lives in one file the others link to or are generated from. `AGENTS.md` is a symlink to `CLAUDE.md` for that reason: the hand-kept paraphrase it used to be still said the JWT lived in `localStorage` after it had moved to memory. (On a checkout without symlinks — Windows with `core.symlinks` off — the file is one line naming `CLAUDE.md`, which is still the pointer.)

Where all of this stays legitimate: a point-in-time record — an ADR, an audit report, an issue or pull request, a commit message, a research report under `docs/research/`, a local file under `docs/local/` (gitignored) — describes the code as of a date, and a line pointer or a count there is evidence rather than a standing claim. The same measurement copied from a pull request description into `docs/tech/` becomes one.

The review bot reads a stale count, tally or line pointer as a Note whose fix is to drop the volatile claim and name the class or the symbols — never to refresh the number, which the next change falsifies again. The sweep that does so is also where a claim that was never true gets caught: a sentence read as boilerplate for months is read as a claim once.

### What a source comment says

A source comment is a living document too, and the one read with the least context: whoever opens `componentLineWriter.ts` next has the code and the comment, not the pull request that produced them. It says what is true of the code **now** and why the implementation is not the obvious one — the constraint a reader would otherwise break, the ordering that is not free to change, the number a threshold still turns on, and a pointer to the durable decision (`ADR-0025`, `#706`) when there is one. What it does not hold is the chronology of how that rule arrived: what an older comment said, which pull request changed it, which review found the next exception, how many times a predicate was misspelled on a branch, how the wording evolved. Git history, the issue and the ADR already hold that, as point-in-time records; a comment that retells it is one more copy for the review bot's Ripple phase to keep aligned, and the source file ends up serving as code, ADR, issue log and postmortem at once (#925).

The tells, so a writer and a reviewer find them: *what this comment used to say*, *an earlier version of this paragraph*, *a review found*, *the Nth time on this branch*, *minutes before #N*, and a *used to* whose sentence states nothing about the present. `experienceRoutes.ts`'s `/new-badges/seen` block opened by correcting the sentence its predecessor had been wrong about; `db/membership.ts`'s `placeOfferedSql` counted the times the predicate had been written as a subset of itself; `experienceNewBadge.ts`'s `isNewSql` explained a paragraph that was no longer there. Each now states the invariant those sentences were leading to — the reason the limiter is on this route, the hole a partial spelling of the predicate opens, that neither subquery can multiply rows — and the history stays in `git log`.

What a comment keeps:

- **A measurement that still governs.** The 483 ms zoom-3 tile behind `geom_simplified_coarse` and the 775 000 vertices behind a division's stored focus data (`db/init/01-schema.sql`) are why those columns exist; they justify a current threshold and stay. A number that only compares before with after ("seconds since #851, minutes before it") is chronology, and the pointer alone stays.
- **A pointer without a retelling.** "(ADR-0025)" is the link; three sentences on what ADR-0025 replaced are the copy. Where the *contrast* is the invariant — a suffix match on the picture hosts admits any `*.wikimedia.org` host, deleting a withdrawn point cascades the visit record away — it is stated as a present-tense constraint, not as what the code once did.

**This is not "shorter comments".** The repository's dense explanatory comments are an asset, and the rule leaves them whole where the explanation is the invariant: transaction and lock ordering (`componentLineWriter.ts`'s site before its parts and the region keys their triggers take; `experienceUpsert.ts`'s follow-up statements on the same connection before the commit); a security guarantee (`db/readerPredicates.ts` — *adding a claim requires the row to have been showable; removing one never does* — and why a conjunction spelled in one place cannot be spelled partly); non-obvious Postgres and PostGIS semantics (`'{"a":null}'::jsonb ? 'a'` is presence, not truth; `OLD` is unavailable in an INSERT trigger's `WHEN`; the antimeridian rule in `geometry_focus`); a measured performance threshold. The target is duplicated chronology, not explanation.

A pull request cleans up the narration in the files it changes where the invariant can be stated more directly, and leaves the rest of the repository alone: the sweep of what exists is #579's, and a branch that rewrites comments in files it has no other reason to touch is adding review surface, not value. The point-in-time exemption above applies unchanged — a commit message, a pull request description or an ADR is where the history goes — and the review bot reads a history sentence in a comment as a Note whose fix is the invariant and the pointer, never a request to keep the superseded behaviour on record because it is informative.

## Backend

### Controllers

Controllers live in `backend/src/controllers/`, organized by domain into subdirectories with barrel `index.ts` files.

```
controllers/
├── experience/
│   ├── index.ts                      ← barrel: exports everything
│   ├── experienceQueryController.ts  ← list, get, search, counts
│   ├── experienceVisitController.ts  ← mark/unmark visited
│   ├── experienceLocationController.ts
│   ├── experienceTreasureController.ts
│   ├── curationRegionController.ts  ← reject, unreject, assign, unassign
│   ├── curationEditController.ts    ← a curator's edit of a place's fields
│   ├── curationLogController.ts     ← a place's curation history
│   └── manualExperienceController.ts ← a place a curator creates by hand
├── worldView/
│   ├── index.ts                      ← barrel: named re-exports
│   ├── regionCrud.ts
│   ├── regionMemberQueries.ts
│   ├── regionMemberMutations.ts
│   ├── regionMemberOperations.ts
│   ├── geometryRead.ts
│   ├── geometryCompute.ts            ← drawn save, reset, regenerate, recompute
│   ├── geometryComputeSingle.ts      ← computation: core algorithm
│   ├── geometryComputeSSE.ts         ← SSE streaming for single region compute
│   ├── computationProgress.ts        ← queue, status and cancel of a world view's computation
│   ├── computationLedger.ts          ← its ledger, the channel to the dump worker
│   ├── computationRun.ts             ← the run the dump worker takes
│   ├── computationScope.ts           ← which regions a run computes
│   ├── hullOperations.ts
│   └── helpers.ts                    ← member moves, import match status
├── division/
└── sync/
```

**Rules:**

1. **One file per concern.** Group related handler functions that operate on the same entity/action. A "queries" file handles reads; a "mutations" file handles writes.
2. **Barrel re-exports.** Every domain directory has an `index.ts` that re-exports all public functions. Routes import from the barrel — never from individual files.
3. **Two barrel styles:**
   - `export *` (experience): simpler, use when there are no naming conflicts
   - Named re-exports (worldView): explicit, use when you want to document the API surface
4. **Target: 100–600 lines of code per file** (counted as § Keep Files Small counts). If a controller file exceeds ~600 lines, split by sub-concern.

### Adding a new controller function

1. Find the right file by concern (queries vs mutations vs a new sub-concern).
2. Add the function, export it.
3. Declare its success body as a `z.strictObject` in `backend/src/api/responses/<module>.ts`, the module named like the frontend client module that will call it, and send the body with `respond(res, Schema, body)` (§ API Layer).
4. If the barrel uses named re-exports, add the new function to `index.ts`.
5. Wire it in the route file (`backend/src/routes/`).

### Routes

Routes are thin — they wire HTTP methods to controller functions and apply middleware. No business logic in route files.

```
routes/
├── index.ts              ← builds the router from mounts.ts
├── mounts.ts             ← every declaration list, by the prefix it is mounted under
├── experienceRoutes.ts
├── worldViewRoutes.ts
├── adminDeclaredRoutes.ts
└── ...
```

Every route is declared (`defineRoute`, ADR-0071, § API Layer): it states its access, cache policy, schemas and limiter, and the registry builds the middleware from them. A route written with `router.get(…)` or `router.route(…)` and its middleware by hand fails `lint` (`ROUTE_REGISTRY_RULES` in `backend/eslint.config.mjs`) where its path is spelled as a string or a template; one read from a variable is beyond a selector, so review holds that case. Every endpoint must have:
- **Auth** — `access` on the declaration
- **Zod validation** of body, query and path params — the declaration's schemas
- **Rate limiting** — see `backend/src/middleware/rateLimiter.ts` and `docs/tech/rate-limiting.md`

### Services

Services live in `backend/src/services/`, organized by feature, each file named in camelCase for what it does (`experienceUpsert.ts`, `syncUtils.ts`):

```
services/
├── sync/
│   ├── index.ts               ← barrel with orchestrator + status
│   ├── syncOrchestrator.ts    ← generic orchestration framework: the run's phases, in order
│   ├── syncContract.ts        ← what a sync service implements (SyncServiceConfig)
│   ├── experienceUpsert.ts    ← shared: the object upsert, lock-first, place + membership
│   ├── syncUtils.ts           ← shared: single-location write, sync log
│   ├── wikidataUtils.ts       ← shared: SPARQL queries, QID parsing
│   ├── unescoSyncService.ts   ← source-specific sync
│   ├── museumSyncService.ts
│   ├── landmarkSyncService.ts
│   ├── imageService.ts
│   ├── regionAssignmentService.ts
│   └── types.ts
├── worldViewImport/
│   ├── importer.ts, matcher*.ts, geoshapeCache.ts, …   ← the import and its name matchers
│   └── colorMatch/            ← the CV colour match's computation
│       ├── context.ts         ← the pipeline context and the ports a controller fills
│       ├── pixels/  water/  cluster/
│       ├── geometry/  icp/  assign/
│       └── result/
├── hull/
├── ai/
├── authService.ts
└── emailService.ts
```

**Rules:**

1. **Shared utilities go in shared files.** `experienceUpsert.ts`, `syncUtils.ts` and `wikidataUtils.ts` are reused across all sync services. Don't duplicate their logic.
2. **New source?** Create a new `*SyncService.ts` file that implements `SyncServiceConfig<T>` from `syncContract.ts` and runs through `orchestrateSync` in `syncOrchestrator.ts`. Reuse shared utilities.
3. **Co-locate tests.** Test files sit next to source: `syncOrchestrator.test.ts` alongside `syncOrchestrator.ts`.
4. **Services never import controllers.** The layers run routes → controllers → services → db. A computation that needs a query or a person hands it in as a parameter the controller fills — the colour match's `AssignmentParams.loadChildDivisions` and `PipelineContext.askWaterReview` — so the handler's change and the algorithm's change land in different files, and the algorithm is testable without the database. A spec that drives a controller sits beside that controller, as `controllers/experience/withdrawnPart.db.test.ts` does beside the verdict it drives (`partRecordStateController.ts`). `SERVICE_LAYER_IMPORTS` in `backend/eslint.config.mjs` refuses a static import or re-export from `controllers/` anywhere under `services/`, specs included — `no-restricted-imports` does not see a dynamic `import()`, which is how `wvImportMatchJsBranch.ts` loads OpenCV, so such a loader belongs under `controllers/` by the rule's reasoning rather than its enforcement; `backend/src/services/serviceLayerLint.test.ts` pins the rule in both directions. The same block refuses a value import of `@techstark/opencv-js` there: `controllers/admin/wvImportMatchJsBranch.ts` loads OpenCV once onto `globalThis.__cv`, and a spec that reached another importer would load the WASM build and hang vitest. A type import is erased and stays allowed (`colorMatch/cvTypes.ts`).

### Database Queries

- Every query is raw parameterized SQL on the pool: `pool.query<Row>('... $1 ...', [value])`. There is no ORM and no query builder (ADR-0064).
- The row type comes from `backend/src/db/schema.generated.ts`, one `<PascalCase>Row` interface per table and view in the select shape `pg` returns. A partial select is `Pick<ExperiencesRow, 'id' | 'name'>`; a computed column (a count, an `ST_AsGeoJSON`, a joined field) gets a small type of its own next to the statement. The file is never edited by hand.
- A vocabulary a `CHECK` constraint declares is read from `CHECK_VALUES` (the list) and `CheckValue<'table', 'column'>` (the union); a `VARCHAR` width is read from `COLUMN_WIDTHS`, per element for an array column. Never restate either as a literal — the two guards that used to keep such copies equal are gone, so a copy now drifts silently.
- After any change to a schema file of `db/init/`, run `npm run db:types` and commit the regenerated file. `npm run db:types:check` is the gate that fails otherwise (it needs Docker: a fresh database is built from `db/init` and read back, about half a minute).
- **Never** concatenate user input into SQL strings.
- When you need `SET`/`RESET` to apply to the same connection as your query, use `const client = await pool.connect()` + `client.query()` + `client.release()`. `pool.query()` grabs a random connection each time.
- **A transaction is pinned to one client, always.** `pool.query('BEGIN')` is not a transaction: pg.Pool checks out an arbitrary idle client, runs the BEGIN on it and releases it with the transaction still open. The statements that follow may land on other connections, and a *different request* that checks out the leaked client runs its own writes inside that stray transaction — to be rolled back with it. The shape, as in `curationEditController.ts`'s `editExperience`:

  ```ts
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    // ... every statement of the transaction on `client`
    await client.query('COMMIT');
  } catch (error) {
    // A client whose ROLLBACK also failed must be destroyed, not pooled.
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
  ```

  `inTransaction` (`db/index.ts`) is that shape for a piece of work handed a client — `await inTransaction(async client => { ... })` — and is what a new transaction reaches for first; the writers of `regions` have their own, `inRegionTransaction`, which hands over a `RegionTx`.

  Respond *after* the `finally`, not inside the `try` — a `res.json()` before the release leaves the connection out on any path that throws between the two. `rollbackQuietly` (`db/index.ts`) is what keeps a failing ROLLBACK from replacing the error the caller needs to see, and its return value is the argument `release()` needs to destroy a client that can no longer be trusted. The rule is enforced: `no-restricted-syntax` in `backend/eslint.config.mjs` fails the lint on `pool.query('BEGIN' | 'COMMIT' | 'ROLLBACK' | 'SAVEPOINT' | 'RELEASE' …)`, because the prose form of it lived in a comment for months while four call sites went on doing it (#532).

### Backend Gotchas

- **SSE endpoints name `token` in their Zod query schema.** `EventSource` can't send headers, so JWT is passed as `?token=...`. `requireAuth` reads it before the route's schema parses, and the schema names it (`token: z.string().optional()`) so the documented parameters are the ones sent.
- **`booleanStringSchema` stays as string.** Zod validates `'true'`/`'false'` but does NOT transform to boolean. Controllers use `=== 'true'` string comparison. Don't add `.transform()`.
- **`getExperiencesByRegion`** API sends what a list row draws (`kind_priority` among it), and nothing a card reads: the paragraph, the leaf region names and the source ids come from the detail read `/:id` (#657).

## Database Migrations

The schema is the files of `db/init/`: `01-schema.sql` is the legacy schema,
and each new area goes into a domain file beside it,
gated by the SQL gates (§ SQL in the database, ADR-0227). A fresh database gets every file of
`db/init/` automatically, in name order; `npm run db:migrate` re-applies the
domain files after the pending migrations and never `01-schema.sql`, whose
changes reach a database in use by a migration that holds them too, which
`db:migrate-on-rows` checks (`db/migrations/README.md` § Applying them). Each file's
re-apply first takes the near-places pairing drain's key (`PAIRING_LOCK`), so it
waits for a running backend's drain batch instead of deadlocking with it. A
re-apply that another session deadlocks with, or that times out on a lock, is
tried again, up to three tries with a pause that doubles: it was rolled back
whole, and a domain file re-applies by rule (ADR-0227); any other failure stops
the run at once. The numbered files in
`db/migrations/` carry what a database already holding data cannot get from
re-applying it: one-shot cleanups, backfills, and DDL that fails while the old
rows are still there. Every migration up to the number `db/migrations/BASELINE`
names is folded into `db/init/` (#2132), so a database built from it starts at
the baseline and says so with one marker row in its ledger, and a new migration
is numbered past it.

```bash
npm run db:migrate:status   # what this database has been through, and what is pending
npm run db:migrate          # apply every pending file, in filename order, then re-apply the domain files
npm run db:baseline         # record pending files as applied WITHOUT running them; on an empty ledger, the baseline first
```

The runner records each file in `schema_migrations`, so a database says what it
has seen instead of it being remembered (ADR-0041). A migration changes nothing
the row-type generator reads: the types follow the schema files of `db/init/`
(`01-schema.sql` and the domain files beside it, all loaded into the database
`db:types` reads), which every migration's DDL is also applied to, so it is the
schema edit and not the migration that asks for `npm run db:types` (ADR-0064). Two rules bind a new
migration:

- **Name it `NNN-slug.sql`, numbered past the baseline.** Filename order is the
  order they are applied in; the runner refuses a name outside that shape, a
  number used twice and a number at or below the baseline, which a folded
  migration had, and `backend/src/db/migrationLedger.test.ts` catches each in
  the gate first.
- **Declare your own transaction.** Nothing is wrapped around a migration — most
  files open a `BEGIN`/`COMMIT`, and a wrapper around one that does would end at
  its `COMMIT` and leave the rest unwrapped. Write it to be re-runnable: a file
  the ledger did not record is applied again on the next run.

A new column that references `users` says which it is: the person's own row, `ON DELETE CASCADE`,
or an act, nullable and `ON DELETE SET NULL` (`docs/tech/authentication.md` § Deleting an account).

`npm run check` applies a migration the branch adds to a database that holds
rows before it merges: `db:migrate-on-rows` builds the base's schema, seeds the
base's smoke fixture, applies the file and holds the result to a fresh database
(`docs/tech/gates.md` § A migration on rows). It does not measure locks on real
volumes, which `db/migrations/README.md` § The gate that applies a new
migration to rows says when to measure by hand.

A rename or a drop carries its readers with it, and
`backend/src/db/statementNamesDeclaredColumns.test.ts` fails on the one it
missed: every SQL string literal in `backend/src` is held to the columns
`01-schema.sql` declares — a reference qualified by an alias the literal
declares, anywhere in it, and a bare name in a select list, a `SET` clause or an
`INSERT` column list where a single table owns it. What the extractor cannot
resolve it skips. That is the shape of `tileScopeGuards.test.ts` (and of
`columnBounds.test.ts`, until the generated widths retired it, ADR-0064), a
guard over the schema file's text, and the executable SQL lane (#522) retires
it: there a statement naming a dropped column is refused by the database
itself.

### Rebuilding the database

A database is rebuilt from the schema files, not migrated into a new shape:
`npm run build:project` builds one from an empty database and fills it from
the sources, stage by stage, with no step that reads the old one
(`docs/tech/first-run-setup.md` § Building the project in one command). A
development stack then moves onto the built database and keeps its own as it
was, which `docs/tech/first-run-setup.md` § Switching a development stack to a
rebuilt database describes. Nothing a curator decided and no visit is carried:
the accounts are, and the rebuilt catalogue is curated again.

### A new table chooses its tier

Every relation is `serving` or `workbench` (ADR-0124), and
`TABLE_TIERS` in `backend/src/db/tableTiers.ts` says which. The record is
typed against the generated schema, so a table without a tier fails the
typecheck once `npm run db:types` has run.

- **Serving**: what readers and curators read and write, and what the admin
  screens keep about it. It is created in `public`, as before. A table a
  reader or curator route reads is serving, whatever made it: the region tree
  reads `region_import_state`, which the import writes. So is a table a
  serving one references, since a deployment of the serving tables has to
  carry it for the key to hold: `region_import_state` references `import_runs`.
- **Workbench**: what is built from a public dump, imported, cached or kept as
  intermediate work, which no reader or curator route reads. It is created in
  the `workbench` schema, by name: `CREATE TABLE IF NOT EXISTS workbench.<name>`
  in `01-schema.sql` and in its migration, and `inWorkbench(<name>)`
  (`backend/src/db/workbench.ts`) for a table the code makes at run time. The
  search path finds it by its bare name everywhere else.

`tableTiers.test.ts` holds a table's tier to its schema, and
`tableTiers.db.test.ts` holds that no key runs from `public` into `workbench`.
A key the other way, from a workbench table into a serving one, holds while the
tiers share a database: the dump builds' ledger to `users` (`started_by`),
the coverage survey's tables to the register of kinds (`coverage_kinds`, serving since an arrival's
card reads it, #2342), the Wikidata caches to
`experience_sources` and `region_map_images` to `regions`. What replaces them
when the tiers part is the deployment design's (#1693). A reader or curator
route that names a workbench table is refused by the lint
(`tiers/no-workbench-tables`), which reads the tiers from `TABLE_TIERS`. A reader that needs dump-built data reads a
result precomputed into a serving table.

`db/migrations/README.md` has the rest: how the baseline was made, what
`db:migrate:status` says of a database migrated before it, and what happens to
a database behind it.

### SQL in the database

Beside `01-schema.sql`, the schema is written as domain files in `db/init/`, one area or concern
each, numbered after it (`10-world-heritage.sql`), each idempotent (ADR-0227). The SQL gates
measure and list what those files and every migration on disk create. None is aimed at
`01-schema.sql`: `sql:db` loads it only as the base the domain files are built on, and its restore
check follows a domain object into a legacy function it reaches, so a change to the legacy file can
still turn `sql:db` red (`docs/tech/gates.md` § The SQL gates).

**Every function says why it is not TypeScript**, in the comment directly above it: a line of
that comment starts `Class (x):` (after a block comment's leading `*`), followed by at least three
words of evidence. A marker in the middle of a sentence is not read as one:

- **(a)** an invariant that must hold on every write, where a CHECK, a key, an EXCLUDE or a generated
  column cannot state it (declarative first);
- **(b)** derived state a trigger keeps;
- **(c)** set-based work over many rows, or geometry;
- **(d)** a Martin tile function;
- **(e)** a reader whose answer needs (b) or (c) in one statement.

Everything else is TypeScript: the order of steps, which questions to open and when, calls to outside
services, and policy that will be tuned.

**The limits** match the TypeScript side's sonarjs and max-lines rules: cognitive complexity at most
15 per function, a body of at most 60 code lines, nesting at most 4, a file of at most 800 code lines.
plpgsql_check is clean, every warning included, and no planner hint is written. A domain file
declares no transaction: `db:migrate` re-applies it inside one of its own, so it must also load
there (no `CREATE INDEX CONCURRENTLY`, no `ALTER TYPE … ADD VALUE`: a new value goes into the
`CREATE TYPE`, and into a migration for a database that already holds the type). Nor does it
set `search_path` (`SET` or `set_config()`, at the top level or in a `DO` block): what it creates
is named with its schema, or lands in `public`.

**There is no allowlist.** A function over a limit is decomposed. Where decomposing would turn one
set-based statement into a loop or a round trip, the rule's definition is tightened instead: in
`scripts/sql-gate.mjs` (or `scripts/sql-gate/meter.mjs`), with a fixture at and past the new line
in `scripts/sql-gate.test.mjs` and a sentence here saying what is now counted differently and why. A
slice that needs a planner hint or a plpgsql_check exception brings the list, each entry with its
measurement or reason, and its negative test.

## Frontend

### Component Organization

Components live in `frontend/src/components/`, organized by feature:

```
components/
├── MainDisplay.tsx           ← shell: map + navigation
├── RegionMapVT.tsx           ← map rendering (uses extracted hooks)
├── MapPanel.tsx              ← the panel beside the map: its bar, the region, its two lists
├── PanelBar.tsx              ← the search, the theme and the account, on the map screen; a curator's menu
├── ExperienceList.tsx        ← a region's places: one windowed list
├── ExperienceList/           ← its rows, what narrows it, and the open card's lists
│   ├── wallRows.ts           ← which rows the list has, and in what order
│   ├── PlaceTile.tsx         ← a place as a photograph, or as a row without one
│   ├── PlaceMarks.tsx        ← what is said of a place before it is opened
│   ├── PlaceTick.tsx         ← "I was here", on the photograph or the row
│   ├── PlaceFilters.tsx      ← what to list
│   ├── PersonHeader.tsx
│   ├── FoldRow.tsx
│   ├── useFolds.ts           ← what the list keeps folded at its end
│   ├── useListInView.ts      ← the list and its folds as the map's view leaves them
│   ├── useInViewFilter.ts
│   ├── inView.ts
│   ├── CardLocationList.tsx  ← the open card's lists of places, and their caps
│   ├── LocationRow.tsx       ← one place inside an open card
│   ├── ArtworksList.tsx      ← what a museum holds, as a wall of pictures
│   ├── WorkTile.tsx
│   ├── WorkDialog.tsx        ← one work, large, and the way to the next
│   ├── VisitedStatusButton.tsx
│   └── utils.ts
├── place/                    ← the open place, over the region in the map's panel
│   ├── PlaceView.tsx         ← the way back, the scroller, the wait for the page's code
│   ├── OpenPlace.tsx         ← the page, or a part's card in its place
│   ├── placePageAhead.ts     ← fetches that code once a region is open
│   ├── PlacePage.tsx         ← everything a place says
│   ├── partsCode.tsx         ← fetches the list of a place's parts and a part's card (parts.ts) where there are any
│   ├── PlaceActions.tsx
│   ├── kindWords.ts
│   └── usePlaceDialogs.tsx   ← the curator's dialogs over it
├── ExperienceMarkers.tsx     ← a region's markers: sources, layers, list→map hover
├── WorldExperiencePoints.tsx ← the catalogue's own points, before a region is chosen
├── experienceMarkers/        ← what came out of ExperienceMarkers: the pins and the pointer
│   ├── buildMarkers.ts       ← one marker per point a reader may go to
│   ├── layers.ts
│   ├── useExtentLayer.ts     ← the outline of the place being looked at (ADR-0059)
│   ├── worldPointLayers.ts   ← the world layer's own: the region layer's paint over its read
│   ├── worldPointsView.ts    ← which tier and how much world the viewport asks for
│   ├── useWorldPointInteractions.ts ← a world pin's card, ring and way in
│   └── useMarkerInteractions.ts ← the map's own listeners: card, ring, click
├── regionMap/                ← what came out of RegionMapVT: its hooks, and what it draws over the map
│   ├── HoverPreviewCard.tsx  ← names what the pointer is over, over the map
│   ├── HoveredRegionTooltip.tsx ← names the region under the pointer; its own store subscriber
│   ├── WorldLayerControls.tsx ← which kind the world map draws
│   ├── layerStyles.ts
│   ├── useRegionMetadata.ts
│   ├── useTileUrls.ts
│   ├── useWorldLayer.ts      ← whether the world layer draws, its kind, its fold
│   ├── useMapFeatureState.ts
│   └── useMapInteractions.ts
├── shared/                   ← reusable across features (see shared-frontend-patterns.md)
├── WorldViewEditor/          ← admin world-view editing
│   └── components/
│       └── dialogs/
│           └── CustomSubdivisionDialog/
│               ├── MapViewTab.tsx             ← map-based subdivision UI (hooks below)
│               ├── SubdivisionMapLayers.tsx   ← what the map draws: image, context, divisions
│               ├── subdivisionMapColors.ts    ← each layer's GeoJSON, coloured by group (pure)
│               ├── useGeometryLoading.ts      ← geometry fetch, fit-bounds, feature building
│               ├── useDivisionOperations.ts   ← split/cut/assign/moveToParent tools
│               ├── useSubdivisionMapHover.ts  ← what the pointer is over, and the cursor for it
│               ├── useImageColorPicker.ts     ← eyedropper color sampling from reference image
│               ├── AIAssistTab.tsx
│               ├── aiAssistTypes.ts
│               ├── useAIModelManager.ts
│               ├── useAIUsageTracking.ts
│               └── AIUsagePopover.tsx
└── admin/
    ├── WorldViewImportTree.tsx    ← main tree component + mutations
    ├── TreeNodeRow.tsx            ← row orchestrator (expand, name, delegates to below)
    ├── TreeNodeActions.tsx        ← match-status chips + action buttons
    ├── TreeNodeContent.tsx        ← division lists, suggestions, shadow rows
    ├── importTreeUtils.ts         ← pure tree-walking helpers (no React deps)
    └── treeNodeShared.tsx         ← shared Tooltip wrapper + ShadowInsertion type
```

**Rules:**

1. **Co-locate extracted hooks and types.** When you extract hooks or types from a component, keep them in the same directory (or a sibling directory named after the feature). Don't scatter them across the tree.
2. **Feature directories for complex components.** If a component needs >2 extracted files, create a subdirectory (e.g., `regionMap/` for RegionMapVT's hooks, `CustomSubdivisionDialog/` for AIAssistTab's extractions).
3. **Shared components go in `shared/`.** If a component is used from 2+ unrelated features, it belongs in `frontend/src/components/shared/`.
4. **Names say what a file is.** A component file is `PascalCase` (`RegionMapVT.tsx`), a hook `useCamelCase` (`useNavigation.tsx`), and everything else camelCase for what it does (`importTreeUtils.ts`). Indentation is two spaces throughout, and ESLint is the source of truth for the rest of the style: `npm run lint` and `npm run lint:fix`.

### Extracting Hooks from Large Components

This is the primary technique for keeping React components manageable. The pattern:

1. **Identify a cohesive group of state + logic** (e.g., all hover/selection state, all tile URL computation, all API model management).
2. **Create a `use*.ts` hook** in the same directory or a feature subdirectory.
3. **Pass shared refs as parameters** — the parent keeps `mapRef`, `mapLoaded`, etc. and passes them to hooks.
4. **Each hook returns only its own state/callbacks** — no god-object returns.

Example from `RegionMapVT.tsx` → `regionMap/`:

```tsx
// RegionMapVT.tsx — parent keeps shared state
const mapRef = useRef<MapRef>(null);
const [mapLoaded, setMapLoaded] = useState(false);

// Each hook receives what it needs
const tileUrls = useTileUrls(worldViewId, regionId, tileVersion);
const metadata = useRegionMetadata(worldViewId, regionId);
const featureState = useMapFeatureState(mapRef, mapLoaded, ...);
const interactions = useMapInteractions(mapRef, mapLoaded, ...);
```

### Extracting Types

When interfaces are shared between a component and its extracted hooks/sub-components:

1. Create a `*Types.ts` file (e.g., `aiAssistTypes.ts`).
2. Import types from that file in all consumers.
3. **Re-export types** from the original component if external consumers import them:
   ```tsx
   export type { UsageStats, LastOperation } from './aiAssistTypes';
   ```

### App-Level Hooks

Hooks in `frontend/src/hooks/` are app-wide concerns shared across many components:

| Hook | Purpose |
|------|---------|
| `useAppAddress` | The app's address, read and written through one door — see [addresses.md](addresses.md). Nothing else touches `useSearchParams` or `navigate` for app state |
| `useAddressedRegion` | The selected region: the object, the read that restores it from the address, the degradation and the canonical slug |
| `useDocumentTitle` | The tab names the place the page is showing |
| `useNavigation` | World views, divisions, breadcrumbs, tile version |
| `useAuth` | Authentication state, login/logout |
| `useExperienceContext` | Experiences, selection (read from the address), what the map is showing, what the reader chose to list |
| `useShownPlaces` | The places the reader asked to see of a region, the same for the list and the map |
| `useKindCounts` | How many places of the kind shown each region of one level holds |
| `useHoverContext` | What the pointer is over — a store, not state, and read where it is drawn. The provider is mounted by `ExperienceProvider` |
| `useRegionHover` | Which region the pointer is over — the same store shape, mounted by `NavigationProvider`. As context state it re-rendered every `useNavigation` consumer per mouse move |
| `useSeenWindowIds` | Which rows a windowed list's viewport has held, accumulated and flushed on a timer — what New-badge impressions may honestly report |
| `useVisitedRegions` | Region visit tracking |
| `useVisitedExperiences` | Experience visit tracking, mutations, over the calls in `api/visited.ts` |
| `useRegionLocations` | Batch location fetching, the sections' places with the list's |
| `useNewBadgeImpressions` | Reports which "New" chips actually rendered, so the reader's personal window starts from a real impression |
| `useEditForm` | A dialog's fields, what changed, what is sent (an emptied field as `''`), and a refusal's reasons on the fields they name — the form layer every data-editing dialog declares its fields to — the curation dialog, the new-place dialog's Create tab, the world view dialogs, the header's inline editors and the region dialog (ADR-0076). Its spec is the one statement of those rules |

**Don't put component-specific hooks here.** A hook that only serves one component (like `useMapFeatureState`) stays co-located with that component.

### Utility Modules

Shared utilities live in `frontend/src/utils/`, one module per concern:

| Module | Purpose |
|--------|---------|
| `appUrl.ts` | The URL grammar: parse, build, slugs, the redirect of older forms. One module, with a round-trip test |
| `kindColors.ts` | The colour of a place's kind where a surface tells kinds by it (`experienceColor`, refined by the type for World Heritage) |
| `experienceTypes.ts` | The closed vocabulary of types per kind (`typeOptionsFor`), and which vocabulary a value is from (`typeVocabularyOf`) |
| `dateFormat.ts` | Date/time formatting helpers |
| `imageUrl.ts` | Thumbnail URL generation |
| `queryInvalidation.ts` | TanStack Query cache invalidation helpers, over the key factory in `api/queryKeys.ts` — the one place a query key is built (#790) |
| `scrollUtils.ts` | Programmatic scroll-to-element |
| `coordinateParser.ts` | Coordinate string parsing |
| `mapUtils.ts` | Map helper functions |

For detailed exports and usage guidance, see [shared-frontend-patterns.md](shared-frontend-patterns.md).

**Rules:**

1. **One concern per file.** Don't create a `helpers.ts` grab bag.
2. **Extract when used in 2+ files.** If you're about to copy-paste a utility function, extract it here first.
3. **Co-locate tests.** `coordinateParser.test.ts` sits next to `coordinateParser.ts`.

### Shared UI Patterns

Before writing any inline UI pattern, check `frontend/src/components/shared/` and `frontend/src/utils/`. If a shared solution exists, use it. If you're writing something that 2+ components will need, extract it to shared before duplicating.

For example: use `<LoadingSpinner />` instead of writing another centered `CircularProgress`, or the theme's `success.main` for the visited green instead of hardcoding a hex color.

The full inventory of shared components and utilities — including a "use this, not that" reference table — is in [shared-frontend-patterns.md](shared-frontend-patterns.md). Keep that doc updated when extracting new shared code.

### API Layer

All API calls live in `frontend/src/api/`.

**A module calls the API through the client generated from the OpenAPI document** (ADR-0073). `src/api/client.generated.ts` is Orval's output: one function per operation, whose path, query parameters, body and answer are typed from the document, and a URL builder (`getGet…Url`) beside it. The operations tagged `admin` are generated into `src/api/adminClient.generated.ts` instead, and only the admin screens' modules (`src/api/admin/`) import it: Rollup keeps every export something imports in the chunk of the module that defines it, so in one module every admin endpoint loaded on every visitor's page (#1850). The operations only a curator may call (`x-access: curator`) are in `src/api/curatorClient.generated.ts` for the same reason: a module that is on every page imports types from it, never a function or a value, and one a traveller may open fetches the calls at the press (`curatorsCalls` in `OpenPlace.tsx`). An admin module that calls an operation another role shares imports it from `client.generated.ts`. The builder returns the path alone; where a URL goes to `EventSource`, the one transport that cannot send a header, or to `AuthImage` / `useAuthBlobUrl`, which read it through `apiFetch`, put `API_URL` in front of it, as `apiFetch` does for a call. Never hand an API image's URL to a bare `<img>` or a canvas: no image URL carries the token, so the request answers 401 (ADR-0074). Every function calls `apiFetch` (`fetchUtils.ts`), which adds the origin, the cookies and the session's token by the call's `tokenPolicy` — refreshed before the call when it is about to expire and once more on a 401, by default — throws an `ApiError` carrying the server's sentence — and, for a validation refusal, the fields its `details` name (`fieldIssues`, the first folded into the message, so a dialog that shows `error.message` names the field), with the whole body as `answer` for a refusal that carries more than its sentence: the route declarations type answers only, so the module that reads such a refusal checks its shape (`regionsWithoutGeometryOf` in `worldViews.ts`) — and reads a 204 as `undefined` and an image as a `Blob`. The module keeps its domain-named function and calls the generated one inside it, so a request the backend does not take fails to compile. A type the web names that no route answers with, such as `ExperienceLocation` (the fields two answers share), is derived from the generated models with `Omit` or `Pick` rather than declared field by field (ADR-0074). Regenerate with `npm --prefix frontend run api:client` after `npm --prefix backend run api:openapi`, and never edit the output; the `api:client` gate holds it to the document.

Every module calls through it. A read whose endpoint answers 204 for "there is none", as the geometry reads do for a region or division with no stored outline, gets `undefined` from the generated client, and `fetchRegionGeometry` and `fetchDivisionGeometry` answer null (`fetchUtils.noContent.test.ts`) — never an empty array, which passes a caller's null test while carrying none of the answer's keys.

**A call whose token differs names its token policy** (`TokenPolicy`, `apiFetch`, ADR-0073 decision 2), never a request built by hand. `changePassword` (`api/auth.ts`) is `strict`: its endpoint answers a wrong *current password* with 401, and the default `session` policy reads every 401 as an expired token — so the default would rotate the refresh family and send each wrong attempt again, and past `refreshLimiter` the form would say the session could not be renewed instead of "Current password is incorrect". `strict` takes the token from `requireFreshToken()`, ends a spent session before sending anything, and leaves a 401 to the endpoint; the reasoning is in [authentication.md](authentication.md) § Password Security, and `apiFetch.test.ts` pins it. `logout` is `as-held`: it sends the token `useAuth` held before clearing its state, as it stands, because a refresh would rotate the cookie logout revokes, and a refreshed token is not the one to blacklist ([authentication.md](authentication.md) § Token Lifecycle). The calls that need no session (login, registration, verification, the code exchange) are `as-held` too. `getCurrentUser` names its own `Authorization`, which wins over the token held. `refreshSession()` alone stays a plain `fetch`, since the policies rely on it.

**An endpoint's answer is declared once, on the backend** (ADR-0066). Its success body is a Zod 4 schema in `backend/src/api/responses/<module>.ts`, where `<module>` is named like the client module below whose function calls the endpoint. The web's types are generated from those schemas, through the OpenAPI document, into `client.generated.ts`, or `adminClient.generated.ts` for the `admin` operations (ADR-0073). The client function names the generated type, and its module re-exports it, so a component imports a call's answer from the call's module. A call's answer is never declared in `frontend/src/api/`.

The schema describes the wire, meaning what `JSON.parse` yields on the client:
- Every object is a `z.strictObject`. The generator refuses a plain `z.object`, whose parse would strip an undeclared key and pass while the key still went out.
- A timestamp is `z.iso.datetime({ offset: true })`, and the handler converts its `Date` with `toISOString()`.
- A vocabulary is read from where it is stated: `z.enum(CHECK_VALUES.…)` for a CHECK list, or the backend constant that holds it.
- A fixed-length array is a `z.tuple`, which the generator renders as `[number, number]`, and a tuple with a rest element is refused. `FocusBbox` and `AnchorPoint` in `responses/regions.ts` are the camera frame the map's reads carry.
- A field's meaning goes in `.describe()`, which reaches the generated type as JSDoc and later the OpenAPI document. Why the handler does what it does stays in comments.
- A rule across keys is a refinement (`superRefine`) on the schema.
  - Zod's `toJSONSchema` does not carry a refinement, so the rule reaches neither the generated type nor the JSON Schema. Only `respond()`'s parse holds it, and only outside production.
  - A refinement that a second module needs lives beside `respond()` in `backend/src/api/`, because a response module exports schemas only.
- A schema module imports only `zod/v4`, the generated row types, vocabulary constants, the schemas of other response modules, and the pure helpers beside `respond()` in `backend/src/api/`. The generator imports every schema module, so nothing a schema imports may open a pool or read the environment.

The handler sends the body with `respond(res, Schema, body)`, from `backend/src/api/respond.ts`. A server-sent stream writes each event with `writeEvent(res, Schema, event)` beside it, and the stream's events are one schema, a union of their kinds (`ComputeProgressEvent` in `responses/geometry.ts`). Its headers are out before the first event, so a mismatch cannot become a 500: it throws into the handler, whose catch ends the stream with an error event. The body is typed from the schema, so an undeclared key in the literal, a `Date` where the wire says string, a value outside a vocabulary or a missing key fails `tsc`. Outside production, the body is also parsed strictly before it is sent, which covers both unit lanes, the dev stack, the smoke lane and `test:db`. A mismatch is a 500 that names the route and the issue paths. Call `respond()` outside any `try` whose `catch` answers with its own message, and after a transaction's `COMMIT` rather than inside it: otherwise that catch swallows the named 500, or answers a committed write with a `ROLLBACK` that has nothing left to undo.

TypeScript checks only the keys a literal writes itself, so build the body to write every key:
- An optional key is written as `key: cond ? value : undefined`, never as `...(cond ? { key } : {})`. JSON drops the `undefined`.
- A fragment spread into the body is typed as a `Pick` of the schema's type.
- Rows are typed from the generated row types (§ Database Queries) and mapped key by key, never passed through as `result.rows`. An untyped row is `any`, and `any` satisfies every type.
- A resource that several endpoints answer with is one schema and one mapper over one SELECT. Every region answer is `regionOf` over `REGION_SELECT_SQL` (`controllers/worldView/regionAnswerRows.ts`), and a write answers with that read rather than with its own `RETURNING`. A narrower copy for one endpoint drifts from what the client does with the answer, which is the same thing whichever endpoint it came from.

The runtime parse catches what the compiler cannot, on every path a lane exercises. Error bodies stay `{ error }`.

**A route is declared once, and its middleware follows from the declaration** (ADR-0071, #793). A route file is a list of `defineRoute({ … })` from `backend/src/api/route.ts`, and `routerOf(list)` builds its router:

- `summary` is required: one line on what the route does for its caller, checked against its handler rather than read off the path, sentence case, no trailing period. It is the operation's summary in the OpenAPI document and the description a generated client's method carries, so two routes may not share one (`api/openApi.ts` refuses it), and where two differ (one region or a selection, a preview or the act) it says how.
- `access` (`public`, `optional`, `signed-in`, `curator`, `admin`) and `cache` (`no-store`, `revalidate`, `shared-revalidate`, `token`, or `{ maxAge }` for an answer the browser may reuse for that many seconds, written onto the answer alone, so a failure says `no-store`) are required. `token` is for an answer that hands out an access token — `no-store` with the `Pragma` RFC 6749 § 5.1 asks for — and `routerOf` requires it of any route whose response schema declares `accessToken`. `shared-revalidate`, the one a shared cache may keep, is only for a `public` route; a gated route lets a shared cache keep its answer only as `{ maxAge, shared: reason }`, the reason stating why the answer is the same for everyone who may ask (the admin image proxy, a Commons picture unchanged), and `routerOf` refuses an empty one.
- A `:name` in the path must be named by the `params` schema. `query` and `body` are the other schemas, `response` the answer's, `limiter` the rate limiter if any (`docs/tech/rate-limiting.md`).
- **A query parameter a route does not declare is refused with 400** (#1099), never answered as if it were absent. The registry holds every request to its `query` schema made strict, and a route that declares no query to an empty one (`strictQueryOf` in `api/route.ts`), so a client that misspells `worldViewId` is told rather than answered for the default world view. A `query` schema is a `z.object`, and one that is not fails when the router is built. There is no parameter every route accepts: a stream declares its `token` in its schema like any other, and a cache-busting `_v` belongs to Martin's tile URLs, not the API's. The web's generated client and a native one send only what the document declares, so they are held to it by construction. The one route whose query a third party writes is Google's sign-in callback, where Google puts its code, state and scope and adds what it likes. It says so in its declaration (`foreignQuery`, with the reason, which `routerOf` requires) and is held to no schema, passport reading the query itself.
- The chain is the same for every route: limiter, the caller, the cache header, the reading of the body, params, query, body, scope, handler. A refused caller gets its 401 or 403 before any 400, and a handler never runs on input its schemas refused.
- **A body is read by the route that declares one, and holds at most 1 MB** (ADR-0296). A route that needs more says how much and why (`bodyLimit: { megabytes, why }`) and joins the list in `routes/largeRequests.test.ts`. Past the limit the answer is 413 with the limit in its sentence. A limiter that decides by the body is the route's `bodyLimiter`, since a `limiter` runs before the body is read. A form a third party posts is read only where `foreignForm` says who posts it: Apple's answer to a sign-in.
- **A `GET`'s statements are cancelled after 30 seconds, and answered 503** (ADR-0296). The registry marks the handler's work (`asRequestRead`, `db/requestReads.ts`), and `pool` gives marked work a connection with that limit, so a controller asks `pool` as ever. A job the handler starts and leaves running, a write and a stream are not held to it. An admin's read over a whole world view or the whole catalogue declares `longRead` with its reason. A handler that catches its failed read throws `readFailure(error, sentence)`, so the 503 is not hidden behind its own 500.
- The handler takes `{ params, query, body, caller }`, typed from the schemas, and returns the body, which the registry sends through `respond()`. It returns `NO_CONTENT` for a 204 where the declaration says `noContent: true`, and a route that only ever answers 204 declares `response: NO_BODY`. A create declares `status: 201`. A server-sent stream declares `response: stream(EventSchema)`: the registry opens it, the handler writes each event with the `send` it is handed, and the registry ends it when the handler returns. An image declares `response: IMAGE`, and its handler returns `{ contentType, bytes, crossOrigin? }`, where `crossOrigin` lets a page on another origin draw it (a canvas reading the review crops). A table for a spreadsheet declares `response: CSV`, and its handler returns the whole text, every text cell already safe from being run as a formula (`controllers/user/exportCsv.ts`). A redirect the handler writes itself declares `response: REDIRECT`; where middleware of its own writes it (passport), the handler waits on `whenAnswered(res, next => …)`, which settles when the response finishes, since passport never calls `next` after a redirect. A `public` route's handler gets no `caller`, so a handler that shapes its answer by who asks does not compile there.
- `scope` names the world view an answer belongs to, read from the parsed input (`{ regionId }` or `{ worldViewId }`, or `undefined` for an optional filter). The registry answers 404 to anyone but an admin where it is hidden, after the body and before the handler.
- A handler's spec answers a request on its declared route with `answer(routeAt(routes, path), req, res)` from `backend/src/api/routeTesting.ts`: the route's own schemas parse the request, and what the handler throws answers as the error handler would.
- A handler fails by throwing: `notFound`, `badRequest` and `createError` from `middleware/errorHandler.ts`, or `failure(sentence, status, code?)` for a sentence the product wrote, which stays readable at a 5xx in production. A refusal whose answer carries more than its sentence — a stale card's 409 with the row as it now stands, for the client to redraw from — is thrown as `new Refusal(status, body)`, which the error handler sends as written and does not log as a failure; its `error` is a sentence the product wrote, and no key is an error's own text.
- `routerOf` refuses, at startup, a route an earlier one shadows (`/:id` above `/search`).

Request schemas are on `zod/v4`, as the response schemas are. Every route is declared. Under `/api/admin` the list is `routes/adminDeclaredRoutes.ts`, which spreads the world view import's in `routes/adminImportRoutes.ts` and its colour-match review, streams, images and geoshape in `routes/adminImportReviewRoutes.ts`. Every list is mounted from `routes/mounts.ts`, the one table of prefixes and declarations that `routes/index.ts` builds the router from. They are modules of their own, which import each handler from its own controller module, so a handler's spec can answer through them without importing the CV pipeline — the colour-match stream imports its pipeline when a run starts. The declaration being the only way to write a route is what `ROUTE_REGISTRY_RULES` in `backend/eslint.config.mjs` holds, pinned in both directions by `backend/src/api/routeRegistryLint.test.ts`; the Cache-Control lint rules and the specs that counted each hand-written override are gone with the last hand-written route, since a policy is now a field the registry writes.

A success body sent around `respond()` fails `lint`: a `no-restricted-syntax` entry in `backend/eslint.config.mjs` (`RESPONSE_SHAPE_RULES`) reports a bare `res.json(…)`, or a `.json(…)` after a literal 2xx status, and the same with `send` when its argument is an object or array literal, which Express sends as JSON. It reads every source file but the specs and `respond.ts` itself. An error answer passes, including one whose status is a variable, and so does a `send` of a Buffer, a string or a name, whose type the rule cannot read. The rule exempts an endpoint only line by line, with an `eslint-disable-next-line` that names the issue deciding whether it stays: the endpoints the web does not call, #1006 and #1033.

An error body carries a sentence written for its reader, never the error's own text (#1021). A driver, an HTTP client or a model SDK writes table names, URLs and internals into `err.message`. A handler that catches its own failure logs the error with `console.error` and answers a fixed sentence. Where the error can name a person (an account's row, a visit's notes, a letter), the line prints `loggedError(error)` (`backend/src/middleware/loggedError.ts`): the message, stack, codes and causes, without the row a database error quotes and with every email address masked. `errorHandler` logs everything that way. A cause the reader can act on is named by a code, the way the AI routes answer `quota_exceeded` (a declared route passes it as `failure`'s third argument). A failure the product names in its own words is thrown as a `ReaderFacingError` (`backend/src/api/readerFacingError.ts`), and `sentenceFor(err, fallback)` shows that sentence where any other error gets the fallback: the picture repair's "Wikidata did not answer, so nothing was changed — try again later" is the admin's only word that nothing changed. `ERROR_TEXT_RULES` in `backend/eslint.config.mjs` fails `lint` on an error's `.message`, the error passed to `String()`, turned into a string by its own `toString()` or interpolated whole into a template, inside a response body (`json`, `send`, `respond`), a redirect's address, a stream's event (`sendEvent`, `writeEvent`) or a progress status (`status`, `statusMessage`). The string cases read the error by its name (`e`, `err`, `error`, or a name ending in `Err` or `Error`), since `String(id)` or `${id}` in a body is an ordinary value. A value read into a variable first is beyond a selector, so review holds that case. `backend/src/middleware/errorTextLint.test.ts` pins both directions of the rule.

After changing a schema, run `npm --prefix backend run api:openapi` and then `npm --prefix frontend run api:client`, and commit both files: `backend/src/api/openApi.test.ts` fails while the document lags the schemas, and the `api:client` gate while the client lags the document.

The same declarations are the API's OpenAPI 3.1 document, `packages/shared/src/openapi.generated.json`, which the web's client and a native one are generated from (ADR-0072, ADR-0073). `backend/src/api/openApi.ts` computes it from `routes/mounts.ts`, and `zod-openapi` renders each schema as a request where it is one and as a response where it is one:
- Each route is an operation. Its id is the method and the path (`getWorldViewsByWorldViewIdRegions`), its tag the first path segment, and its `x-access` the declared access, with `security` saying whether a bearer token is required, optional or ignored.
- Parameters come from the `params` and `query` schemas.
- The body and the answer are components. A response schema keeps its export name, and a request body is named after its export in `types/` (`renameRegionSchema` becomes `RenameRegionBody`). A stream's body is `text/event-stream` text, with its event schema named in `x-event-schema` (OpenAPI 3.1 has no place for the schema of each event), an image `image/*`, a redirect a 302 and `NO_BODY` a 204. Every failure is the `Error` body.
- A schema that holds itself needs a name, given where it is declared with `.meta({ id })`, as `ImportTreeNode` is. A component the library would have to name `__schemaN` fails the build, a component no operation reaches is pruned, and the components are sorted.

After changing a route or a schema, run `npm --prefix backend run api:openapi` and commit the document. `backend/src/api/openApi.test.ts` fails while it is not what the declarations render to, and `npm run lint:openapi` runs Redocly's recommended rules over it (`packages/shared/redocly.yaml`, where each rule turned off carries its reason).

When adding a new endpoint:
1. Add the function in the appropriate `api/*.ts` file — the module of the caller it serves, which a URL's prefix does not decide. Everything under `/api/experiences` is three modules: `experiences.ts` for what a reader's screens ask of the catalogue, `reviewQueue.ts` for the review queue's calls (`/api/experiences/review/…`) and `curation.ts` for a curator's writes on one object (#933).
2. Declare the answer's schema in the backend module of the same name, regenerate, and name the generated type as the function's return type. Re-export it from the client module.
3. Use the API function in a hook or component — never call `fetch` directly from components.

### MapLibre Gotchas

**Fonts and symbols:**
- A label over the basemap takes `LABEL_FONT` (`constants/mapStyles.ts`): the basemap's server has Noto Sans in Regular, Bold and Italic only.
- A map takes `BASEMAP_STYLE` and `BASEMAP_ATTRIBUTION_CONTROL`, never a tile host of its own (`docs/tech/maplibre-patterns.md` § The basemap and our own layers over it).

**Overlapping interactive layers — prefer main tiles:**
- When multiple interactive layers overlap at the same point (e.g., ancestor context layers behind main children tiles), `event.features` returns features from ALL layers — and the first element is NOT guaranteed to be from the topmost visible layer.
- **Apply the same fix to ALL event handlers.** If a click handler needs to prefer main tile features over context features, the hover handler needs the same logic. These share the same `event.features` source — fixing only one leaves the other broken.
- Pattern: `const preferred = features.find(f => !f.layer?.id?.startsWith('context-')) ?? features[0]`

**MVT tiles expose a subset of DB columns:**
- Martin tile functions select specific columns — NOT everything from the table. In particular, `focus_bbox` and `anchor_point` are NOT in MVT properties (they're large and rarely needed for rendering).
- When building state objects from tile click data, expect missing fields. Don't fly-to using imprecise tile geometry when the API can provide accurate `focusBbox` shortly after.
- Pattern: skip immediate action for data you know is missing, let an API response enrich the state, then react to the enriched state.

**Feature ID expressions:**
- Use `['id']` (MVT feature ID), NOT `['get', 'id']` (property lookup). PostGIS `ST_AsMVT(..., 'id')` strips the `id` column from properties when used as `feature_id_name`.

For the full reference with examples, see [maplibre-patterns.md](maplibre-patterns.md).

## Splitting Patterns — When and How

### When to split

| Signal | Action |
|--------|--------|
| File > 500 lines of code | Look for split opportunities |
| File > 800 lines of code | The lint fails — split now |
| File has 2+ distinct responsibilities | Split by responsibility |
| You're about to add a new responsibility to an already-large file | Extract the new code into its own file from the start |
| Hook has 3+ `useState` + related logic that could stand alone | Extract to `use*.ts` |

### How to split (backend controllers)

1. Create new files in the same directory, named by concern.
2. Move functions — don't copy. Each function lives in exactly one file.
3. Update the barrel `index.ts` to re-export from the new file.
4. Delete the old file (or trim it).
5. Run `npm run check` — if routes import from the barrel, zero consumer changes needed.

### How to split (frontend components)

1. **Hooks first.** Look for state + logic that can become a custom hook.
2. **Sub-components second.** JSX blocks that take clear props can become their own components.
3. **Types third.** Shared interfaces go to a `*Types.ts` file.
4. Keep files in the same directory or create a feature subdirectory.
5. The parent component should read like an outline — hook calls at the top, clean JSX below.

### How to split (test files)

1. **By the surface under test.** The pieces are siblings in the same directory, named for what they ask about: `ReviewQueue.test.tsx` keeps the open questions, and `ReviewQueue.admission.test.tsx`, `.parts` and `.held` hold the review page's other cards.
2. **Keep the outer `describe`.** Every case then keeps its full name, so test history and a reviewer's search still find it.
3. **Each file installs its own `vi.mock`s.** A module mock belongs to the file that installs it, and so does the `vi.hoisted` value its factory reads.
4. **Share what the siblings need, once.** Fixtures, typed handles on the mocked calls and the answers each case starts from go to one co-located helper (`reviewQueueFixtures.tsx`, `reviewQueueCardMocks.ts`, `publishController.fixtures.ts`), never to a copy per file: the copies are what drift when the code under test makes one more call.

### A rule both sides apply

A rule the backend and the frontend both apply is declared **once**, in `packages/shared`, and imported by both as `@tyr/shared/<module>` (ADR-0065). Until #789 such a rule was written twice — once per side, because no import crossed the two packages — and held equal by a backend test reading the frontend's copy as text; six of those pins are gone with the copies.

**What goes in** is what both sides apply *and the browser must already know*: a list a card is drawn from and a run writes by (`pictures`), a fold a form and an endpoint compare names with (`labels`), a threshold the map and the database measure by (`geometry`), a vocabulary the schema constrains and a screen labels (`curationLog`, `auth`), an equality a run and a review card read by (`equality`), a ceiling a route enforces and a client asks for (`catalogue`), a distance and the thresholds a run and a review card decide a move by (`moves`). Everything in the bundle is something the frontend already shipped; nothing in the package authorises anything. One file is generated rather than written: `openapi.generated.json`, exported as `@tyr/shared/openapi` — the API's OpenAPI document, which the web's client is generated from (ADR-0072, ADR-0073). No module imports it, and it is never edited by hand.

**What stays out** is anything that needs a runtime: a module that imports Express, React, `pg`, Zod or MapLibre, or reads `import.meta.env`, stays on its side — the package's `tsconfig.json` has `"types": []` and no DOM lib, so it would not compile there. A rule that is SQL text (`tidyLabelSql`) or a fetch address (`pictureFetchUrl`) stays on the backend beside the shared rule it spells.

**How it is built** — it is not. The package ships TypeScript source through subpath `exports`; each consumer's own `tsc`, `tsx`, Vite and vitest read it directly, so a type error in the package fails both sides' typecheck as well as `typecheck:shared`. Two rules follow: **one module, one concern, no relative import of a sibling** (Node's own type stripping runs the backend's emitted `dist/` against the source, and `./labels.js` does not exist on disk — a spec imports its module with `.js`, which only vitest resolves), and **no barrel** (a consumer bundles only the modules it imports). Its specs sit beside each module and run in the backend's unit lane, the way `scripts/*.test.mjs` do; its lint, typecheck and knip are its own gates, installed with `npm ci --prefix packages/shared`.

**Where the schema is a third statement** of the rule — a `CHECK` list, an enum — the package is held to it by a type: `backend/src/db/curationLogActions.test.ts` asks `expectTypeOf` whether the package's union and the generated `CheckValue<…>` (ADR-0064) are the same, and `tsc` fails before the spec runs. The frontend types what it derives from the vocabulary by the same union (`ACTION_LABELS: Record<CurationLogAction, …>`), so a label missing or invented is a type error there.

**In Docker** the package arrives as a named build context (`additional_contexts` in `docker-compose.yml`) copied to `/packages/shared`, where the `file:../packages/shared` link resolves from `/app` exactly as on a checkout; the dev stack mounts the checked-out package over that copy, read-only, on both containers. The whole directory is mounted, not only `src/`: a new module adds a subpath to `exports`, and an image's stale map stopped the backend at `ERR_PACKAGE_PATH_NOT_EXPORTED` and left the web blank (#1706). The backend reads the map anew whenever `tsx watch` restarts. The dev server reads it once, at start, so a change of the package's `package.json` restarts it (`sharedExportsRestart` in `frontend/vite.config.ts`). A new module needs no image rebuild. `packages/shared/README.md` has the same rules from the package's side.

### Tests that read a repository file

Some guards hold a claim in code against the file that actually states it: the schema in `db/init/01-schema.sql`, a numbered migration, Martin's `config.yaml`, a frontend module whose *shape* is the claim (that every `src=` goes through `toThumbnailUrl`, that no surface but `mapUtils.ts` calls `fitBounds`). They live in the backend suite because the things they compare have no test runner of their own, and the frontend's cannot read outside its root. What such a guard must **not** be any more is a pin between two copies of one rule: a rule both sides apply is imported from `packages/shared` (§ A rule both sides apply), and where the schema is a third statement of it the pin is a type, not a text read.

Such a spec locates the file through `backend/src/testSupport/repoFile.ts` — `repoFile(...segments)`, `repoRelative(path)` and `backendSrc` — never by counting `..` from its own module. That helper belongs to the backend package; the repository's own tooling specs — the `*.test.mjs` files under `scripts/`, which run in the same `test:backend` lane — use `scripts/repo-root.mjs` instead, whose `repoFile(...segments)` and `backendSrc` answer the same question by the same root walk. The split is the package boundary and nothing else: a `.mjs` sitting beside the scripts it tests cannot import from `backend/src`. `npm test` has two shapes: with `TEST_REPORT_LOCAL=1` it runs vitest on the host against the working tree, and without it inside the test stack's containers, where the backend mounts `backend/src` at `/app/src` and the repository directories it reads at the container root. A fixed walk up lands outside the checkout there, which is how 18 test files failed in the container lane while the host lane and CI stayed green (#948). The helper finds the root instead — the nearest ancestor holding `db/init/01-schema.sql` — and `scripts/test-stack.sh` refuses the run outright, naming the mounts, when a stale container does not have them. The frontend's container shape is the same case from the web side: its include list reaches `perf/` and `tests/`, whose report-parser specs import their parsers from `../../scripts/`, so the frontend service mounts the repository's `scripts/` at `/scripts` and its own `perf/` and `tests/` over the image's copy, and the script refuses a frontend container without the `/scripts` mount (#743). A spec that reads a build-time variable, such as `VITE_API_URL`, pins it with `vi.stubEnv` rather than assume the host's default, since the container sets its own.

A spec must also own any environment variable it asserts on. The container lane sets some of its own (`docker-compose.test.yml` raises the read ceilings for the smoke suite), so "the environment says nothing" has to be arranged by the spec, not assumed.

### Tests that need a database

The backend suite mocks the `pg` pool, so a test asserts the **text** of the SQL a function sends. That is the right tool for most of this codebase: it pins predicates, guard clauses and parameter binding cheaply, and its assertions catch real defects when each one is anchored to the clause it is about (a regex slice of the CTE) rather than to the whole statement. It cannot see *which row a statement selects*. A statement needs the database lane when **the assertion is about which rows the statement selects, not about what it says** — a CTE over a table holding rows the reader cannot see, a `row_number()` join, a partial unique index, a lock, a transaction boundary — or when **the assertion is about what the live server or driver hands back**, which the mocked pool is precisely what bypasses: `backend/src/db/schemaTypes.db.test.ts` selects one value of every Postgres type the generated row types map and compares what `pg` delivers with the claim (ADR-0064). Everything else stays in the mocked suite; the lane is for the row set and the driver's contract, not for coverage (ADR-0063).

The case that made the lane: the World Heritage run's deferred-withdrawal pairing had twelve text-level tests, all fifteen mutations of it were killed, and it still picked the wrong old row whenever two moves landed without a curator publishing in between — a one-point site showing the same place with two pins. Four statements on a real database saw it; no amount of text assertion could have (#522). The pairing that replaced it, `pairLines` in `componentLineWriter.ts`, is held by `componentParts.db.test.ts` and `componentRenumbering.db.test.ts` on the same lane.

**Writing one.** The file is `*.db.test.ts`, beside the code it asks about; `backend/vitest.db.config.ts` runs those files and the unit config excludes them. It imports the real `pool` from `db/index.ts` — nothing is mocked — and ends it in `afterAll(() => pool.end())`. The fixture is the spec's own and destructive to its own rows only: ids pinned above the e2e fixture's 9001–9005 range and below the lane's sequence floor of 100,000,000, deleted before and after the run (the cascades take the dependants), seeded sources looked up by name rather than id, and never a `TRUNCATE` — the smoke fixture shares the database and has to be standing when the specs are done. Nothing the code under test creates can take one: the lane's global setup (`dbLane.globalSetup.ts`) lifts every sequence of the schema to 100,000,000 before a spec loads, so a place, region or record a writer numbers lands far above every pinned id, whichever order the files run in and however many places the earlier ones made (#2602). A case that needs a row numbered below one it pins builds that order itself, sets the sequence into a range no spec pins and puts it back after (`componentParts.db.test.ts`'s part of a lower id than its site). A source record's id is of its source's scheme, which the schema holds every record to (`source_record_fits_scheme()`, ADR-0198): a World Heritage site's number (`9850`), a Wikidata item (`Q9470001`), a component's reference (`9850-001`) or a curator's key (`curator-1-2`), never a name of the fixture's making (`9850-fixture`, `Q-tree-9470`). A spec derives them from its own place ids, so an id is the fixture's own wherever its place id is: the place's id for a site's number, and `Q` with the place's id and three digits for an item (`Q9470001` for the place 9470); a helper that writes places of several sources keys each by its source's scheme (`mergeProposalAnswers.db.test.ts`). Spec files of one family share a place range (the merge-proposal specs share 9740–9757), and so their ids: the lane runs one file at a time, and each deletes its places, with their records, before and after. Assertions are counts and ids read back from the table, and each step of a scenario carries one intermediate assertion, so a regression names the step that broke rather than the count at the end. One set of tables is replaced whole instead: `coverage_kinds`, `coverage_regions`, `coverage_expectations` and `coverage_expectation_kinds` have one writer, the load, and no row the smoke fixture owns, so `load.db.test.ts` and `report.db.test.ts` empty them before and after (`docs/tech/catalogue-coverage.md` § The tables); the other specs that need a register row write theirs under a slug of their own and delete it before and after — `kindSuggestions.db.test.ts` a planned kind, `kindRecordReaders.db.test.ts` a surveyed region and its expectations — which the specs' running one file at a time keeps apart from those emptyings. The OpenStreetMap layer's tables, `osm_layer_builds` and `osm_objects`, are emptied the same way with the planet's `dump_builds` rows: their one writer is the layer build's swap, no row of the smoke fixture is among them, and a reader of the layer reads the newest build whole (`layerState`), so a spec that asks what it reads with no layer in place, or with one of its own, starts from none (`layerBuild.db.test.ts`, `layerBuild.cut.db.test.ts`, `layerBuild.named.db.test.ts`, `localOsm.db.test.ts`, `placesOutlines.db.test.ts`, `componentItemOutlines.db.test.ts`, `surroundingsPool.db.test.ts`).

**Running it.** `npm run test:db` runs the lane inside the isolated test stack, against `track_regions_test` by default — `TEST_DB_NAME` names another database in that stack, and `scripts/test-stack.sh` refuses the golden one while the guard below refuses any name that does not say `test` — and only there: `TEST_REPORT_LOCAL=1` is refused for it, because on the host `db/index.ts` defaults to the dev catalogue. `TEST_REPORT_KEEP_ENV=1` keeps the stack up between runs while a spec is being written. The stack's backend, where the lane runs, is built on the dump worker's base (`BASE=node-osm` in `docker-compose.test.yml`), so a spec can run the real `osmium` and `osm2pgsql`, as the OpenStreetMap layer's spec on a cut of the planet does (`docs/tech/dumps.md` § A builder read on a cut of its real dump). The lane **fails rather than skips** without a database: `backend/src/testSupport/dbLane.globalSetup.ts` asks the server `SELECT current_database()` and throws unless the answer matches `TEST_DB_NAME_PATTERN` (`backend/src/db/testDbName.ts`, the same guard the e2e seed applies), and `dbLane.db.test.ts` is one permanent spec, so a green run always executed something. The unit lane never selects these files, which is how `npm test` stays a command a laptop without Docker can run. The stack's backend runs beside the specs on the same database, so it writes only as it boots and starts no timers (`BOOT_TIMERS=off`, `backend/src/bootWriters.ts`), and the global setup waits for its pairing drain to end: a spec that wants its places paired calls `drainPairing()` itself (#2780). In CI the lane is the `db-specs` job, on a stack of its own (`docs/tech/gates.md`).

### Questions to an outside service

A spec of a source's transport replaces `fetch`, and its mock says what its author believed the service does. It holds the retry and refusal rules, which no live service shows on demand: a 429 with `Retry-After`, a redirect, an answer with no `query`, a timeout. It cannot say that the request lacks a parameter, that a host now redirects, or that the answer changed shape. On 2026-10-01 Archaeology run 145 failed because the site matrix was asked without `format=json`, while its spec, whose mock answered JSON to any question, was green (#1199).

So a new question a source run asks an outside service arrives with its **live case**, in `backend/src/services/sync/sourceQuestions.live.test.ts`, and a question whose parameters change keeps its case asking what the run asks. A live case:
- asks the question once, through the run's own sender, with the smallest input that answers (one item, one title, one category);
- reads the answer with the run's own reader, never a parser of the spec's;
- asserts on a real place, such as Cologne Cathedral, World Heritage site 292;
- goes through `askLive` (`backend/src/testSupport/liveQuestion.ts`), which tells *could not ask* from *not what the reader expects*.

The lane runs by hand and weekly and is never a gate (`docs/tech/gates.md` § The live questions). The unit config excludes the `*.live.test.ts` files.

### How NOT to split

- Don't create a file for a single 10-line function.
- Don't split just to hit a line count — split along responsibility boundaries.
- Don't create deep directory nesting. Two levels max (`components/feature/file.ts`).
- Don't scatter extracted files across unrelated directories.

## Linter Suppressions

Suppressions hide real issues over time. Treat each one as a deliberate exception that needs a written justification — like a `// HACK` in a code review.

### The rules

1. **No file-level or block-level disables.** Never write `/* eslint-disable rule */` at the top of a file or `/* eslint-disable rule */` … `/* eslint-enable rule */` around a block. They suppress the rule for everything that follows, including new code added later that the original author never reviewed.
2. **Always inline (one line, one suppression).** Use `// eslint-disable-next-line <rule>` or trailing `// eslint-disable-line <rule>`. Each disabled site is reviewed on its own.
3. **Always include a `-- reason`.** Every suppression must end with `-- <why>` explaining *what* makes the flagged code safe in this specific spot. The reason is what makes the suppression auditable.
4. **Name every rule explicitly.** Never use a bare `// eslint-disable-next-line` — that disables every rule on the next line and is far too broad. Always name each rule you intend to suppress. A single comment may list multiple rules (e.g. `// eslint-disable-next-line rule-a, rule-b -- reason`), but each rule must be named, and the `-- reason` must justify *all* of them.
5. **Same policy for every linter.** Every suppression syntax we use follows the same inline-with-reason rule:
   - **TypeScript** — `@ts-expect-error`, `@ts-ignore` (prefer `@ts-expect-error` — it errors when no longer needed)
   - **ESLint** — `// eslint-disable-next-line <rule>` / `// eslint-disable-line <rule>`
   - **Semgrep** — `// nosemgrep: <rule>` / `# nosemgrep: <rule>`
   - **Ruff** — `# noqa: <CODE>`
   - **mypy** — `# type: ignore[<CODE>]`
   - **Bandit** — `# nosec <CODE>`
   - **CodeQL** — `// lgtm[<rule>]` / `# lgtm[<rule>]`
   - **shellcheck** — `# shellcheck disable=<SCnnnn>` / `# shellcheck source=<path>`

   **shellcheck is the one exception to rules 3 and 4, and only to their
   syntax.** Its directives take no trailing `-- reason`; appending one is a
   parse error (SC1072), which fails the lint rather than documenting it. Put
   the reason on its own comment line immediately above instead — and make sure
   that line does not begin with the word `shellcheck`, because any comment
   starting that way is itself parsed as a directive (SC1073).

   Rule 4 also lands differently across its two forms. `disable=<SCnnnn>` names
   a code and is held to rule 4 as written. `source=<path>` names none — it
   tells the tool where a sourced file lives rather than switching a check off,
   and `source=/dev/null` is the accepted way to say "there is no fixed file to
   follow". So for that form the requirement is the stated reason, not a code:
   see `load_env` in `martin/run-martin.sh`, which uses exactly that shape —
   the reason from its opening word through to the sourced line. What never changes is one
   site at a time and a reason that says why.
6. **Config-level rule disables need a comment.** If you turn a rule `'off'` in `eslint.config.mjs` (or equivalent), add an inline comment naming why (see `security/detect-object-injection` in `backend/eslint.config.mjs` for the pattern). A rule relaxed for named files is the same pattern with a list, each entry carrying its reason — the way the `max-lines` block for `src/db/schema.generated.ts` in `backend/eslint.config.mjs` says why a generated file's length is not a file to split (§ Keep Files Small).

### Examples

```typescript
// ✅ GOOD — inline, single rule, with reason
// eslint-disable-next-line security/detect-non-literal-fs-filename -- directory comes from an operator-set env var that is refused in production, and fileName is validated above as a bare name
const contents = await readFile(`${directory}/${fileName}`, 'utf8');

// ✅ GOOD — TypeScript suppression with reason, prefer @ts-expect-error
// @ts-expect-error -- passport-apple types are incomplete; module ships without callback typings
import AppleStrategy from 'passport-apple';

// ❌ BAD — file-level, hides everything that follows
/* eslint-disable security/detect-non-literal-fs-filename */

// ❌ BAD — no rule named, suppresses every rule on the next line
// eslint-disable-next-line
const x: any = doSomething();

// ❌ BAD — no reason, future readers can't tell if the suppression is still valid
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const cv: any = loadOpenCV();
```

```python
# ✅ GOOD — Ruff inline with reason
result = run_solver(  # noqa: E501 -- inline ASCII-art table is unreadable when reflowed
    matrix, tol=1e-9,
)

# ✅ GOOD — mypy inline with reason
warped = cv2.warpAffine(src, M, dsize)  # type: ignore[arg-type] -- cv2 stubs miss the (int,int) tuple overload; verified at runtime via tests/test_match.py

# ✅ GOOD — Bandit inline with reason
column = ALLOWED_COLUMNS[idx]
query = f"SELECT {column} FROM regions WHERE id = %s"  # nosec B608 -- column is from an allowlist; the value is parameterized below
cur.execute(query, (region_id,))

# ❌ BAD — file-level Ruff disable, hides everything that follows
# ruff: noqa

# ❌ BAD — bare suppression, no code or reason
result = some_call()  # noqa
```

### Writing a good reason

The reason should answer "why is this safe right now?" Not just restate the rule.

| Reason | Verdict |
|---|---|
| `-- false positive` | ❌ Useless — every suppression's author thinks it's a false positive |
| `-- ignore` | ❌ Useless |
| `-- needed for OpenCV.js` | ⚠️ Vague — *why* is OpenCV.js different? |
| `-- OpenCV.js (cv / cv.Mat) has no TypeScript types` | ✅ Specific and actionable |
| `-- fileName is validated above as a bare name` | ✅ Names the upstream guard that makes the call safe |
| `-- bounded character classes between literal anchors; no nested quantifiers, so no catastrophic backtracking` | ✅ Explains the regex-safety reasoning the rule missed |
| `# nosec B603 -- subprocess input is hard-coded path, not user input` | ✅ Names the upstream guarantee that defuses the rule |
| `# type: ignore[no-untyped-call] -- pyproj.Transformer.from_crs has no stubs in pyproj 3.7` | ✅ Specific lib + version, points to a fixable future state |

### When the rule is wrong everywhere

If a rule produces enough false positives that you'd suppress it in dozens of places, disable it in the config (`eslint.config.mjs`) with an inline comment naming why — don't sprinkle disables. The current `security/detect-object-injection: 'off'` is an example: it's globally noisy with TypeScript, so it's off at config level rather than suppressed inline 100+ times.

But: don't reach for config-level disable just because a rule is *occasionally* annoying. Inline-with-reason is the default; config-level is the escape hatch when a rule has no signal at all in this codebase.

## Refactoring Hygiene

When modifying existing code, always clean up leftovers from the change. These are the most common sources of CodeQL quality findings:

| Leftover | How it happens | Fix |
|----------|---------------|-----|
| **Unused imports** | You delete or move code that used a module | Remove the import |
| **Unused variables** | You replace logic with a new approach but leave the old variable | Delete both the declaration and all assignments |
| **Redundant null checks** | You add an early-return guard (`if (!x) return`) but leave `x !== null` checks below it | Remove the now-always-true checks |
| **Redundant JSX conditionals** | You add an early return that guarantees a value is truthy, but leave `{value && ...}` in JSX | Simplify to just the inner expression |
| **Always-true/false conditions** | You narrow a type upstream but a downstream comparison still tests the old broader type | Remove or simplify the condition |

**Rule of thumb:** after every edit, scan the surrounding code for anything that's now dead or redundant because of your change.

## Post-Refactoring Prevention Check

After completing any refactoring, verify that docs have rules **preventing the same duplication from recurring**. The goal: new code should use the shared abstraction from the start, not rediscover it years later.

Ask yourself: "If someone writes new code tomorrow that needs this pattern, will the docs guide them to the shared solution?" If not, update:
- **[shared-frontend-patterns.md](shared-frontend-patterns.md)** — add the new component/utility and a "use this, not that" row
- **CLAUDE.md** — if the extraction changes the architectural narrative

Use `/refactor-check` to automate this verification.

## A migration deletes what its owner replaced

A change that gives a rule a new authoritative owner — a shared package, a route declaration, one writer module, a generated type, a trigger — is complete only when it names what that owner made unnecessary and removes it. Before the owner existed, the repository kept the rule's copies aligned by other means, and those means do not retire themselves: a migration that leaves them in place hands the repository both the new abstraction and the machinery built for the old duplication, which is more moving parts than it started with (#788, #926).

What such a change supersedes is one of five kinds:

| Kind | What it looked like | Retired by |
|------|---------------------|------------|
| **Parity test that reads source** | `backend/src/types/urlSafety.test.ts` read the frontend's `imageUrl.ts` as text to hold the picture hosts equal | the shared package (#789) — six such pins deleted in the same pull request |
| **Duplicated constant or type** | `frontend/src/utils/labelFold.ts`, the frontend's copy of the label fold | the shared package (#789) — file deleted |
| **Handwritten adapter or type** | `backend/src/db/schema.ts` (Drizzle's hand-kept table types) and `columnBounds.test.ts`, which held Zod bounds to the column widths | generated row types (#792) — both deleted |
| **Lint rule** | the two Cache-Control `no-restricted-syntax` rules in `backend/eslint.config.mjs` | the route declaration (#793), once no route bypasses it |
| **Reviewer cross-check** | a pair in the review bot's "places this repo states the same thing twice" list (`REVIEW.md`, Phase 4) | the slice that gives the pair a home, which deletes the line when it lands, as #993 deleted the backend-response ⇄ frontend-consumer pair; a `[retired by #N]` mark names the owning slice while it is open, and the mark is not the retirement, the deletion is |

**The rule.** What the new owner makes deletable is deleted **in the same slice**, and the pull request's description lists the deletion as part of the result, beside what was added. A plan for such a change names the guard it deletes before any code is written; `/refactor-check` walks the five kinds on the branch and drafts that paragraph.

**Coexistence is a dated exception, not a state.** When a guard cannot go yet — a consumer still reads the old copy, a route still bypasses the registry — the pull request links the follow-up issue that owns the removal and names the dependency that blocks it now. "Remove later" with no issue, or an issue with no stated dependency, does not qualify.

**A retired name is held by a ledger.** When a change retires a table, a column, a function or a term of the catalogue that must not come back, it adds an entry to `scripts/retired-model.json` in the pull request that deletes it, with the issue that retired it, and `lint:retired` refuses the name wherever living text holds it (`docs/tech/gates.md` § The retired model).

**What is rejected.** An abstraction added beside independent representations that stay authoritative indefinitely is a new layer, not a home, and is not accepted as a migration: a shared module both sides *may* import while each keeps its own copy, a registry some routes join while the rest keep their hand-written middleware and the lint rule that polices them. A slice that deletes nothing has not moved the rule; it has added one more place that states it.

## A field a reader is shown is a field a curator corrects

A curator's job is to make each place's card right, so everything the card tells a reader can be corrected by hand. Being able to accept or refuse a run's proposal is not enough. A refusal holds for one value only, and the source may send another tomorrow.

**The rule.** A slice that shows a reader a new field of a place, whether a line, a chip, a link or a list, ships the curator's way to correct it. That means a field in the place's curation dialog (`CurationDialog`), or an editor the dialog or the card opens to a curator. The curator's value is stored as theirs and kept from the next run: a claim in `curated_fields`, or a pin on the membership. *Commemorates* arrived this way (#2144): `CommemoratesField`, stored as the curator's, with an empty list kept as "nobody".

**What a correction is.** Each of these counts:
- a field in the dialog;
- an editor the dialog or the card opens to a curator (`PointCorrection` for a point, from the dialog's places; `WorkCorrection` for a work, from the card's work list through `WorkPreviewDialog`);
- for a field worked out from others, the correction of what it is worked out from. A region chip changes by moving the point it is placed by; a picture's credit changes with its picture; a serial part's article follows the part's item, which the point correction sets.

**What needs none.** A fact the World Heritage List states about a site (the year inscribed, its page) is shown as the list states it: the list is the authority on it, and a curator does not overrule it. Its criteria, area and Danger List stays are the exception: UNESCO's dataset gets them wrong where the List's own page does not (Seville's (vi)), so the curate dialog corrects them, claimed against the next run (`docs/tech/experiences.md` § A site's history on the lists).

A review answer alone does not count.

**When a slice cannot build it.** Its pull request says so and names the issue that will build it. *Depicts* arrived with review answers only (#2404), and its correction followed as #2421.

`/pr-create` asks for this before it opens a pull request, and the review bot checks it on every branch that shows a reader something new.

## An ADR and the issues built to it agree

An issue's body is what a session builds from, and an ADR is what was decided. When the two say different things and nobody has noticed, a session builds whichever it happened to read. ADR-0217 (time), ADR-0218 (shape) and ADR-0219 (visits) are the measured case: on the day they merged no issue built to them named one, #2009's body asked for a virtual kind of gone places where ADR-0217 decision 7 makes them a section of each list, and #2128's asked for a closures table of its own where ADR-0217 holds a closure as a period.

**Neither side wins by default.** An ADR carries a decision and its reason. An issue may carry an argument, a measurement or a named case the ADR's author did not have, and either may have forgotten something. So the rule has two parts: an issue names the ADRs it is built to, and a disagreement is decided aloud.

- **The link.** Each issue built to an ADR carries the line `**Built to:** ADR-NNNN decisions …` (`docs/decisions/README.md` § An ADR names the issues built to it). The ADR keeps no list: `scripts/adr-issues.sh show ADR-NNNN` reads its issues from those lines, so no pull request edits an ADR to add an issue. Adding a line where the two already agree needs no discussion.
- **A disagreement.** Whoever finds one stops and puts it to the maintainer at once, in the chat and in a comment on the issue. Two quotes are not enough: the finder analyses the mismatch first and brings a judgement. The same holds for any mismatch between two records of intent (two issues, an ADR and the vision, an audit's finding):
  1. walk it on a real named case, and say what each side would show the person;
  2. look for what decides it: the code, the linked issues, the ADR's alternatives, the vision, a read-only measurement where a number settles it;
  3. judge it from each role that bears on it: at least the seasoned traveller, the product manager and the engineer (`CLAUDE.md` § Three Chairs), and the curator or privacy where they matter;
  4. give one verdict, with its confidence and the strongest argument against it.

  The maintainer decides, and only then one side changes: the issue's body, or the ADR (a Draft in place, an Accepted one through an ADR that narrows or supersedes it). The decision and its reason go on the issue and, where the ADR changed, into the ADR.
- **What nobody does.** Rewrite an issue's requirements to match an ADR, or an ADR to match an issue, without that decision.
- **An ADR's pull request** reads every issue built to it against the ADR before it merges, and its description lists the issues found in disagreement and how each was settled. "None" is an answer only after the bodies were read. That pull request is where the two come apart, so that is where the reading is owed.

**The check.** `scripts/adr-issues.sh check` (`npm run adr:issues`) reads every open issue's line and fails on one that names an ADR `docs/decisions/` does not hold, and on an ADR that keeps a `**Built by:**` list. It reads GitHub, so it is not in the gate map; `/pr-create` runs it on a branch that touches `docs/decisions/`, `/queue check` over a queue's items and `/docs-sweep` over everything. `scripts/adr-issues.sh for <issue>` prints the ADRs an issue's line names, each with its Status, apart from the ADRs that only mention it. `/feature` and `/fix` start from it.

**What the check does not read.** It checks links. A missing line says that nobody has compared the issue with the ADR yet, and the answer is to compare them, never to paste the line. Whether a body's sentences agree with the decisions is read by a person or an agent each time.

## Commits and Branches

### Commit Messages

Every commit must have a **title and body**:

```
back: Add batch location fetching for experience markers.

Replace N+1 individual location fetches with a single batch
endpoint that returns all locations for a region's experiences.
Reduces network requests from ~50 to 1 when opening a region
with many experiences.

Part of #234

Signed-off-by: ...
```

**Title rules:**
- Format `<Type>: <Topic>.` — `<Type>` is `front` (frontend), `back` (backend), `deploy` (deployment), or left blank if not specific to one. Do NOT use Conventional-Commit prefixes (`feat(scope):`, `fix(scope):`, …)
- Imperative mood: "Add X", "Fix Y", "Update Z" (not "Added" or "Fixes")
- Max 72 characters (including the type)
- Specific: "Fix hover state not clearing on region change" not "Fix bug"

**Body rules:**
- Explain **what** changed and **why** — not just how
- Wrap at 72 characters
- Reference related issues: `Closes #N` / `Fixes #N` (the change closes the issue), `Part of #N` (partial progress), or `Relates to #N` (loose association)
- Always sign off (`-s`). Add a `Co-Authored-By:` trailer **only** for AI-assisted commits, never by default
- Never link a Claude session: no `Claude-Session:` trailer and no `claude.ai/code/session_…` URL, in a commit or anywhere the branch publishes (PR body, issue, comment, doc), whatever an agent harness's attribution reminder asks for. In a commit message the `commit-msg` hook refuses one (`scripts/git-hooks/commit-msg`, which runs `scripts/check-commit-message.mjs`); the root `npm install` points git at that directory, unless the clone already runs hooks of its own (`scripts/install-git-hooks.sh` says so and leaves them be)
- A commit that leaves a tracked file empty, or cuts a file of 1 000 bytes or more to under a quarter of its size, names it on a line of its body with the reason: `Shrinks: backend/src/routes/adminRoutes.ts -- the routes are declarations now`. The `lint:shrunk` gate (`scripts/check-shrunk-files.mjs`, #537) stops such a change otherwise. No other gate reads what a file holds, so a write that truncated a document passes all of them. Deleting a file with `git rm` is a different diff and needs no line. A file that was empty at the base, such as a package's `__init__.py`, is never stopped

### Granular Commits

**Split large changes into multiple well-scoped commits.** Each commit should be independently reviewable and tell a coherent story.

Good commit sequence for a feature:
```
1. back: Add batch locations API endpoint     ← backend: schema + controller
2. front: Add useRegionLocations hook         ← frontend: data layer
3. front: Replace N+1 fetches with batch hook ← frontend: wire it up
4. Document batch location fetching           ← docs (blank type)
```

Bad: one giant commit "Add batch location fetching" with all of the above mixed together.

**Guidelines:**
- Each commit is one logical unit. An intermediate commit need **not** compile or pass lint on its own — introducing a schema before its consumer, or a test before its implementation, is often clearer than hiding both in one blob. What must pass every gate is the branch as a whole
- Backend and frontend changes can be separate commits when the feature has distinct layers
- Documentation updates get their own dedicated commit
- Refactoring and feature work never share a commit
- If a commit diff is hard to review in one sitting, it's too big — split it

### Branch Discipline

- **One purpose per branch/PR.** A branch delivers ONE feature, fix, or improvement.
- Don't sneak in unrelated changes — no "while I'm here" fixes, no inbox notes, no drive-by refactors.
- **Never commit `docs/local/`** — plans, drafts, session state and the inbox are local (`docs/README.md` § Where things live); `git add -f` past the ignore is the one way to break it.
- Branch naming: `feature/NNN-short-slug`, `fix/NNN-short-slug`, or descriptive kebab-case (`add-development-guide`).

### Review Surface

One purpose per branch is not the same as one sitting's worth of review. A branch
can be a single honest change and still be five times the work to review as the
median one — and the current workflow discovers that only after the review has
started, when the whole surface has been read and the threads are already open.
**A branch is split before its first review round, not after**, whenever the
split keeps each part to one purpose.

`npm run review:surface` measures how much review the branch asks for, in counted
lines, discounting what reviewers pass over: generated output, lines that only
moved between files, a single token swept across many files, and — at a
fraction — migrations and prose. The budget it reports against is the one in
`docs/tech/review-surface.md`, read off the recent history: the fifteen branches
over it drew a median of 28 review threads against five for the forty under. It
is a signal and not a gate — no CI job and no branch protection consults it.

```bash
npm run review:surface          # main...HEAD, with the seams a split could follow
```

Over budget, split along a seam the scorecard reports — an area, or a run of
commits — or record why the surface is inherently one change. `/pr-create` runs
this before it opens the pull request and writes a recorded reason into the body.
`docs/tech/review-surface.md` holds the baseline, the evidence for the budget and
the rule for moving it.

### Review Rounds

The review bot (`.github/workflows/claude-review.yml`) reads a pull request at
four moments, and a push is not one of them: when the PR is opened as a
non-draft; when a draft is marked ready; when someone with write access comments
`/review` — one round, drafts included, since an explicit ask is an ask; and on
every push, only while the PR carries the `review-on-push` label, which a
`/review always` comment applies and removing the label ends. A push by itself
brings no review, so the commands that push ask for the next round themselves:
`/pr-create` § 8 after every wave it pushes, `/commit` § 8 after a push to a
branch with an open PR. Those are the three modes Anthropic's managed Code
Review, Copilot and CodeRabbit ship between them; the measurement that set this
cadence is on #796. One pull request is the exception: a PR that changes
`claude-review.yml` itself. The action refuses to run while the workflow file
differs from `main`'s copy and exits success anyway, so the workflow's last step
fails that run, and the PR's own `review` check is red because nothing was
reviewed, not because something was found (#483). `/review` does review such a
PR — an `issue_comment` run reads `main`'s copy of the workflow — and its
summary, not that red check, is the round's answer; what the change itself does
is seen on the first PR after it merges.

What the bot looks for and how it weighs a finding is `REVIEW.md`, which the
workflow reads from `main` and hands the model as part of its system prompt, so
a branch never sets its own reviewer's rules; Claude Code's local `/code-review`
reads the same file. The workflow's prompt keeps the mechanics. At most five
Minor or Note findings reach one summary, the largest first (`REVIEW.md` §
VOLUME), since each is a disposition the next round owes.

What the bot posts arrives through two channels, and severity with provenance
decides which. An inline thread is opened only for a Critical or Major finding
that is the branch's own — introduced by it, or pre-existing and depended on by
the change — on a line the diff changed. A thread is a blocking ask:
`main` requires every conversation resolved, so each one costs the author a
round, and the bot opens one only for what must change before the merge.
Everything else — Minor, Note, and a `[pre-existing]` finding of any severity —
is a line in the bot's summary comment: information for the author, not an ask.

What an author owes any finding, thread or line, is a **disposition** (#924). A
verified finding — one the round checked against the code, not the reviewer's
claim as posted — ends in exactly one of three places. It is **fixed on the
branch** when the branch introduced it, or when it is pre-existing but the
changed path depends on it so the change is unsafe or incorrect while it stands;
the test is two questions, *would this problem exist if this branch were not
merged?* and, if it would, *is the changed path correct while it stands?*, and
a no to either makes it the branch's, folded into the owning commit in the same
wave. It is **filed** when it is a verified pre-existing defect the branch
neither introduced nor depends on and is worth durable backlog work: linked to
the open issue that already covers it, else created as a Bug through
`/issue-create`, and never a blocking thread or a fix wave on this branch. It is
**dropped** when verification found no defect — a false positive, a defensive
wish where a guarantee exists, a style preference — or a cleanup too small or
too speculative for the backlog, with its reason said once. Severity is the
reviewer's triage of urgency; the disposition is ownership: a Critical in a path
the branch never touched is urgent follow-up work, and a small defect the branch
introduced is the branch's. A branch never files a ticket for its own defect —
#753, #581 and #783 each ended with the branch's leftovers filed as tickets and
folded back in — and the record of a round is the `Review round <n> —
dispositions` comment the loop posts before `/review`, listing what was fixed,
filed with its number, and dropped; the bot's re-review summary verifies it in a
`Dispositions since <sha>` tally, so the maintainer sees where review scope ended
without reading every round. `/pr-create` § 8 states the rule for the loop and
`/pr-comments-analyze` sorts each item by it.

A re-review converges rather than restarts. Its notes cover only the lines
changed since the head SHA the previous summary names, an earlier note that
still stands is not repeated (the earlier summary holds it), and the bot
resolves its own threads it finds addressed at the new head, and opens no second
thread on a finding that already has one. The round on the author's side runs
in the order `/pr-create` § 8 "The next round" states — the one place it is
written, for a PR with the `review-on-push` label and for one without, so it is
not repeated here — and the re-review then reads the replies and the
dispositions, and a reasoned decline closes a thread the same way a fix does; a
wave with no push — every finding declined with a reason — is a round too. The
same section says when a round is asked for and what to wait on, and how:
`node scripts/pr-watch.mjs <number>`, run in the background, waits on the
round, the checks, the threads and the merge queue at once and exits on the
first thing that asks for action. A comment-triggered review run's check
attaches to `main`'s head and never shows under the PR's checks, so the round
is read off the bot's summary, never off a check.

A round ends on both bots, not on CI (#920). Claude's half is its summary
(`Reviewed <sha>`) after the ask; CodeRabbit's is the commit status it sets on the head — context
`CodeRabbit`, `pending` while it reads, then `success` with "Review completed"
or, on about every other push under its hourly allowance, "Review rate
limited", which is as finished as a review for the round's purpose (a final
pass is asked for with `@coderabbitai review` once the window reopens, and the
loop never waits on it). The next wave starts once both have finished and
covers everything gathered by then, never on the first comment from either.
CI binds the branch rather than the round: a job already red when the round
ends joins the wave, one that fails later opens a wave of its own, and a
wave's push owes the per-commit tier locally, measured against the pushed head,
while CI answers for the slow lanes on every pushed head (`/commit` § 8). What a
wave owes by hand is what `npm run gates -- run stack --base <pushed head>`
marks `run here` for its own edits (`perf:local`, `perf:api`), which each round
comment records on a `Touched:` line and `/pr-create` § 8 *Done* runs on the
head to be merged. `/pr-create` § 8 "The next round" is the one statement of the signal, the command that reads it off the pull
request's head, and the two clocks that bound the wait — a head CodeRabbit
never picks up, and a status that never leaves `pending`.

The "same thing twice" list in the bot's Ripple phase is a guard for rules
without a single home; each pair is deleted by the #788 slice that gives its
rule one, in the same pull request, so the list only shrinks. A text finding is
fixed by its shape: a stale count, tally or line pointer the way § What a
living document may not say asks — drop the volatile claim and name the class
or the symbols, rather than refresh a number the next change will falsify
again — and a sentence of history in a comment the way § What a source comment
says asks — state the invariant it was leading to and point at the record,
never keep the superseded behaviour in the comment because it is informative.

## Security

This project follows **OWASP ASVS 5.0 Level 2**. Key rules:

- **Never** concatenate user input into SQL — use parameterized queries
- **Always** validate inputs with Zod schemas: a route declaration's `params`, `query` and `body`
- **Always** read an outside service's answer through `services/outsideAnswer.ts`, with a size and a schema of the fields the client reads (`external-services.md` § How an answer is read). `OUTSIDE_ANSWER_RULES` in `backend/eslint.config.mjs` fails `lint` on a body read elsewhere
- **Always** verify resource ownership (IDOR prevention)
- **Always** apply auth middleware to new endpoints
- **Never** expose secrets in code, configs, logs, or error messages
- **Never** log sensitive data (passwords, tokens, coordinates)

See `docs/security/SECURITY.md` for the full security profile and `CLAUDE.md` for the complete rules.

## Verification Workflow

**A gate runs when, and only when, the inputs it checks have changed.**
`scripts/gates.mjs` is the map from each gate to its inputs; `npm run gates`
prints which gates the current change asks for and why the rest are skipped;
`docs/tech/gates.md` has the map and the reasoning. Before every commit: `npm
run check` (the fast gates the change asks for; `npm run check:all` forces every
one), `TEST_REPORT_LOCAL=1 npm run gates -- run test --affected` (the unit lanes
it asks for, narrowed to the specs the change reaches; without `--affected` they
run whole), and `/security-check`. A review wave runs the same two against the
pull request's pushed head (`--base <head>`), which CI has already answered for.
The slow lanes — the Semgrep and Trivy scans, the smoke, database and API lanes,
Lighthouse — are CI's: it runs every one the change asks for on every pushed
head, and a pull request is merged only when every check that ran on its head is
green, not only the required ones (one exemption, the `review` check on a PR that
changes `claude-review.yml`: `docs/tech/gates.md` § Before merging). `npm run gates -- run stack` marks what is
still owed by hand, the measurements CI cannot hold — `perf:local` (Lighthouse
on the real catalogue) on a change to what the browser loads, `perf:api` (the
latency probe) on a change to what answers the hot reads — run from the checkout
the dev stack serves; a lane CI reports red is reproduced locally on its own
(`/commit` § 8 holds the rule, #1379). A gate the map skips was not run and did
not need to be; a gate the host cannot run (the Python tooling guard) is a
failure to report, not a skip. CI reads the same map per job, so a skipped job
is a job whose inputs the pull request does not touch. A gate that already
passed on the same inputs — after a fold, a clean rebase or a Markdown-only wave
— is not run again and is printed as reused, never as a fresh pass; `--no-cache`
runs it anyway, and CI never reuses one (ADR-0091).

**Which trees the gates read.** Lint: `backend/src` (`lint:backend`),
`frontend/src` and `frontend/perf` (`lint:frontend`), `packages/shared`
(`lint:shared`), and `scripts/*.mjs` (`lint:scripts`, the backend's presets run
from the root, #655). Tests: the backend unit lane runs the specs of
`backend/src`, `scripts/` and `packages/shared/src` (`backend/vitest.config.ts`);
the frontend lane those of `frontend/src`, `frontend/perf` and `frontend/tests`
(`frontend/vite.config.ts`). A script under
`scripts/` is linted and its spec run by being there; a script whose logic needs
a spec keeps that logic in a module with no side effects on import, as
`test-report-summary.mjs`, `perf-api-report.mjs` and `playwright-summary.mjs`
do beside the scripts that run as soon as they are loaded.

```bash
npm run gates                       # every gate, run or skipped, with its reason
npm run check                       # the fast gates this change asks for
npm run gates -- run test --affected  # the unit lanes it asks for, narrowed to the specs it reaches
npm run gates -- run stack          # where each slow lane is owed: here, CI, or skipped
```

ADR-0062 is the rule and `scripts/gates.mjs` holds the only copy of the map, so
a gate whose point is not obvious is a gate whose `inputs` line says what it
reads (#783).

It expects dependencies installed in `backend/`, `frontend/`, `packages/shared/`
and the repository root, with npm rather than pnpm — the pins live in each
`package-lock.json`, which pnpm does not read. The root holds the repo-wide
lint tooling (`madge` for `lint:circular`, `markdownlint-cli2` for `lint:md`),
whose versions come from the tracked root `package-lock.json` rather than from
the registry at run time.
A missing root install stops those gates with the name of the gate that did not
run; a missing `cv-python/.venv` does the same for the `*:py` gates, which only
a change under `cv-python/` — or, for the test lane, the GADM loader's own
Python files — asks for.

For periodic cleanup (includes exports/types, ~30-40% false positive rate on exports):

```bash
npm run knip:full      # full knip scan including exports/types
```

The slow lanes assume Docker and minutes of runtime. CI runs every one a change
asks for on every pushed head, so locally they are run for one of two reasons:
`npm run gates -- run stack` marks a measurement `run here` (`perf:local` on a
change to what the browser loads, `perf:api` on a change to what answers the
hot reads), or CI reported a lane red and it is being reproduced on its own
(`/commit` § 8):

```bash
npm run security:all   # the fast gates, then the slow Semgrep and Trivy scans the change asks for
npm run test:e2e:smoke # isolated test stack, seeded fixture, Playwright smoke
npm run test:db        # the database-backed backend specs, inside the same stack (a real Postgres, not the mocked pool)
npm run test:api       # Schemathesis against the same stack's backend, as each fixture account, reads only (`-- curator-1-of-3`: one CI part)
npm run perf:local     # the production build on the dev stack's own data: size, Lighthouse, the probe
```

### Looking at a branch's screens

A change to what the web shows is looked at on the dev stack's data before it merges, since a spec does
not read a screen the way a curator does: the look at #1717's review card caught a row naming its kind
twice, which every spec passed (#1724). The stack's frontend serves the main checkout, so a branch is
served beside it, from a checkout or worktree of the branch on the stack's machine:

```bash
npm run dev:frontend:branch          # this checkout's frontend on 5181, its /api proxied to the stack's backend
ssh -N -L 5181:localhost:5181 <the stack's machine>   # from the machine with the browser, when they differ
```

Then open `http://localhost:5181/…` there. The page fetches everything from that server — the API,
hosted pictures and Martin's tiles — so the one tunnel is enough, and the server presents the origin
the backend allows (`FRONTEND_URL`) for the page's own requests, refusing another page's. The browser's
session for `localhost` carries over; where it has expired, sign in with email and password on the
branch's page itself, or on the stack's own frontend where the browser reaches it. An OAuth sign-in
returns through the backend to `FRONTEND_URL`, which a browser forwarding only 5181 cannot reach. The server listens on its own machine only, which
the tunnel reaches and the network does not. `BRANCH_PORT` moves it off 5181 — never onto 5173, the
stack's, or 5174, the isolated test stack's — and `BRANCH_API`, `BRANCH_MARTIN` and `BRANCH_WEB_ORIGIN`
name another backend, tile server and origin (`frontend/vite.branch.config.ts`).
It reads and writes the stack's database like the stack's own frontend: look, do not answer, on a
branch whose writes are not merged. Stop the server and the tunnel once the screenshots are taken.
`npm run dev:frontend:branch:built` serves the branch's production build at the same address, which is
what its speed is measured on (`docs/tech/performance.md` § A slow phone and a slow laptop, played).

A branch whose frontend reads a field or a shape that only its own backend sends cannot be looked at
against the stack's backend, which serves main: the screen fails or draws nothing. Such a branch is
served with its own backend (`scripts/branch-preview.sh`, #2966):

```bash
npm run dev:branch                   # the branch's backend read-only on 3091, its frontend on 5181 against it
```

The backend runs against the stack's database in a read-only preview (`PREVIEW_READ_ONLY=1`,
`backend/src/config/previewMode.ts`). It starts none of the boot's writers (`startBootWriters` in
`backend/src/bootWriters.ts`), an authenticated request does not mark its account seen
(`markSeen`), and its pool opens every connection with
`default_transaction_read_only` (`poolConfig` in `backend/src/db/index.ts`), so the database refuses a
write whichever path sends it. A second backend that writes at boot would close the runs, builds and
computations the stack's own processes are running, fail its imports, and drain the stack's
near-places pairing with the branch's code. That is why the branch's backend is never started
against the stack's database any other way. It runs with no AI key: a call it made could not be
recorded against the spending limit. Signing in and refreshing the session go to the stack's own
backend (`BRANCH_AUTH_API`), which can write them and shares the signing secret. Every answer on such
a screen is refused, so the screen is looked at, never answered. The stack's settings are read from
the main checkout's `.env` (`STACK_ENV_FILE` names another), and `BRANCH_API_PORT` moves the backend
off 3091. Ctrl-C stops both servers.

### The description of a pull request

Somebody who opens a pull request wants to know what is being done and why. The description answers that
first, in a part a product person or any programmer understands at one reading. Everything technical stands
below it, folded (#3372). `.github/PULL_REQUEST_TEMPLATE.md` has the sections in their order.

**The part for a person** takes about a minute to read, 200 words at most.

| Section | Says |
|---|---|
| *What changes* | What a person could do before, what they can do now, and why. A real place or a real screen is the example. A change nobody will see says so, and what it is good for. |
| *Screenshots* | § Screenshots in a pull request, whose table says when the section is owed. |
| *Who will notice* | A visitor, a curator or an admin, and where. |
| *What is left to do* | What the maintainer has to decide first, asked as a question, or "Nothing to decide". Then what has to be done afterwards on the test server. |

- It names no file, function, table or commit, and no number of an issue or a decision record. Where one
  helps, a few words say what it is and link to it: "the wish to delete an account", with the link on the words.
- It holds no abbreviation, no word of our own and none of a programmer's day. The dev stack is "the test
  server", a sync run "an update", an issue "a task", and "merge" is left out. Where a word cannot be avoided, the text explains
  it at once: "A curator is a person who checks the facts we show about places."
- Simple is not vague. The title and *What changes* say what was done and why, not the effect alone, and who
  did it. "Get new dates from Wikidata again" fits five different changes. "Make World Heritage dates work with
  Wikidata's new search service" fits one. A detail stays, in plain words, where a reader without
  it would picture another change. Every other detail goes below the fold.
- Each sentence shows whether it tells of before or of now. "The Theatre of Marcellus was among those left out"
  reads as if it still is, and "until now the list left out the Theatre of Marcellus" does not.
- It names what it speaks of. "The page" and "the houses" say nothing to somebody who has not seen them.
- Its sentences follow the rules of `docs/tech/interface-writing.md`.
- The title keeps the same rule. It says the result, as an order: "Let a person ask for their account to be
  deleted".

**The folded part** is for reviewers and agents, and loses nothing they need. It opens with `Fixes #N`,
`Part of #N` or `Relates to #N`, where there is an issue.

| Section | Holds |
|---|---|
| *Where to start* | The file or the rule to read first, and what is easy to misread. |
| *How it works* | What the diff does not show: the reasons, the measurements with their commands, what was deleted, how a decision record and an issue were reconciled, the reason for a surface over the budget (§ Review Surface). |
| *What it did to the lists* | Owed where a rule of the catalogue changed: what the lists lost and gained by it (§ What a changed rule did to the lists). Owed too where the order of the missing kinds moved (`npm run kinds:rank -- --since origin/main`): which kinds moved, and what `/coverage-check kinds` did about their issues (ADR-0307). "*Kinds that moved:* tombs-and-mausoleums went from place 33 to 32. *Their issues:* its counts are corrected in its issue, and the epic is in the new order." |
| *After the merge* | A numbered list for whoever keeps a running copy, in the order of the work: a migration and whether it rewrites rows, `db:migrate`, a restart, a build, a run, a measurement, a setting. Each with its command and what to see when it worked. Left out where the change needs only the pull. |
| *Answers* | The questions below. |

**The answers** replace a checklist. Each asks for something nothing else checks, and an honest answer can
be *nothing*: what was looked at in the running app and what was seen; what was not checked, and what will
show it; where the change differs from its issue, and why; what was decided without asking; what breaks if
the change is wrong, and how it is undone. An answer gives its evidence in a few words. "Yes", "no", "done"
and a tick are no answers. What a hook or CI checks is not asked.

**Two things hold the form.** `/pr-create` runs both before it opens a pull request:

- `node scripts/pr-description.mjs <file> --title "<title>"` checks what a script can: the sections and the
  answers are there, the first part keeps its length, names nothing from the code, and holds none of a few phrases of a programmer's day, such as "the issue" or "before the merge". It compares the branch with `origin/main`
  (`--base` names another) and asks for *What it did to the lists* where a kind moved or a rule may have changed, and for *Screenshots*
  where a file a screen is drawn from changed. Where pictures are shown, it asks what the design skills said (§ The screen is checked before the pull request). A contribution by hand
  is not held up by it, since no check on GitHub runs it.
- The agent `plain-reader`, which has read nothing of the project, reads the part for a person. It says what
  changes and for whom, and lists every word it did not understand. The text is rewritten until the first is
  right and the second is empty.

**It says what the branch holds.** It is written from the diff once the branch is done, and read against it
again after each review round that changed something.

**Where this comes from.** Google asks that a description [say what and why](https://google.github.io/eng-practices/review/developer/cl-descriptions.html)
and stand without its links. GitHub asks authors to [cut what an agent wrote](https://github.blog/ai-and-ml/generative-ai/agent-pull-requests-are-everywhere-heres-how-to-review-them/)
before anybody is asked to review it. Anthropic asks an agent for [evidence, not for a claim](https://code.claude.com/docs/en/best-practices)
that it works. Over 23,247 pull requests by coding agents, those whose description disagreed with the code
were merged in 28 % of cases against 80 % ([Gong et al., 2026](https://arxiv.org/abs/2601.04886), an
association and not a proof), and the commonest fault was a change described and never made.

### What a changed rule did to the lists

Three hand-made descriptions say what the catalogue should hold: the survey lists, the calibration lists and
the gold standard (`docs/tech/catalogue-coverage.md`). A pull request that changes a rule of the catalogue
says what the rule did to them, before it merges (ADR-0308). `/lists-compare` makes the comparison.

**What owes it:**

| The change | For example |
|---|---|
| What a kind admits or refuses: its classes, lines, tiers, exceptions | Skyscrapers joins the pass, and the cathedral of Santa Cruz de la Sierra leaves |
| A source added, or read in another way | Houses of famous people read from weekly files |
| How records are matched, merged or parted | A wrong Wikidata entry is taken off a World Heritage part |
| Which name, type, date, point, picture or relation is shown | Sacré-Cœur becomes a church and is no chapel |
| What a list offers, or a crowded city hides | Europe's list of one kind shows every place of it |

A change of a screen, a refactoring that moves no row and a change of the lists themselves owe none.
`npm run gates -- run stack` names the comparison from the files the branch touches, and
`scripts/pr-description.mjs` asks for the section by the same files. Those files hold more than rules. A branch
that moves no row writes one line: "*Compared:* no row moves. The specs of `placeTypes` hold every answer as it was."

**How the state after is known before the merge.** A rule read with a page needs no run: the state is read twice
on the development database, with each side's code, and both again where the last run they name is not the same.
A rule a run applies is run on a copy (`scripts/rule-copy.sh`):

- The stand's keeper makes the base, `track_regions_base`, once a week after a regular run, and drops it before
  the next dump build. A build a schedule makes due waits while a copy stands, and one an admin starts is refused.
  A branch clones the base in seconds.
- The copy is made without the branch's migrations, and the state before is read then. `run` applies them first, or
  `migrate` alone where nothing runs, so what a migration does to the lists is a part of the difference.
- The branch's code runs the sources on its copy as the admin panel would, with the steps after a run. It asks no
  language model unless told to, and live services stay under a run's own limit (ADR-0303).
- A copy without a dump's copy the runs read is refused, by `make` and by `run` (`copiesMissing`). A crash of the
  database empties those tables, and a run would turn places away for what it could not read.
- Before and after stand on the same rows, dumps and lists by construction. Both states name their commit, date,
  database, last run and dump of Wikidata, and two that read different lists are not compared: an entry edited
  between them would look like a place lost.
- Some inputs are not the copy's. World Heritage reads UNESCO's list as it is that day, and a source whose Wikidata
  reader is `live` (`wikidata_reader` in `experience_sources`) asks the live service. What changed there since the
  base was made shows beside what the rule did.
- A run on the stand itself is started from the admin panel alone: the command refuses any database but a copy.

**What the comparison does not see.** It reads which places and works are shown in each kind and with which
values. It does not run a region's list, so a change of its order or of how many it draws moves nothing here: such a
change is seen on the screen itself.

**What the section says**: the command and both commits; each entry lost, with a word on it; what was gained;
and how many places outside the lists moved, with a few read by eye. "Nothing moved" is a report too. The
description cuts a list at twenty lines, and the whole of it goes into a comment.

### Screenshots in a pull request

A pull request that changes what a person sees in the web app shows it in its description. The maintainer
judges a screen from there, without checking the branch out.

#### The screen is checked before the pull request

Whoever changes how a screen looks or works checks it before the pull request opens, on its own pictures and
not on the code. Two pictures side by side for a curator passed every spec while they stood at different
heights: nobody had looked at a panorama beside an upright photograph (#3653).

1. **Before the code, where a look is still to be chosen** (a new screen, a new kind of element): start from
   what the project has, and only then from the skill `frontend-design`. The look is decided:
   [design-system.md](design-system.md) says how a screen is built, from its colours and spaces to when a
   thing is a card and when a dialog, and names the component for each. Give that page to the skill as its
   brief, since without one it invents a palette and typefaces. A change to a screen that keeps its look
   skips this step.
2. **Take pictures on awkward real data**, from the branch's server, and look at each one. This is the step
   that finds the most. Find in the development database the cases the change can meet: the longest name, a
   panorama beside an upright photograph, an empty field, no picture, one row and a hundred. Then the awkward
   ways to get there: a low window, a load that fails, entry by a direct link, and going back. Add a narrow
   window, about 900 wide, by a Playwright viewport or an iframe of that width, since a command cannot
   narrow a Chrome window. Look at the whole screen and not only at the change, for what stands out of
   line, is cut, jumps, repeats or says nothing, and read every line as the person who will use it. These
   pictures are for the check: the description carries only those § The pictures in the description asks for.
3. **Give the same pictures to the skill `design:design-critique`**, with who uses the screen and what for.
   Ask it to name apart what is wrong on the screen and was not brought by the branch.
4. **Run `design:accessibility-review`** on the running screen: the keyboard alone, 200 % zoom (on a screen
   1800 to 1920 wide it is the narrow window of step 2, so one picture answers both), and a scan with axe-core (`frontend/node_modules/axe-core/axe.min.js`, the copy Lighthouse brings, added to the page
   by a Playwright script). The bar is WCAG 2.2 AA. Its smallest press target is
   [24 by 24 pixels](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html); the 44 the skill
   names is level AAA.
5. **Fix what the check found and take the picture again.** A finding that is not fixed gets its reason.
   One the branch did not bring is not fixed on the branch, with two exceptions: the change is wrong while it
   stands, or it is in the part the branch touches and [design-system.md](design-system.md) asks for that part
   to be brought to its page. A serious one becomes a comment on the issue that owns it, or a new issue where none does; the small ones go
   together into one comment on #629. This is for what is met on the way: nobody goes round the old screens
   to look for more.

*Looked at in the running app* in the description says what was checked: the cases, and what
`design:design-critique` and `design:accessibility-review` changed. A skill that was not run is named there
too, with why: it is not on the machine, or the table below does not ask for it. With pictures under
*Screenshots*, `scripts/pr-description.mjs` refuses a line that does not name both.

**How much of it a change owes:**

| The branch changes on screen | Owed |
|---|---|
| Layout, a new or changed element, colour, size, pictures | steps 2 to 5; step 1 where a look is chosen |
| How a control behaves, with the same look | steps 2, 4 and 5 |
| Words only | step 2 with the longest text, and `docs/tech/interface-writing.md` |
| Nothing | none |

- **A skill advises, and the project decides.** Where one contradicts an ADR, a token or
  `docs/tech/interface-writing.md`, the project's rule holds.
- **Without the skills.** `frontend-design` and `design:*` are plugins of the person's own Claude, not part
  of the repository. Where they are missing (Codex, another machine), do steps 2 and 5, the keyboard, the
  zoom and axe-core all the same, and answer from the pictures: what draws the eye first and should it, is
  the next action plain, do equal things look equal, does it match the screens beside it. Say in the
  description that the skills were not there.
- **The dark theme and a phone** are not checked for their own sake: both wait for the redesign.
  A picture of either that § The pictures in the description asks for is still taken and looked at.

#### The pictures in the description

**When they are owed** is read from `git diff --name-only main...HEAD`:

| The branch changes | The description has |
|---|---|
| Files under `frontend/src/` or `frontend/public/`, or `frontend/index.html`, and a screen looks, reads or behaves differently | *Screenshots* with pictures |
| The same files, and every screen stays as it was (a hook moved, a type, a query key) | *Screenshots* with one line: "Nothing on screen changes", and why |
| There only specs, the `Fixtures` and `Mocks` files beside them, `frontend/src/test/` or the generated clients | no section |
| Nothing there, but a screen draws something else: a tile function, a sentence the backend sends as it stands | *Screenshots* with pictures |
| Only data that a later run writes | no section |

**What they show:**

- **Something new:** the few pictures that show how it works, each with one line above it that says what to look at.
- **Something changed:** before and after in a two-column table, the same place at the same size.
- **A movement** (a drag, a transition): a short recording, `.mp4` or `.webm`.
- An empty, a refused or a failed state only where the change is about it.

**How they are taken.** Of real places in the development data, from the branch's own server
(§ Looking at a branch's screens). *After* is the branch on 5181. *Before* is the stack's own frontend on
5173, which serves `main`: it is taken when the work starts, since `main` can move and a run can change
the place. The width is the one the screen is used at, 1280 on a desktop. A phone's picture, 390 wide, is
added where the layout differs there, and a dark one where a colour changes. A picture is cut to the part
that changed, with enough around it to tell where it is.

A screen that has an address and needs no sign-in takes one command, from `frontend/`:

```bash
npx playwright screenshot --channel=chrome --viewport-size=1280,800 --wait-for-timeout=6000 \
  'http://localhost:5181/wv/2' <scratch>/after.png    # add --load-storage <file> for the dark theme
```

The theme is kept in the browser's storage, so the file for the dark one holds
`{"cookies":[],"origins":[{"origin":"http://localhost:5181","localStorage":[{"name":"theme-mode","value":"dark"}]}]}`.
A screen that needs a click takes a short Playwright script, or the browser an agent drives.

**What must not be in them.** The pictures are public, and one taken out of the description can still be
opened by its address. None shows:

- a real person's name, email, picture, visits or notes. The header names whoever is signed in, so a
  signed-in screen is cut below it, or taken in the isolated test stack as a fixture account;
- a key, a token or a secret setting;
- a private address: a machine's name or an IP in an address bar.

**Whoever attaches a picture looks at it first**, against the line written above it and the list just given.

**Attaching them** needs GitHub CLI 2.104.0 (`gh --version`), whose `--attach` uploads a file and puts its
address where the description names it. With the pictures beside the body's file:

```markdown
| Before | After |
|---|---|
| ![The list with two filters](./before.png) | ![The list with one filter](./after.png) |
```

```bash
gh pr create … --body-file <scratch>/pr.md --attach <scratch>/before.png --attach <scratch>/after.png
gh pr edit <n> --body-file <scratch>/pr.md --attach <scratch>/after.png    # a later round changed the screen
```

With an older `gh`, open the pull request without them, write "No picture yet:" and why under *Screenshots*, and drag the files into
the description on GitHub's page.

A later round that changes the screen renews its pictures in the same wave. A picture that no longer shows
what the branch does is wrong in the way a stale sentence is.

### The shape the smoke lane browses

The test stack's frontend comes up in one of two shapes: the dev server
(unbundled modules, HMR) or the production build (`vite build` served by
`vite preview`), chosen by `FRONTEND_MODE` when the stack starts
(`frontend/docker-entrypoint.sh`). `npm run test:e2e:smoke` browses the dev
server by default; `FRONTEND_MODE=preview npm run test:e2e:smoke` browses the
build, and the wrapper prints which one it started. `build-shape.smoke.spec.ts`
proves the run browsed the shape it asked for, on the document the server
sends: the dev server marks its title "(dev server)" and loads `/@vite/client`,
the build does neither — read from what the server sent rather than from the
live tab, which keeps the mark too (`useDocumentTitle` composes with it, #1549),
so the proof does not rest on the app's own code (#654).

**CI runs the smoke lane on the build, instead of the dev server, not beside
it.** The build is what a visitor gets: an environment variable baked in at
build time, a side effect tree-shaken away, an import that resolves
differently under rolldown's chunking — each passes a run on the dev server
and reaches a visitor. What only the dev server has, HMR and the unbundled
module graph, is what a developer meets within seconds of `npm run dev`, so a
second job for it would pay a stack's minutes to report what nobody misses.
The `E2E Smoke` job sets `FRONTEND_MODE=preview`.

### Reading a smoke result

The smoke lane gives a spec that fails a second attempt before calling it
failed — `retries: 1`, and the `e2e` service sets `CI=1`, so that holds on a
developer's machine exactly as on a runner. A spec that passes runs once.
What the wrapper then prints says which of three things happened, and only
one of them is about the branch:

- **PASS**, with a `Flaky:` line and the specs named under
  *Flaky (passed on retry)* — a spec failed its first attempt and passed the
  second. The run is green: a retry-pass is not a failed gate (#447). What
  the **failed** attempt did is what is kept — `trace: 'retain-on-first-failure'`
  records every first attempt and throws the recording away when it passed —
  so `frontend/test-results` and `frontend/playwright-report` hold that
  attempt's trace, screenshot and video, and CI keeps both directories as the
  `playwright-report` artifact on **every** run, green ones included. Open the
  trace with `npx playwright show-trace <trace.zip>`. One spec flaking under a
  parallel Docker build is the box; the same spec flaking on an idle machine
  is a defect — chase it there, not in the gate.
- **FAIL** — a spec never passed in two attempts, or none ran at all. A suite
  whose specs all skip is a failure too: Playwright exits 0 for it, so the
  verdict rests on specs that actually ran.
- **Failed to prepare test environment** — no spec ran, because the stack
  never got ready. Three things can end it there, and the message is the same
  for all three: the image build, a readiness probe that went unanswered for
  180 s, and the fixture seed. The build and the seed leave the failing
  command's own output immediately above the message; the readiness one is
  the case that prints `docker compose ps` and the last 200 lines of that
  service's own log, which is what says whether it was slow, crashed, or
  never bound the port. That is the state *at the moment of the timeout*, and
  on CI it is the only copy there will be — the runner is discarded. Locally
  the run exits before the cleanup step, so the stack is still up whichever
  of the three it was: `docker compose -p tyr-test logs <service>` gives the
  whole log rather than the printed 200 lines, and `npm run test:stack:down`
  puts it away afterwards. A database still finishing its first boot is not
  one of the three: the `db` healthcheck asks over TCP, which the temporary
  server that runs `db/init` does not listen on, and the backend waits for
  `SELECT 1` before its first statement (`waitForDatabase`), retrying a
  refusal or `57P03` for about thirty seconds (#775).

The per-spec budget is 120 s against 14–47 s measured on an idle machine
(`frontend/playwright.config.ts` carries the numbers). Nearly all of that is
the app load every spec pays, plus the tracing above; a spec that approaches
the budget is describing the load, not its own assertions.

Neither tier above touches the **rows**. Where a change writes catalogue data —
a sync service, the location writer, region placement — the question "did the
run write rows that should not exist" is asked of a database rather than of a
branch, and it is asked in the **admin panel → Catalogue Checks**, not from a
terminal. It cannot be a push gate: a push carries code, and the rows live in
whatever database that code is later run against. See
`docs/tech/data-assertions.md` for what is asserted and how accepted debt works.

## Performance

Performance is measured, budgeted and gated — not felt. Two tiers, both run
by CI on every pull request whose inputs ask for them — they read the
product's input classes, so a prose pull request runs neither
(`docs/tech/gates.md`) — and both
available locally under the same names, plus a local run on the developer's
own data:

```bash
npm run perf:size      # build the frontend, check the entry chunk and each named chunk against its gzip budget (size-limit)
npm run perf           # Lighthouse against the production build on the isolated test stack (the fixture)
npm run perf:api       # p50/p95 of the hot read endpoints against a running stack (a measurement, not a gate)
npm run perf:local     # all of the above on the dev stack and its real catalogue - owed on a change to what the browser loads
npm run perf:devices   # the same pages as on an inexpensive phone and laptop, played; two versions with --old and --new. Its figures only warn
npm run perf:use       # the map screen while somebody uses it: clicks, hover, scroll, drag, zoom; two versions with --old and --new. Its figures only warn
```

**A visitor downloads the shell, not the whole application** (#643). The
admin panel and the review queue are route-level chunks (`React.lazy` at their
`<Route>` in `App.tsx`), an admin's menu of world views loads for an
admin alone (`HierarchySwitcher`) and the editor in it the first time it is
opened (`WorldViewActions`), and the curation dialogs the first time a curator
opens one (`components/shared/lazyCurationDialogs.tsx`). A new admin or curator
screen goes under `/admin/*` or `/review`, or is `lazy` where it mounts: a
static import of it from the shell puts it back in the entry chunk, and the
entry chunk's `size-limit` row fails on it. The lazy chunks have rows of their
own (`frontend/package.json`), keyed by the screen each one is named after.
The code the shell shares with those screens is one chunk, `startup-*.js`
(`frontend/vite.config.ts`, `codeSplitting.groups`): without it, a new lazy
screen that uses part of a shared chunk cuts it in two and the shell loads
one more file for the same code (`docs/tech/performance.md` § The shell's
shared code in one chunk). Such a screen is loaded with `lazyChunk()` and mounted in a `ChunkBoundary`,
not with a bare `React.lazy` and `Suspense`: a chunk can fail to arrive — a
deployment replaced the file names an open tab still asks for — and without
the boundary that failure unmounts the whole application.

**Performance is measured on the production build, never on the dev server.**
The dev server serves unbundled modules with HMR and no compression: the map
view through it is 370 script requests, 19.7 MB and a 17 s LCP, where the
built page is a few compressed chunks, about 560 kB of script and a
second's LCP (`docs/tech/performance.md` § Baseline has the dated
measurement). Numbers taken from the dev server describe
the development tooling, not the product, and the Lighthouse runner refuses
to measure it. The dev stack's frontend has both shapes; switch and check with

```bash
npm run dev:frontend:preview   # production build on localhost:5173, compressed - measure this, or open it and look
npm run dev:frontend:dev       # back to the dev server
npm run dev:frontend:mode      # which one is answering right now
```

Telling them apart without a command: the dev server's tab is titled
"Track Your Regions (dev server)" and its document loads `/@vite/client`; the
built page has the plain title and one hashed `/assets/index-*.js`. The
world view a visitor sees has to be public for the real-data pages to load
(`is_public` on `world_views`; the mirror world view is public on the dev
database for this reason).

The budgets live next to what they measure — `frontend/package.json`
(`"size-limit"`), `frontend/perf/lighthouse-budgets.json` for the CI lane and
`frontend/perf/lighthouse-budgets.local.json` for `perf:local` (the two carry
different numbers: the local one is measured on the real catalogue) — and
the numbers they were set from, with the rule for moving them, in
`docs/tech/performance.md`. The short form of that rule: a budget sits just
above the last measured baseline, **lowering** one is a deliberate change,
**raising** one needs the maintainer's word before the merge, after what grew
and what was tried against it are written down with their measured gains. The lane exists
to make an anti-pattern visible in the PR that introduces it — a dependency
that doubles the bundle, a layout that shifts, a screen that blocks the
main thread — while the UI is still cheap to change, not to certify the
current frontend as fast.

When the gate goes red, read the report before touching the budget:
`frontend/lighthouse-report/` holds every run's HTML, and CI uploads the
same directory as the `lighthouse-report` artifact. The summary the lane
prints names the page, the metric and the number; the HTML report names
the element and the request behind it.

## Slash Commands

The project's workflows are skills, one `SKILL.md` each in `.claude/skills/<name>/`, which Claude Code runs as `/<name>` and Codex reads through `.agents/skills/` ([ADR-0080](../decisions/0080-the-repositorys-workflows-are-skills-both-agents-read-from-one-copy.md); `CLAUDE.md` § Skills for other agents says how an agent other than Claude Code follows one). Use them — they encode the conventions in this guide:

| Command | When to use |
|---------|-------------|
| `/feature <issue#>` | Start work on a feature — reads the issue's type, fields and hierarchy (an Epic with a slice list whose every slice carries its ledger mark — `→ #N`, `→ merged into #N` or `→ dropped: …` — points at its sub-issues; one with no list yet or with unmarked slices is reconciled against the sub-issues it already has and then decomposed into the rest instead of coded — each marked on the Epic as it is created — blocked or not, the slices carrying its blockers; a blocked non-Epic is refused), creates branch (board → 🏗 In progress; an issue in ⏳ Waiting is resumed, never re-started), plans before it builds, checks for reusable code, updates docs |
| `/fix <issue#>` | Fix a bug — the same state, blocker and Epic gates as `/feature` (neither command gates on type: a bug that needs a design may go through `/feature`), then minimal change (board → 🏗 In progress; an issue in ⏳ Waiting is resumed, never re-started), finds the root cause before fixing |
| `/commit` | Commit changes — organizes into atomic commits, enforces title+body format, filters junk |
| `/pr-create` | Create a PR — rebases on main, writes its description from the actual changes, moves referenced issues to 👀 In review, then babysits the PR until it is mergeable; after the merge a `Part of #N` issue goes to ⏳ Waiting, 🏗 In progress or 📋 Backlog, never staying in review |
| `/review-pr` | Review PR comments — analyzes, categorizes, creates action plan |
| `/pr-comments-analyze` | Deep analysis of PR review comments with draft replies |
| `/pr-comments-reply` | Post replies to addressed PR comments |
| `/syncer` | Start or continue the session that watches over the others: what each does, pull requests whose notice was missed, the locks, the account's limits, the shared dev stack; it answers the maintainer's questions about progress |
| `/agentic-ready` | Start or continue the background session that closes Agent-ready issues one after another: checks that each is ready, builds and merges it, and keeps its questions on a list the maintainer goes through with `/agentic-ready sync` |
| `/split-work` | Turn a pile of changes built in one checkout into separate branches and pull requests, with nothing lost; not for work that starts from an issue |
| `/pr-changes-amend` | Fold review fixes into original commits for clean history |
| `/security-check` | Quick pre-commit security scan of changed files |
| `/security-review [file]` | Deep security review of a specific file or module |
| `/security-audit [checklist]` | Audit against every adopted OWASP standard's checklist, or the one named, with report generation |
| `/security-alerts` | Triage GitHub code scanning alerts (CodeQL, etc.) |
| `/quality-alerts` | Triage code quality alerts |
| `/refactor-check` | Post-refactoring check — a change that gave a rule a new owner deletes the guard the owner made obsolete (or links the issue that owns it), and the dev guide has rules preventing the old pattern from recurring |
| `/queue <new\|show\|resume\|check\|change\|close\|status>` | The queue a session works ([ADR-0114](../decisions/0114-work-is-held-in-queues-one-issue-per-goal.md)). A queue is one issue labelled `queue` holding a goal, a checkable *Done when*, ordered items with their reasons, an owner, claims, and a journal in its comments. `resume` takes it over in a new session, says where it stopped and sets each item's board Status from its state (`waiting` → ⏳ Waiting, `deferred` → 📋 Backlog); `check` lists merged work that served no item; `status` lists every open queue and the conflicts between their claims |
| `/issues` | Browse the task board — Backlog grouped by Priority with type, Size/Theme/AI fit, parent and blockers; the ⏳ Waiting items with what each waits on; and started work that stopped without saying so (in review with no open PR, in progress that no queue or branch holds, waiting with no recorded wait) |
| `/issues-sweep [n\|full\|report\|trial n]` | Judge which open issues are done, duplicate, obsolete, out of date or still right, each with its proof; close the done and the duplicate ones after a second blind reading, and bring the maintainer the obsolete ones. Reads again only what changed since the last sweep, and everything after a milestone closes (`full`) |
| `/issue-create` | Create a new GitHub issue — type (Bug / Feature / Task / Epic), the form's body shape in a neutral voice, area labels, Priority / Size / Theme / AI fit, parent / blockers / milestone, board placement; a slice of an Epic also gets its `→ #N` ledger mark written onto the Epic's own list, which the other commands gate on |
| `/issue-upload` | Batch-create issues from a markdown file — the same type, fields, hierarchy and Epic mark per item, with a file ledger that lets an interrupted run resume, plus a lookup of recently created issues shown for adoption before the batch is confirmed, which covers the one gap the ledger cannot (a create that succeeded while its file mark failed); a line is cleaned up only once its placement, its Epic mark and — for an adopted issue — its hierarchy, labels and type have all landed |
| `/review-dependabot` | Review Dependabot PRs and security alerts |
| `/coverage-survey <region>` | Compile a region's survey list for catalogue coverage — a list written before the catalogue is looked at, from Wikivoyage, guides' open pages and UNESCO's lists; identifiers from the lookup, never from memory; every entry filed under a kind of the register (`docs/tech/catalogue-coverage.md`) |
| `/coverage-check [region… \| kinds]` | With `kinds`, and no database: bring the issues of the missing kinds into step with `missing-kinds.md` — counts, examples, missing issues, their order under the epic — and propose splits and joins. Otherwise load the survey lists and read the coverage report — what moved since the last one, which absent places are defects and whose, what stands at the spot of a place a kind lacks, and what is unsorted; proposes issues and priorities and changes neither on its own |
| `/gold-annotate <city>` | Write a surveyed reference city's gold standard — one YAML file per place or work in the model's shape, block by block as Rome was written, from sources and never from the catalogue; relations sourced beyond Wikidata; every fact the model cannot hold filed in the gap register under its class; `gold:check` green, every file re-read against its sources and corrected by a second reader, and the comparison read only for errors in the gold (`docs/tech/gold-standard.md`) |
| `/gold-review [cause]` | Read what the catalogue gets wrong over all the reference cities, by cause (`npm run gold:review`): give each cause the issue that owns it, say what moved since the last reading, and propose what to build next. `gold:check` asks for it before a city closes (`docs/tech/gold-standard.md` § The review over all cities) |

### Typical workflows

**Feature development:**
```
/feature 267          # start feature from issue
  ... implement ...
npm run check         # verify
/security-check       # security scan
/commit               # atomic commits + push
/pr-create            # create PR, then babysit it until mergeable:
                      #   watch checks, answer every review thread,
                      #   /pr-changes-amend fixes into owning commits,
                      #   force-with-lease push, comment /review,
                      #   repeat until green
```

**Refactoring:**
```
  ... refactor (extract shared components, consolidate utils, etc.) ...
npm run check         # verify
/security-check       # security scan
/refactor-check       # delete the guard the new owner replaced; verify dev guide prevents the old pattern
/commit               # atomic commits + push
/pr-create            # create PR + babysit until mergeable
```
