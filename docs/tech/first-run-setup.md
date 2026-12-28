# First-Run Setup

How to bring up Track Your Regions from a fresh clone, and what the interactive
setup does. For the optional-integration variables themselves, see
[`.env.example`](../../.env.example) and the README "Optional integrations" table.

## TL;DR

```bash
npm run setup        # interactive: writes .env, creates the admin, offers integrations
npm run dev          # start the stack
npm run db:load-gadm # load world boundaries (if you skipped it during setup)
```

To build the whole project from an empty database in a stack of its own, with
no clicks, see § Building the project in one command.

## What `npm run setup` does

`scripts/setup.sh` is the interactive first-run entry point. In order:

1. **Writes `.env`** (gitignored) from `.env.example`, if one doesn't already
   exist. It prompts for the admin email + display name, database name, and
   database password, and generates a fresh `JWT_SECRET`. An existing `.env` is
   left untouched.
2. **Starts the database** (`docker compose up -d db`) and waits for it to become
   healthy.
3. **Records the migration ledger** (`db-migrate.sh baseline --only-if-empty`).
   Compose builds this database from `db/init/`, which holds every migration up
   to the baseline (`db/migrations/BASELINE`), and the backfills of the ones past
   it have no rows to repair. So the baseline records the marker row that says
   the database starts there, and every migration on disk as applied (ADR-0041);
   `db:migrate` refuses an empty ledger rather than guess where it stands. Only
   when the ledger is empty, so re-running setup after a new migration has landed
   cannot write that migration down as applied.
4. **Creates the first admin** (`createAdmin.ts`). The password is read from stdin
   (never passed on the command line); leave it blank to have one generated and
   shown once. See [authentication.md](authentication.md) for the admin-bootstrap
   rules.
5. **Runs the optional-integrations wizard** (`scripts/setup-integrations.sh`).

Re-running `npm run setup` is safe: the `.env` core is left as-is, and the
integrations wizard only prompts for integrations that are still unset — so you
can run it again later to fill in ones you skipped.

## Optional-integrations wizard

For each integration the wizard prints what it unlocks plus a link to get
credentials, asks `Configure …? (y/N)` (default No), and writes your answers to
`.env` via the same quoting-safe `set_kv` used for the core values. Secrets are
read hidden and never echoed. It is TTY-guarded, so CI / non-interactive runs
skip it entirely.

| Prompted | Variables / action | Notes |
|----------|--------------------|-------|
| Google login | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | redirect URI `http://localhost:3001/api/auth/google/callback` |
| AI features | `OPENAI_API_KEY` | enables AI grouping / descriptions / geocoding / image matching |
| Review suggestions | `JEV_API_KEY` | Jev's suggested answers on the review page (ADR-0087), and the *Find component items* search's acceptance of a candidate Jev is sure is the component, and its refusal of one Jev is sure is another place, an item held by a component's World Heritage number among them (ADR-0264, ADR-0271, ADR-0301). Famous people's markers admits no new marker without it (ADR-0277), nor Famous people's houses a house the person's own data does not name (ADR-0293) |
| Dedications from a lead | `ANTHROPIC_API_KEY` | with `OPENAI_API_KEY`, a monument's dedication read from its English Wikipedia lead, or, where that names none, from its lead in its country's language, where Claude and the OpenAI model agree (ADR-0201, ADR-0208) |
| Map data (GADM) | runs `npm run db:load-gadm` | offered only when `administrative_divisions` is empty; takes tens of minutes |

**Not** prompted (configure manually in `.env`): **SMTP email** and **Apple
Sign-In** — both are documented in `.env.example`. In dev, sign-up
links print to the backend logs when SMTP is unset.

Newly added keys take effect on the next `npm run dev` (restart the stack).

## Runtime mode and network exposure

- `validateEnv` (`backend/src/config/validateEnv.ts`) runs at startup and, in
  production mode, fails fast on insecure or missing config. "Production mode" is
  any `NODE_ENV` other than `development` / `test` (`isProductionMode`).
