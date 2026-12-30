# Martin Vector Tile Server

This directory contains the configuration for [Martin](https://maplibre.org/martin/), a PostGIS-based vector tile server that serves MVT (Mapbox Vector Tiles) directly from the database.

The stack runs **Martin 2.1.0**: `docker-compose.yml`
pins the image by tag and digest (`ghcr.io/maplibre/martin:2.1.0@sha256:…`), and
`run-martin.sh` names the same version for a standalone install. Moving it is a
migration rather than a bump: Martin's config keys and defaults change between
versions, so a move reads the changelog against `config.yaml` and compares the tiles
the functions answer before and after.

## Why Vector Tiles?

Vector tiles dramatically improve map loading performance compared to fetching GeoJSON:

- **Smaller payloads**: Tiles are pre-clipped and simplified for each zoom level
- **Streaming**: Only visible tiles are loaded as you pan/zoom
- **Caching**: Tiles can be cached at CDN/browser level
- **GPU acceleration**: MapLibre GL renders vector tiles directly on GPU

## Performance Optimizations

The tile functions are optimized for fast response times (~0.7s per tile):

1. **Pre-computed SRID 3857 geometries** - No `ST_Transform` at query time
2. **Pre-simplified geometries** for different zoom levels:
   - `geom_overview` / `geom_overview_3857` - Zoom 0-1 (25km tolerance, parts
     under 625km² dropped)
   - `geom_simplified_coarse` / `geom_simplified_coarse_3857` - Zoom 2-3 (10km
     tolerance, parts under 100km² dropped)
   - `geom_simplified_medium` - Zoom 5-6 (1km tolerance)
   - `geom_simplified_fine` / `geom_simplified_fine_3857` - Zoom 7-8 (250 m
     tolerance)
   - `geom_simplified_low` - Zoom 4 (5km tolerance). Also the input the two cheap
     rungs are derived from, and the arm the ladder falls through to when one of
     them is NULL
3. **Spatial indexes** on the geometry columns, with two exceptions: neither
   cheap rung has one. Tile functions filter on `geom_3857 && bounds` and read every
   LOD rung only inside `ST_AsMVTGeom`, so none of the simplified columns is a
   spatial-predicate operand — the indexes on the older rungs predate that and
   are not load-bearing for tiles
4. **Automatic triggers** keep derived columns in sync

The columns, indexes and triggers behind them are defined in
`db/init/01-schema.sql`, and those of the 250 m outline in
`db/init/23-tiles.sql`. Postgres applies both when the database is created empty.
A database that already holds data gets them from its migrations and from the
domain files, which one command applies:
```bash
npm run db:migrate
```

## Running Martin

### Option 1: Docker Compose (recommended for development)

Martin is included in the main `docker-compose.yml`:

```bash
docker compose up -d
```

Martin will be available at `http://localhost:3000`.

### Option 2: Standalone (for development/debugging)

First, install Martin:

```bash
# macOS (installs the latest release: check `martin --version`)
brew install martin

# Linux / Cargo, at the version docker-compose.yml pins
cargo install martin --locked --version 2.1.0

# Or download that release's binary
# https://github.com/maplibre/martin/releases/tag/martin-v2.1.0
```

Then run with npm script or directly:

```bash
# Via npm (recommended - auto-detects active database)
npm run martin

# Or directly
./martin/run-martin.sh
```

### Option 3: Manual restart

```bash
npm run martin:restart
```

## Database Switching Integration

Martin integrates with the `npm run db:use` workflow:

- **Standalone mode** (`npm run martin`): Automatically reads the active database from `.active-db` file
- **Docker mode**: When you run `npm run db:use <name>`, the Martin container is automatically restarted to use the new database

Example:
```bash
npm run db:use my_test_db    # Switches DB and restarts Martin container
npm run martin               # Standalone: uses my_test_db automatically
```

## Tile Endpoints

### Table Sources (auto-publish is off)

`config.yaml` sets `auto_publish: { tables: false, functions: true }`, so Martin
publishes no source for any table. It used to publish one per geometry column
it found — including every LOD rung on `regions` and `administrative_divisions`,
27 sources in total — until #504 turned table auto-publication off.

**The app never used them.** Every tile the frontend requests comes from a
function source below, because the rung a tile needs depends on its zoom and a
table source cannot choose — that observation is exactly why table
auto-publication was turned off: those 27 sources were serving every column of
`experiences` (including `created_by` and `status`), unauthenticated, on a
public port, to nobody.

Check what Martin actually serves against the running server rather than trust
this doc — `functions: true` auto-discovers every compatible function in the
database, so the catalog isn't a fixed list. It currently holds the six
function sources below; a new compatible function added to the schema is
published the same way, with no edit to `config.yaml` and no restart: Martin
re-runs its discovery every ten minutes (`postgres.reload_interval`, left at its
default), publishing a new function and dropping one that is gone:

```bash
curl -s localhost:3000/catalog | jq '.tiles | keys'
```

The three `ground-*` sources beside them are files, below.

### Function Sources (dynamic queries)

| Endpoint | Parameters | Description |
|----------|------------|-------------|
| `/tile_world_view_root_regions/{z}/{x}/{y}` | `world_view_id` (required) | Root regions for a world view |
| `/tile_world_view_all_leaf_regions/{z}/{x}/{y}` | `world_view_id` (required) | All leaf regions (no subregions) for a world view |
| `/tile_region_subregions/{z}/{x}/{y}` | `parent_id` (required) | Subregions of a parent |
| `/tile_root_divisions/{z}/{x}/{y}` | - | Root divisions of the base layer |
| `/tile_division_subdivisions/{z}/{x}/{y}` | `parent_id` (required) | Subdivisions of a parent division |
| `/tile_region_islands/{z}/{x}/{y}` | `world_view_id` (required), `parent_id` (optional) | Real island boundaries for archipelagos |

**Required** means the function answers a request that omits the parameter with
an empty tile — HTTP 204 — rather than dropping the filter and answering with
every row it could have scoped. The same fact is written down three times: in
the function body, which enforces it; in the function's own `COMMENT`, which is
what `\df+` shows; and in the table above. `tileScopeGuards.test.ts` holds all
three to each other, this table included — a row edited here without the
function moving with it fails that test. A source that takes no parameter
(`/tile_root_divisions`) draws the same thing for every caller by
definition. Until #662 the two world-view sources were the exception: they
filtered on `p_world_view_id IS NULL OR …`, so a request naming no world view
answered with all of them at once.

**A parameter that is not an id is no scope.** Every source reads its
parameters through `query_param_int(query_params, name)`. It answers NULL for a
word, a fraction, a sign, an empty value or a number past integer's range, so a
required parameter sent that way gets the same empty tile (HTTP 204) as one
left out. An optional one, the island source's `parent_id`, narrows to nothing
when it is sent malformed rather than widening to the whole world view; sent
empty, it reads as absent (`query_param_sent`). A bare `(query_params->>'x')::integer` raised
instead, and Martin answered HTTP 500 with the database's error text on its
public port (#664, #918). `tileScopeGuards.test.ts` refuses any direct read
of `query_params` in a source, in whatever spelling, and `tileParamGuard.db.test.ts` runs the helper and all five sources on
malformed values.

### File Sources (the ground)

| Endpoint | File | Description |
|----------|------|-------------|
| `/ground-light/{z}/{x}/{y}` | `ground/light.mbtiles` | Relief, sea depths, lakes and rivers for the light theme |
| `/ground-dark/{z}/{x}/{y}` | `ground/dark.mbtiles` | The same for the dark theme |
| `/ground-names/{z}/{x}/{y}` | `ground/names.mbtiles` | Names of seas, rivers, lakes, mountains, deserts and towns, and from zoom 5 the coasts, the lakes' edges and the rivers, as vector tiles |

The map asks for each with `?v=` and the first letters of the file's published sum (`groundTiles`,
`frontend/src/constants/atlasStyle.ts`; the build reads the sums, `sumOf` in `frontend/vite.config.ts`).
Martin lets a browser draw a tile it holds before it asks for a newer one, so with one address for every
release a returning visitor would see a map pieced together from two.

The relief is 512-pixel WebP tiles, and the names are vector tiles, both of zooms 0 to 7; MapLibre
draws the last of them larger beyond that (ADR-0315). From zoom 6 the relief holds no line, since the
water's edges and the rivers are lines of the names' file there (ADR-0346). They hold public data only: ETOPO 2022 (NOAA, CC0), Natural Earth (public domain), for some 2,000 towns Wikidata (CC0) and, for the spelling of some, OpenStreetMap (ODbL).

A relief tile is drawn with a margin, so that the light and the shores at its edge match its neighbour's. At the
180th meridian the neighbour is the other side of the world, and its land is drawn into the margin too:
without it the picture has a shore there, a line across Chukotka.

The names are made in `names/`, in the same way and by the same workflow, in a minute: `build.sh` takes
Natural Earth's outlines (`names.py`), finds the line each name lies on (`spots.mts`, by the backend's own
`nameSpots`) and writes the tiles, with the water's lines. Their release is named after the file itself, and a new one is
published only when the names differ from those in use (`names.py same`).

