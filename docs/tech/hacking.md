# Hacking Guide

Quick engineering guide for making safe changes in this repo.

## Local Stack

```bash
npm run db:up
npm run db:status
npm run dev
```

Services:

- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:3001`
- Postgres/PostGIS: from `.env` (`DB_*`)

## High-Value Commands

```bash
npm --prefix backend run typecheck
npm --prefix frontend run typecheck
npm --prefix frontend run lint
npm --prefix backend run lint
```

Database helpers:

```bash
npm run db:list
npm run db:use <db_name>
npm run db:mark-golden
```

Which database is active depends on who is asking:

- **The Compose services read `DB_NAME` from `.env`.** That covers the backend and the Martin
  container, with `track_regions` as the default.
- **The `db:*` scripts and standalone `npm run martin` read `.active-db` first and fall back
  to `DB_NAME`.** This is `get_active_db`, in `scripts/lib/db-env.sh` and in
  `martin/run-martin.sh`.
- **`npm run db:use <name>` writes both and restarts Martin,** so the two agree after it.
  A `.active-db` left naming a database that was dropped another way sends the scripts
  somewhere the app is not. Delete the file, or run `db:use` again.

`npm run db:mark-golden` protects the active database: `db:drop` refuses it until
`db:unmark-golden`.

`npm run db:load-gadm` reads a GeoPackage of GADM's release already on the machine first (the file
`GADM_GPKG` names, `deployment/gadm_410.gpkg`, or one in the dumps directory, each checked to be
the release: `docs/tech/gadm-mapping.md` § Source Format). Else it takes GADM's file from the
dumps directory (`DUMPS_DIR`, or `/app/data/dumps` where it is empty), downloading it there first
when it is missing, with or
without a terminal (`docs/tech/dumps.md` § GADM and UNESCO's list), then runs
the importer in the `db-loader` container (built from `db/Dockerfile`, `tools` profile),
so the host needs Docker and no Python or GDAL.

**A load goes into an empty database and checks itself.** One file is one edition to the
loader, whatever part of it was read, and every reader of the divisions reads one tree, so
`cmd_load_gadm` (`scripts/db-cli.sh`) refuses a database whose `administrative_divisions`
already holds rows before it starts; `npm run db:create` makes an empty one. It ends with `verify_gadm_load`, which
reads the counts `db:status` prints and exits non-zero, saying what went wrong:
- no table, or no divisions: the schema was never applied, or the loader read nothing;
- divisions without a geometry: the parent merge, `db/precalculate-geometries.py`, did not
  finish, and the first few are named. A leaf the load report names as having no ground left is
  counted apart and is no failure;
- implausibly few for a full load. GADM 4.1 gives 400 170 divisions under 263 country units,
  so fewer than 300 000 or fewer than 250 roots is not the whole file.

**How much memory the load takes.** Over GADM 4.1 the cleaning of the leaves holds 3.1 GB in the
database, and no setting lowers it. The merge after it holds all the units of a country at once, so it
grows with the number merged at once: `GEOMETRY_WORKERS`, 2 where it is not set
(`GEOMETRY_WORKERS=4 npm run db:load-gadm`). Two held 2.6 GB, and eight passed 4 GB.

**A sample loads one continent:** `npm run db:load-gadm -- --continent Antarctica`. The
continent is one GADM's own `CONTINENT` column names, in any case
(`db/gadm_sample.py`), and the loader refuses a name the file does not hold, listing the
ones it does. A sample is for a dev loop or a cheap lane that needs a real-shaped
database, never for the nightly lane, which loads the whole file. It goes into an empty
database (`npm run db:create`), like any load. A sample says
so on the database itself, as a comment (`COMMENT ON DATABASE … IS 'GADM sample: …'`),
which a dump carries. `db:status` prints it under the division count, so a sample is
never read as the world, and a full load clears it. GADM 4.1's continents by size:
Antarctica 8 rows, Australia 568, Oceania 5 935, South America 11 649,
North America 14 573, Africa 56 835, Europe 106 252, Asia 160 688 (356 508 in all).
Antarctica, the smallest, loads in 97 s on the isolated test stack (196 s with the
loader image's first build); most of that is simplifying its eight large shapes,
since a sample pays the full load's per-geometry steps for each row it keeps.

## Where Things Live

- API routes: `backend/src/routes/*`
- Core world-view/region logic: `backend/src/controllers/worldView/*`
- Experience controllers: `backend/src/controllers/experience/` (query, visit, location, treasure + curation)
- Sync shared utils: `backend/src/services/sync/wikidataUtils.ts` (SPARQL), `backend/src/services/sync/experienceUpsert.ts` (the object upsert and its membership), `backend/src/services/sync/syncUtils.ts` (single-location write, sync log)
- Frontend map/navigation shell: `frontend/src/components/MainDisplay.tsx`
- Frontend shared utils: `frontend/src/utils/` (kindColors, dateFormat, imageUrl, coordinateParser, mapUtils)
- The region's list and the open place: `frontend/src/components/ExperienceList/*`, `frontend/src/components/place/*`
- World View editor: `frontend/src/components/WorldViewEditor/*`

## Common Change Patterns

### Add or change API fields

1. Update backend query/controller.
2. Update frontend API type in `frontend/src/api/*`.
3. Update consuming component hooks/UI.
4. Run `typecheck` for both packages.

### Add a new source, and the kind it fills

1. Seed the source in `experience_sources`, naming the kind it fills: `kind_id` is `NOT NULL`, so pick a row of `experience_kinds` or seed a new kind first — migration 046 refuses a source row that names no kind.
2. Implement sync service under `backend/src/services/sync/`. Reuse shared utilities:
   - `wikidataUtils.ts` for SPARQL queries (if Wikidata-sourced)
   - `experienceUpsert.ts` for `upsertExperienceRecord()` (re-exported from `syncUtils.ts`), which writes the place and its record, its coordinate included; `syncUtils.ts` for `createSyncLog()`/`updateSyncLog()`
3. Wire sync controller/admin route behavior.
4. Confirm the kind appears via `/api/experiences/kinds`, and the source in the admin panel's Sources tab.

### Map/UI behavior regressions

1. Check request payloads in browser network tab.
2. Verify backend response shape first.
3. Check frontend feature flags/role gates (`useAuth`, curator checks).

## Guardrails

- Do not hand-edit generated/simplified geometry columns in SQL; rely on triggers.
- Preserve manual curation invariants:
  - `manual` assignments must survive re-sync/re-assignment.
  - `curated_fields` must prevent overwrite from sync upserts.
- Use `memberRowId` where region members may be duplicated via custom geometry splits.