- The server binds `127.0.0.1` in development and `0.0.0.0` in production by
  default; override with `BIND_ADDR`. See
  [ADR-0017](../decisions/0017-server-bind-address.md).
- A public deployment says who runs it and how long its host keeps a request log:
  `OPERATOR_NAME`, `OPERATOR_ADDRESS`, `OPERATOR_EMAIL` and `HOST_LOG_DAYS`. The site
  shows them on `/legal-notice` and `/privacy`. What each is for, its rule and what
  the site says without it are in [privacy-page.md](privacy-page.md) § Who runs the
  site is the deployment's. A production server with neither a name nor an email
  starts, and warns once.
- The map under Discover and under the curators' and administrators' tools is
  OpenFreeMap's, which asks for no key. `BASEMAP_STYLE_URL` and
  `BASEMAP_ATTRIBUTION` name another provider's MapLibre style and its credit
  (ADR-0343); both are read when the frontend is built. The provider then sees
  the address of each visitor to Discover, as the privacy page says.

## Building the project in one command

`npm run build:project` (`scripts/build-project.mjs`, #2076,
[ADR-0257](../decisions/0257-a-build-from-an-empty-database-drives-the-admin-api-stage-by-stage.md))
builds the project from an empty database, stage by stage. Each stage starts
what an admin would start: the repository's own scripts, or the admin API the
panel calls, waited on through the reads the panel polls. No stage is
reimplemented in the command.