The towns are Natural Earth's too, and `towns.json` adds the ones a traveller knows and it leaves out: Trier, Avignon, Assisi. They are the
settlements English Wikivoyage has an article on and at least 50 projects of Wikimedia know, read off the local copy of Wikidata (`towns.sql`, `towns.py`,
by hand when wanted; `docs/tech/dumps.md`). A suburb of a greater town is left out, and so is a town already there. Each town comes from the zoom its size asks for, or the sooner one Natural Earth gives a
capital or a lone town. A port states the corner where its name lies on the water (`sea`), read off the coasts. `spellings.json` holds the names
OpenStreetMap writes otherwise ("New York" for "New York City"), since from zoom 8 the street tiles name the same
towns. A name OpenStreetMap writes in two languages at once ("Tàttari/Sassari") is left as Natural Earth has it. A tile holds a town before the map names it, from zoom 4 or 5, since a region's map marks the towns with places
(`townMarks.ts`). `spellings.py` asks for the spellings anew. It is run by hand when a town has been renamed, and no workflow runs it.

The files of the relief are 164 MB and are not in the repository, which holds how they are made, in `ground/`:

- `draw.py` draws them, and `build.sh` fetches its sources, checks them and runs it.
- `.github/workflows/ground.yml` does that when the folder changes, and a second job, which runs none
  of the folder's code, publishes the two files as a GitHub release. `name.sh` gives the release its name, from what the picture is made of.
- `ground.sha256` holds the sums of the published files. After a change of the picture the workflow
  fails until the sums it prints are committed there.
- `fetch.sh` brings the files into the `ground` volume. The `ground` service runs it before Martin
  starts, and what the volume holds already is kept. When the release cannot be reached, the map
  shows a plain ground and Martin runs on. `GROUND_URL` in `.env` names another place to fetch from:
  the address the release's name and the file's are added to.

After a pull that changes the picture: `docker compose up -d --force-recreate ground martin`.

### Example Usage

```bash
# Get a tile at zoom 3, x=4, y=2
curl http://localhost:3000/tile_root_divisions/3/4/2

# Get root regions for world view 2
curl "http://localhost:3000/tile_world_view_root_regions/3/4/2?world_view_id=2"

# Get subregions of region 15
curl "http://localhost:3000/tile_region_subregions/5/16/10?parent_id=15"
```

## Frontend Integration

The `RegionMapVT` component in the frontend uses these tiles:

```typescript
import { MARTIN_URL } from '../api';

// Build tile URL for current view
const tileUrl = `${MARTIN_URL}/tile_world_view_root_regions/{z}/{x}/{y}?world_view_id=${worldViewId}`;

// Use in MapLibre GL source
<Source type="vector" tiles={[tileUrl]} />
```