| Stage | What it starts |
|---|---|
| `schema` | The database, created from `db/init/` by Compose, then `db-migrate.sh baseline --only-if-empty` (§ What `npm run setup` does, step 3) |
| `gadm` | `npm run db:load-gadm`: GADM's divisions, then the geometry of every level above the leaves. It reads a GeoPackage of the release already on the machine (`GADM_GPKG` when exported, else the checkout's `deployment/gadm_410.gpkg`, read in place), and downloads GADM's zip into the build's own `dumps/` only where there is none (`docs/tech/gadm-mapping.md` § Source Format, `docs/tech/dumps.md` § GADM and UNESCO's list) |
| `world-view` | The panel's base-layer import (`POST /api/admin/wv-import/base-layer`), named *Administrative*, depth 2, matched under its policy (`docs/tech/world-views.md` § Base Layer Import) |
| `geometry` | The world view's geometry computation in the dump worker (`POST /api/world-views/:id/compute-geometries?skipSnapping=true&force=true`), then a check that every region holds a geometry; why it skips the snap is below the table |
| `attributions` | `npm run db:gadm-attributions`: each base-layer leaf's country under GADM's point of view (`docs/tech/gadm-mapping.md`) |
| `dumps` | Keeping builds, one after another, in the order each needs (`DUMP_ORDER` in `scripts/project-build/runs.mjs`): the Wikidata subset; the edition redirects; readership, folded with them; Wikidata's item redirects; English Wikipedia's structure; Wikivoyage's item usage; the OpenStreetMap layer |
| `readers` | Every source the subset answers (`subsetReady`) switched to read it; refused while no subset is in place |
| `syncs` | Each source's run: World Heritage first, then the pass of the place kinds, started through its first source, which runs Art Museums and its works last (ADR-0132). The steps a run takes after its items are written (`afterRun.ts`) run with it |
| `after-run` | The OpenStreetMap layer cut again, now that the catalogue holds the items whose lines and outlines it draws, and those places placed again (`docs/tech/dumps.md` § The OpenStreetMap layer); then *Find component items* for each source that searches them (`findsComponentItems`), why and at what cost below the table; then *Fix pictures* for each source that repairs them |

**The after-run stage searches the components' items.** The hints the
curator's card draws beside a World Heritage component the list placed only
roughly, of where it may really stand (`experience_point_hints`,
`backend/src/services/sync/pointHints.ts`), are written by the card's *Find
component items* alone (`componentItemJob.ts`). Two of their sources, an
OpenStreetMap object carrying the component's reference and one named like it
nearby, read the layer this stage has just cut for the catalogue's items, and
a State Party's own table of a site's components is read live from its page
while a part of that site is still asked about (`componentTables/`, Romania's
table of Dacia's components, #3110).
A run's own step after it (`afterRun.ts`) searches only the components the run
created without an item and writes no hint, so a build that left the search
out held none: on the build of 2026-12-15 the table was empty against 564 rows
in the development database. The backend's own search over a new Wikidata copy
(`newCopySearch.ts`, #3138) may start once the build has swapped its subset in, and
the stage's start then answers 409: the build lets it finish and starts its own
(`startBeside`), since only the stage's search is sure to read the cut it
follows. The search goes after the cut and before the
picture repairs, which read neither the layer nor what it writes, and costs
about eight minutes and three hundred requests to Wikidata's API. One already
running when the stage starts, an admin's for one site or for every one, is let
finish and never taken as the stage's own, since its status does not say which;
one the stage started is waited for again on a rerun rather than started twice,
and one that ended failed or cancelled fails the stage, whose closing line
carries the search's own.

**The geometry stage skips the snap.** The snap step
(`snapChildRegionsForGroup.ts`) moves a child's vertices by at most 0.001°,
about 100 m, and the gaps it would close end as small interior holes the cleaning
step removes (`unionWork.ts`), so over GADM's outlines it buys nothing, and
the panel's computations skip it by default (`frontend/src/api/geometry.ts`).
On a build of 3,831 regions (2026-12-14) it took 98 % of each parent's time:
India 636 s against 11 s for the union, Austria 584 s with nine children, New
South Wales 707 s, and after four hours 108 parents, every continent among
them, were still waiting. The stage asks for every region as well (`force`),
so a stage run again after an interruption computes the whole view one way,
never beside an earlier run's snapped regions, and it fails when the
computation failed on any region, since that region keeps the geometry it
held before. A computation already running when the stage starts, the
panel's or an earlier build's, snapped or not, is waited for and never taken
as the stage's own: the stage starts its own once it has ended.

English Wikivoyage's articles (`wikivoyage-pages`) are not built, since no run
reads them: the Wikivoyage world-view extraction does. The dumps stage notes
every copy it left unbuilt.

**Its own stack.** The build runs in a Compose project of its own, with its own
containers, database volume, ports and data directory, and brings up only the
database, the backend and the dump worker. Every value is read from a `BUILD_*`
variable, never from the names the development stack reads, and a value that
would reach the development stack is refused: a project name it runs as
(`track-your-regions`, `tyr-ng`, the checkout's directory name, or the
`COMPOSE_PROJECT_NAME` or `STACK_NAME` the environment or the checkout's `.env`
gives), ports 5432, 3001, 3000 and 5173, and a data directory that is or holds
its own (`./data`, or the `DATA_DIR` the environment or `.env` names, compared
through links). The `.env` is read as Compose reads it, comments and `${…}`
included.
The stack's values are written to `.build/<project>/stack.env`, which Compose
reads in place of the checkout's `.env` (`COMPOSE_ENV_FILES`) and the database
scripts read in place of `.env` and `.active-db` (`TYR_ENV_FILE`,
`scripts/lib/db-env.sh`). Anything else the services read, such as a model's
key or `USER_AGENT_CONTACT`, comes from the environment the command runs in and
from nowhere else, so a build makes no paid model call unless its key is
exported.

| Variable | Default | What it sets |
|---|---|---|
| `BUILD_PROJECT` | `tyr-build` | The Compose project, and the containers' names |
| `BUILD_DB_PORT`, `BUILD_BACKEND_PORT` | 15532, 5401 | The ports on 127.0.0.1 |
| `BUILD_DATA_DIR` | `.build/<project>/data` | The data directory; the dumps are kept in its `dumps/` |
| `BUILD_DB_NAME`, `BUILD_DB_PASSWORD` | `track_regions`, `postgres` | The database |
| `BUILD_GATE` | `off` | `off` for a build with no curator, `keep` for a deployment (below) |
| `BUILD_DUMPS_FROM` | `newest` | `newest` keeps each copy from the host's newest dump, `local` from the copies on disk, meant to download nothing; a keep still downloads in the cases below |
| `BUILD_GADM_CONTINENT` | none | One continent of GADM, a sample (`db:load-gadm --continent`) |
| `BUILD_STAGES` | every stage | The stages to run, comma-separated |

**Resuming.** Each stage's start and end, its outcome and notes, and each build
or run it started are recorded in `.build/<project>/stages.json`, written whole
after every change. A rerun skips the finished stages and starts again at the
first one that is not, where the builds and runs that stage already finished
are kept: one still going is waited for, one that failed is started again.
A build or an import the command did not start, such as a verify build an
admin queued, is let finish and never taken for the command's own; a keeping
build already under way is taken, and counts only if the copy it left is the
one the command would have asked for, since its inputs (a past year, the local
copy) are not shown: built from the newest dump the host answered for and
needing nothing, or, with `BUILD_DUMPS_FROM=local`, built from the copy on disk
and needing at most a newer dump (`keptAsAsked` in
`scripts/project-build/runs.mjs`). A copy kept in place rather than built
(below) is recorded as such and planned again whenever the stage runs again.
A rerun skips a finished stage, so once `dumps` has finished, that copy is
built alone with *Build newest* on its card in the admin panel, where the stack
serves one, or, on the build's own stack, which serves none and whose admin
cannot sign in, by the call that button makes, `POST /api/admin/dumps/:dump/keep`
with `{"from": "newest"}` (`keepDump` in `scripts/project-build/api.mjs`), sent
to the backend on `BUILD_BACKEND_PORT` with `Authorization: Bearer` and a token
of the build's account. That token is the last line
`docker compose -p tyr-build exec -T backend npx tsx src/scripts/buildToken.ts`
prints, run from the checkout with the `BUILD_PROJECT` the build ran under in
place of `tyr-build`, as the command runs it (`mintToken` in
`scripts/project-build/stack.mjs`). It lasts 15 minutes and acts as an
admin, so keep it out of files and the shell's history. `--from dumps`
starts the stage afresh, so with `BUILD_DUMPS_FROM=newest` it queues a keeping
build of every copy from the host's newest dump, the subset and the layer
included. A source's run reads the log it
starts after only from the source at rest, or from a real run already going,
which is taken: a preview, a picture repair, or a status the backend still
holds a moment after anything ended is let finish first, since a status held
with no log would read as a source never run.
`--stages a,b` runs the named stages alone, and `--from STAGE` runs that stage
and every later one again, finished or not, except that the world view the
build imported is kept rather than imported a second time (delete it in the
admin panel to import it again). A stage before `STAGE` that had not finished
is recorded as passed over: starting later says what it left is kept, so a
later run does not run it again, and `--from` names it to run it. The record
names the database it was kept for by its cluster's system identifier and its
name, bound before any stage runs, so after the volume is made again the old record is set
aside rather than read. A database volume that was there before the run and that
the record does not name, whether there is no record or one of an older volume
(a first start that stopped inside `db/init` leaves one), is refused rather than
set aside, and so is a GADM load into a database an earlier attempt left divisions in, since the
loader cannot resume one: both name `--destroy`. A record of the same volume
that names another database is refused too, naming `BUILD_DB_NAME`, since the
name changed rather than the volume. A run is finished for the build
once the steps the backend runs after it have ended too. `--status` prints the record,
`--down` stops the stack and keeps its database, and `--destroy` removes the
stack, its volume and `.build/<project>/`. One build of a project runs at a
time (`.build/<project>.lock`, linked in whole and taken over from a build
that is gone only under a guard), and `--status` reads the record while it does.

**The curation gate.** A build in a database of its own has no curator to
answer what a gated source holds. With `BUILD_GATE=off`, the default, the
`syncs` stage clears each gated source's gate before the runs and sets it back
after them, even when a run fails, and its record names the sources. A build
stopped inside that stage leaves the gates cleared
until the stage runs again, `--from` included, which sets back the ones the
record names. A deployment sets `BUILD_GATE=keep`, and its gates
stay as configured.

**Building from the copies on disk.** By default each keeping build reads the
host's newest dump: the subset downloads a newer weekly entities dump (about
150 GB) whenever the host has one, and the OpenStreetMap layer brings its
current planet forward with every daily diff since its state. With
`BUILD_DUMPS_FROM=local` the `dumps` and `after-run` stages keep every copy
from the files already in the build's `dumps/` directory (`keepFrom` in
`scripts/project-build/runs.mjs`):

| Copy | What a keep from the disk reads |
|---|---|
| The Wikidata subset | Its newest entities dump on disk (`from: 'local'`), verified against the host's checksum, though the host lists a newer one. The host must still list that dump (`docs/tech/dumps.md` § Stream or local copy) |
| The OpenStreetMap layer | The current planet (`planet-current.osm.pbf` and its state) as it stands, with no daily diff applied, so the layer is current to the day the planet was brought to. A weekly planet on disk would start the current planet again and download every daily diff since it, so the stage refuses one: link only the current planet |
| Readership, the edition and item redirects, English Wikipedia's structure, Wikivoyage's item usage | The newest file, only where the dump worker learnt from the host that its newest dump is the one on disk: the keep then finds it whole and downloads nothing, unless a file of that dump is missing from the disk or the host published a newer dump after its answer (below) |

A dump of the last row whose newest on the host is not the copy on disk (the
host published it anew since, or answered with an older one, as it does where
it could not read a newer status file), or of which no copy is on disk, or
whose newest the host did not answer for, is not built: where a copy of it is in place, the stage keeps it as current and
notes the dump and the two dates; where none is, so the runs would read no copy
at all, the stage stops and names the way out, which is to link that dump's
files or to run the stage again with `BUILD_DUMPS_FROM=newest`. The stage
waits for the dump worker's first answer from the host, which it asks for as it
starts. The comparison reads that answer, which is at most a day old, and the
newest dump's date alone: a dump the host published within that day, or a
file of the same dump that the disk lacks (a month of readership's twelve,
another edition's table), is still downloaded by the keep, so link the whole
directory. Every stage that builds or reads the copies (`dumps`, `readers`,
`syncs`, `after-run`; `HOLDS` in `scripts/build-project.mjs`) also turns off,
at its start, the schedule of every copy that has one
(`PUT /api/admin/dumps/:dump/schedule`) and cancels a keeping build already
queued, as one the schedule queued before the stage is, and notes both, since
a build the dump worker queues by itself reads the host's newest. The dump worker reads a schedule again as it takes a scheduled build, so a
build the schedule queued while the stage turned it off does not run either
(`docs/tech/dumps.md` § Every copy updates itself). A build an admin (or
the build itself) queued that is already running is let finish; a keep the
schedule queued that is running is cancelled and waited for, since it reads
the host's newest and would swap a copy under the stage. The interval each schedule had is kept in the
build's record (`heldSchedules`, `scripts/project-build/schedules.mjs`), so a
run killed still knows it, and `status` lists it. When the command's run
ends, its stages finished or one failed, it sets each schedule back to that
interval and names them (*Schedules given back: …*), so the copies update
themselves again as ADR-0195 has them. A resumed run holds them again at its
first stage that builds or reads the copies, which cancels a keep the
schedule queued and the worker took in between, as above. A schedule that was off before the
build is held by no one and stays off. One an admin set again while the build
ran is left as the admin set it: the build gives back only a schedule it
finds still off, and a later hold keeps the interval it turned off last. An
admin's off during the build cannot be told from the build's own, so a stack
that may not download turns its schedules off after the build ends. One the backend refused is left held
and named, and the next run gives it back, or an admin sets it on the copy's
card in the panel.

**A deployment's first start.** The command acts as the build's own admin
account, an admin with no password: a script in the backend's container
(`backend/src/scripts/buildToken.ts`) creates it on the first call and mints a
15-minute access token, which the command keeps in memory and renews. A
deployment names the stages to run in `BUILD_STAGES` and runs
`npm run build:project` from its start script before it brings up the rest of
the stack. The first start runs them, and every later start finds them finished
and runs nothing.

**What a full build costs.** The dumps stage keeps about 130 GB of Wikidata,
Wikipedia and OpenStreetMap dumps under `BUILD_DATA_DIR`, and the subset's
build alone reads the entities dump twice, about ten hours (`docs/tech/dumps.md`
§ Trying a change on a sample). Copies already downloaded can be hard-linked
into the build's `dumps/` directory before it starts: a build reads a copy in
place and never touches the development stack's directory, and with
`BUILD_DUMPS_FROM=local` is meant to download none of them, save in the cases
named above under *Building from the copies on disk*. #2129 puts a refill
that keeps the downloaded dumps at 5 to 7 hours of machine time; a build in a
stack of its own also builds the subset and the layer again, since its database
records none, and #2129 measures it.

## Switching a development stack to a rebuilt database

A build run in a stack of its own leaves a database beside the development
stack's. Moving the development stack onto it keeps the old database whole and
carries the accounts' rows (`users`, `user_auth_providers`) and nothing else.
The steps below run in order, and each one that fails stops the switch with the
old data where step 3 put it, or untouched before that step. On the development
host the switch took about half a minute.

**Before.** The two clusters run the same PostGIS image, and both volumes sit
on one filesystem that makes reflink copies (btrfs, XFS): without one, each
copy below is a full copy, or a dump and restore, whose restore must keep
`spatial_ref_sys` whole. The development checkout is pulled to the commit the
build ran at, so the backend reads the schema the database was built from.
Nothing may be running or queued on either stack: no source run
(`experience_sync_logs.status`), no dump build (`dump_builds.status`) and no
geometry computation (`geometry_computations.status`) in `running` or
`queued`, since the dump worker takes a queued one as soon as it starts.

1. **The accounts, out.** While the development database is up, `users` and
   `user_auth_providers` are copied out with `\copy … to stdout`, into files
   only the operator can read (`umask 077`). They hold password hashes and
   tokens: only their row counts are printed, never their rows, and the files
   are deleted at the end.
2. **Stop.** `docker compose stop backend dump-worker martin db` on the
   development stack, then the build stack's backend, dump worker and database.
3. **The old database, aside.** A new volume, named after the old one and
   the issue (`<project>_<volume>_pre<issue>`, refused if it exists), receives a
   reflink copy of the development volume (`cp -a --reflink=always`), and the
   copy is checked by file count and apparent size before anything else
   changes.
4. **The built database, in.** The development volume is emptied and receives
   a reflink copy of the build's volume, mounted read-only. The volume keeps
   its name, so Compose is not changed. On a host with SELinux, the helper
   container that copies runs with `--security-opt label=disable`.
5. **The password.** The development database alone is started
   (`docker compose start db`), and once it answers, its `postgres` password is
   set to the one the development `.env` names, passed to `psql` as a variable
   through the environment so that it appears in no argument list and no log.
6. **The accounts, in,** in one transaction: the build's own admin moves from
   id 1 to one past the highest carried id, with a new `uuid`
   (`gen_random_uuid()`: a carried row may hold the same one, which `users`
   refuses), and the rows that name it (`experience_sync_logs.triggered_by`,
   `dump_builds.started_by`, `geometry_computations.started_by`) follow it;
   the carried `users` and
   `user_auth_providers` are copied in and their sequences set past them.
   Then the user count, the admin ids and the 8 500 rows of `spatial_ref_sys`
   are checked.
7. **The dumps.** The copies the build downloaded go into the development
   stack's `data/dumps` without overwriting one already there
   (`cp -n --reflink=always`, relabelled for containers under SELinux).
8. **Start.** `docker compose start backend dump-worker`, then `martin`; the
   backend's `/health` answers 200 and `scripts/db-migrate.sh status` lists no
   pending file. On a stack that may not download, start `backend` alone first,
   turn the dump schedules off in the panel once `/health` answers 200 (the
   rebuilt database keeps the ones the build found, *After* below), and only
   then start `dump-worker` and `martin`.

**After.** `VACUUM (ANALYZE)` over the whole database, before any performance
lane reads it (`docs/tech/performance.md`). The rebuilt database comes with
its dump schedules as the build found them, since the build gives back the
ones it held (§ Building the project in one command), and with no world view
public: an admin publishes one in the panel, without which a visitor's map is
empty. On a stack that may not download, step 8 turns them off before the
dump worker starts. A carried
curator keeps the role but none of the scopes (`curator_assignments`), so the
admin grants each one again in the panel: a region scope could not be carried
anyway, since the regions' ids are new. The old
volume and the stopped build stack stay until the reconciliation of the two
catalogues (#2130) is accepted; removing either is the maintainer's call.

## Moving a database to a new major version

PostgreSQL does not open a cluster of another major version. So the data volume
in `docker-compose.yml` is named for the version it holds (`postgres18_data`,
[ADR-0285](../decisions/0285-the-database-runs-on-debians-postgresql-18-and-orders-text-by-code-point.md)),
and a stack that pulls such a change starts with an empty database. The old
volume is not touched. A database with nothing worth keeping is set up again
from the start (§ What `npm run setup` does). One worth keeping is moved:

1. **Before the pull**, with no source run, dump build or geometry computation
   going, stop what writes:

   ```bash
   docker compose stop backend dump-worker martin
   ```

   Ask the database whether it has migration 348:

   ```bash
   docker exec tyr-ng-db psql -U postgres -d track_regions \
     -c "SELECT filename FROM schema_migrations WHERE filename LIKE '348-%'"
   ```

   With no row, a restore of its dump stops at the first region. Let the
   function the table's check asks find the schema before the dump:

   ```bash
   docker exec tyr-ng-db psql -U postgres -d track_regions \
     -c 'ALTER FUNCTION current_day_index() SET search_path = public'
   ```

   Then take the dump:

   ```bash
   npm run db:dump
   ```

   Compare the free space with the database's size first: the disk holds the
   old volume, the dump and the new volume together.
2. **Pull**, then start the database alone. It creates its new volume and the
   schema. The server reads `db/init/` as its own user, so a checkout made under
   `umask 077` stops this first start with "Permission denied": `chmod -R a+rX
   db/init`, remove the half-made new volume, and start again.

   ```bash
   docker compose up -d --wait db
   ```

3. **Restore** the dump. It replaces the empty database.

   ```bash
   npm run db:restore <file.dump>
   ```

   A dump taken without migration 348 and without step 1's `ALTER FUNCTION` is
   loaded into an empty database in three runs of `pg_restore`: first
   `--section=pre-data`, then that `ALTER FUNCTION` on the new database, then
   `--section=data` and `--section=post-data`.

4. **Migrate, check, then start the rest.** `npm run db:migrate` applies what the
   dump had not seen. `spatial_ref_sys` holds 8,500 rows, the row
   counts of `experiences` and `administrative_divisions` match the old
   database's, and `npm run db:migrate:status` lists nothing pending. Then
   `VACUUM (ANALYZE)` over the database, and `npm run dev`.

To go back, check out the commit before the change and start the stack: it opens
the old volume as it was left. Remove that volume only once the new database is
trusted.

## Resetting to a clean slate

To exercise setup as if freshly cloned — this **wipes the database**, including
loaded GADM and any imported regions:

```bash
docker compose down -v       # remove the postgres volume so db/init re-runs
rm -f .env .active-db        # optional: re-run the first-run prompts
npm run setup
npm run dev
npm run db:load-gadm
```