## Database Functions

The SQL functions for Martin are defined in:
- `db/init/23-tiles.sql`

These are automatically created when the database is initialized.

`npm run db:migrate` applies the file again on an existing database.

## Debugging

### Check Martin catalog

```bash
curl http://localhost:3000/catalog
```

### Check specific source info

```bash
curl http://localhost:3000/tile_world_view_root_regions
```

### View tiles in browser

Martin's web UI is off (`web_ui: disable` in `config.yaml`), so `http://localhost:3000/`
answers a line of text pointing at `/catalog`. Look at a tile in the app's own map, or
decode it with `@mapbox/vector-tile`.

## Performance Tuning

### Caching

Martin holds an in-memory tile cache keyed on the request URL, 512 MB for tiles
(`cache` in `config.yaml`), with no expiry: a tile leaves it only under size
pressure or with a restart. Each tile answer with a body carries an `ETag`, a hash
of its bytes, and a client that asks again with that `ETag` in `If-None-Match` gets
a `304`; an empty tile answers `204` with none. For production,
consider in front of it:

1. **Nginx caching**: Add a reverse proxy with cache
2. **CDN**: CloudFlare, Fastly, etc.

### Cache Invalidation

If vector tiles show stale geometries (different from GeoJSON mode):

#### 1. Force browser cache refresh

The frontend uses cache-busting parameters (`_v` and `_k`) in tile URLs.
Every write to `regions` that changes a tile bumps the world view's `tile_version`
at commit (ADR-0075). `invalidateTileCache()` from the `useNavigation` hook
re-reads the world view list and takes that version, so MapLibre reloads the
tiles the edit changed; it steps the version locally only when the list cannot
be read.

#### 2. Restart Martin (nuclear option)

Replacing a tile function (`CREATE OR REPLACE`, when `db/init/23-tiles.sql` is
re-applied) does not empty the cache: measured on Martin 2.1.0, a tile already served
kept its old bytes after its function was replaced and the discovery had run again,
while a tile not yet served came from the new definition. A restart empties it.

```bash
# Via npm script
npm run martin:restart

# Or via docker-compose
docker compose restart martin
```

### Simplification

The tile functions do not simplify. Each zoom reads an outline simplified once, at
write time, by the geometry triggers. Which one is `tile_outline_tolerance()`'s answer: at most two pixels off
just before the next tile zoom replaces it (ADR-0325):

- Zoom 0-1: `geom_overview` (25km, floored at 625km², coverage-simplified)
- Zoom 2-3: `geom_simplified_coarse` (10km, floored at 100km², coverage-simplified)
- Zoom 4: `geom_simplified_low` (5km)
- Zoom 5-6: `geom_simplified_medium` (1km)
- Zoom 7-8: `geom_simplified_fine` (250 m, coverage-simplified)
- Zoom 9+: `geom_3857`, full resolution — unless the row's stored geometry
  exceeds the 10 MB display budget, which reads the 250 m rung instead

Coverage-simplified means *within a sibling set of `regions`*. Borders across two
sets, a world view's root regions, and every rendered rung of
`administrative_divisions` are still simplified per row — see ADR-0031 decision 3
for what that costs and #560 for closing it.

The two cheap rungs use `ST_SimplifyPreserveTopology` over an input whose small
parts have been dropped, not the plain Douglas-Peucker they used to (ADR-0031):
nothing PostGIS offers deletes a ring, so dropping parts is the only thing that
makes an overview rung cheap, and doing it per row rather than by coverage is
what used to pull neighbouring borders apart.

Adjust in `db/init/23-tiles.sql`, which defines the tile functions, and in
`db/init/01-schema.sql`, whose triggers fill those columns. See `docs/tech/geometry-columns.md` for why
there are two cheap rungs and why the ladder is capped by what a row weighs.
