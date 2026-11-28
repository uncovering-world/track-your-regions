# The shape writers measured (R14-14, R14-15, round 14)

Every writer the round gives the shapes, run on the real layer at the record slot, its batches driven the way the
application drives them. The machine: the measuring machine, under the heavy lock, one container (`v14writers-pg`) on a copy
of the tile lane's volume (GADM 4.1's layer, the canon's stand-in release, the view of record), `postgis/postgis:18-3.7`
by digest, `--network none`, no published port. **Slot: `--memory 5g --memory-swap 5g --cpus 6`**, writer profile
(shared_buffers 512MB, work_mem 64MB, jit off). Peak anon is the container cgroup's anonymous memory sampled every
0.4 s (page cache and shared buffers excluded; the cgroup's own `memory.peak` counts the page cache and sits at the
limit on any long read). Commands: `run/writers.sh <step>`; logs: `run/out/` (`wr-steps.log`, `wr-batches.log`,
`wr-mem-<step>.log`). The first measure ran on `v14-WRITERS` (container `v14writers-pg`); the second, with the fine
rung, on `v14-WRITERS2` (every area merged, container `v14writers2-pg`, volume `v14writers2-data`, the same slot,
`v14-WRITERS2/run/`).

## Table of record

| writer | driver (one transaction a call) | batches | wall, first / with fine | peak anon, first / with fine | result with fine |
|---|---|---|---|---|---|
| `outline_parent_units(1)` | `canonLoad.ts`, called until 0 | 35 | 342 / 325 s | 942 / 1,119 MiB | 43,681 parent outlines |
| `draw_divisions(1)` | `canonLoad.ts`, called until 0 | 64 | 1,910 / 2,837 s | 1,085 / 1,055 MiB | 400,169 shapes; vertices: outline 291.95M, fine 60.80M, medium 12.31M, coarse 2.82M, overview 2.36M |
| `build_canon_shapes(release)` | dump worker, one call | 1 | 630 / 777 s | 2,176 / 2,271 MiB | 329 shapes, 99 hulls, 0 hull failures |
| `compute_region_outlines`, the view below its roots | `computationRun.ts`, one set a transaction, deepest first | 25 sets | 605 / 776 s | 1,808 / 1,488 MiB (worst set) | worst sets 100045 (1,488 MiB) and 100007 (1,411 MiB, 107 s) |
| `compute_region_outlines`, the 7 roots | `computationRun.ts`, one region a transaction | 7 | 541 / 698 s | 2,889 / 2,853 MiB | 7 outlines (1.06M to 8.58M vertices), the set drawn once at the last commit |

The fine rung (100 m) adds one coverage simplification of every outline: `draw_divisions` takes half as long again
(1,910 to 2,837 s); every peak stays within the slot, at most 2,853 MiB (the roots). The walls of the second measure
were taken on a shared box (load 5 to 6 while `canon` and `view` ran, other agents' containers beside it), so the
other walls' rises are partly the box's.

The roots one by one in the first measure (peak anon; with the fine rung within 30 MiB of each, the largest
North America 2,526 MiB and South America with the draw 2,853 MiB): Africa 649 MiB (14 s), Antarctica 204 MiB (2 s), Asia 1,866 MiB (50 s), Europe
2,357 MiB (64 s), North America 2,526 MiB (71 s), Oceania 716 MiB (15 s), South America with the roots' draw
2,889 MiB (324 s, of which the draw of the seven continents' set, banded, is about 295 s).

## What the measure found and the model now does

The view's roots did not fit the slot at first: every attempt was killed at 5 GiB (and at 14 GiB, for comparison).
Three causes, each fixed in `model.sql` and measured again:

1. **The outline of a continent was one overlay of every part** (`region_ground_geom`). Now parts over the vertex
   budget (`window_vertices()`) are unioned in longitude bands, a part a cut crosses split once, and the bands joined
   by `ST_CoverageUnion`, which matches edges along the cuts (Europe, 8.0M vertices, five bands: 64 s, 2.4 GiB).
   Unioning each band on a 1e-9 grid made GEOS refuse the bands as one coverage (North America and Europe fell back to
   an overlay); the split-once cut keeps both sides' points identical and needs no grid.
2. **All seven roots were computed in one transaction.** Now one region a transaction, and the set waits while an open
   sibling with ground lacks its outline (`region_set_owed`), so it is drawn once, after its last outline. Since R16-22
   the drawing is the worker's (`draw_region_sets()`, a set a transaction), out of every save's and outline's commit.
3. **`validate_multipolygon` ran `ST_MakeValid` (linework) on every shape**, valid or not: projecting Asia took 81 s
   and the draw of six continents over 14 GiB. A projected continent has two or three polygons a float rounding made
   touch themselves (Europe: 2 of 25,868 polygons, 2.38M vertices). Now a valid shape passes as it is and an invalid
   one is repaired a polygon at a time by the structure method: Europe's projection 4.7 GiB by linework per polygon,
   0.8 GiB by structure. The backend's glibc keeps what GEOS freed (6.2 GiB stayed after the statement that took it),
   so a cost paid once in a transaction stays charged to the slot for the rest of the session.

## Tiles on the drawn layer

`run/wr-tiles.sql`: the lane's 392 jobs, one discarded call and twelve timed in one session (measurement profile,
the same slot), 65.6 s, peak anon 29 MiB.

| group | function | tiles | p50 / p95 / max of the medians | worst call | later six over first six | raw KB p95 / max |
|---|---|---|---|---|---|---|
| main | tile_canon_regions | 63 | 3.3 / 18.8 / 35.3 ms | 36.1 ms | 1.06 | 84.1 / 121.3 |
| main | tile_divisions | 63 | 2.5 / 9.5 / 14.2 ms | 14.3 ms | 1.10 | 14.9 / 33.4 |
| main | tile_view_regions | 63 | 2.9 / 6.8 / 12.2 ms | 12.5 ms | 1.09 | 6.0 / 16.3 |
| walk | tile_canon_regions | 25 | 9.4 / 31.2 / 32.7 ms | 33.2 ms | 1.04 | 69.4 / 121.3 |
| walk | tile_divisions | 71 | 0.3 / 82.5 / 92.5 ms | 93.4 ms | 1.29 | 6.5 / 12.1 |
| walk | tile_view_regions | 79 | 1.0 / 84.0 / 92.4 ms | 92.9 ms | 1.05 | 7.1 / 12.2 |
| dense | tile_divisions | 14 | 3.5 / 72.0 / 72.9 ms | 73.6 ms | 1.01 | 37.3 / 38.9 |
| dense | tile_view_regions | 14 | 3.8 / 71.5 / 72.3 ms | 82.3 ms | 1.00 | 40.1 / 41.5 |

Against the proposed budget (concepts.md § 2.8.11, questions.md row 155): the main page holds (p95 at most 18.8 ms,
every call at most 36.1 ms). **The walk does not**: its p95 is 82.5 to 84.0 ms against 50 ms. The slowest tiles are
zoom 9 over one country's children (9/270-273/186-187), which read the outline rung (zoom 9 and above draw the outline
unless it is over 10 MB); a rung between the medium (1 km) and the outline for zoom 9-10 is the lever, and it is left
to the builder as a finding rather than taken in this round. No tile is above the 64 KB gzip budget's raw bound of
160 KB (max 121.3 KB raw). No call's plan changes within the session (later six over first six at most 1.29, the walk's
fastest tiles at 0.3 ms).

### With the fine rung (`v14-WRITERS2`)

The merged model at first made the walk slower still: p95 285.7 ms (`tile_divisions`) and 286.0 ms
(`tile_view_regions`), every slow tile one of a walk's zoom 9 to 11. The plan showed why (`run/out/wr-diag1.out`):
the query's `WHERE t.geom IS NOT NULL` was pushed into the index scan of `shapes`, so `ST_AsMVTGeom` ran on every
shape whose box meets the tile, before the join to the parent's children threw away all but a few: a commune's
tile at zoom 11 clipped 78 shapes (11,314 blocks read, 375 ms) to draw none of another set's. The roots' outlines
the merged model draws (a continent's, up to 8.58M vertices) are such shapes. A rung does not reach this: the clip
runs on whatever rung the zoom reads. Each layer's query now joins first and clips above the join (`OFFSET 0` in
the inner query, the three tile functions and the islands layer), and the fine rung is read at zoom 9-10.

The lane's 392 jobs per zoom band, in one session under four configurations (`run/wr-zoom.sql`,
`run/out/wr-zoom.out`; median of each job's twelve calls; worst call of all):

| walk, zoom | configuration | tiles | p50 / p95 / max | worst call | raw KB p95 / max |
|---|---|---|---|---|---|
| 9-10 | outline, clip in the scan (as merged) | 36 | 0.4 / 285.7 / 292.5 ms | 306.8 ms | 6.3 / 7.7 |
| 9-10 | fine, clip in the scan | 36 | 0.4 / 261.9 / 263.7 ms | 282.0 ms | 4.2 / 5.1 |
| 9-10 | outline, clip above the join | 36 | 0.3 / 1.0 / 1.2 ms | 2.2 ms | 6.3 / 7.7 |
| 9-10 | **fine, clip above the join (the model)** | 36 | **0.3 / 0.8 / 0.9 ms** | **0.9 ms** | 4.2 / 5.1 |
| 11+ | as merged | 24 | 264.8 / 268.1 / 268.7 ms | 308.0 ms | 2.2 / 2.5 |
| 11+ | the model | 24 | 0.3 / 0.4 / 0.5 ms | 0.5 ms | 2.2 / 2.5 |
| 0-8 | as merged | 115 | 0.7 / 17.3 / 32.6 ms | 41.2 ms | 32.1 / 121.3 |
| 0-8 | the model | 115 | 0.5 / 12.8 / 23.3 ms | 25.7 ms | 32.1 / 121.3 |

The whole lane with the model (`run/out/wr-tiles-fine.out`), before (as merged, `wr-tiles-first.out`) / after:

| group | function | tiles | p95 of the medians, before / after | worst call, before / after | raw KB p95 |
|---|---|---|---|---|---|
| main | tile_canon_regions | 63 | 19.0 / 14.3 ms | 35.8 / 37.3 ms | 84.1 |
| main | tile_divisions | 63 | 9.7 / 4.0 ms | 21.5 / 11.5 ms | 14.9 |
| main | tile_view_regions | 63 | 6.5 / 3.3 ms | 17.2 / 9.1 ms | 6.0 |
| walk | tile_canon_regions | 25 | 32.8 / 22.5 ms | 35.6 / 24.9 ms | 69.4 |
| walk | tile_divisions | 71 | 285.7 / 1.3 ms | 329.2 / 3.2 ms | 5.5 |
| walk | tile_view_regions | 79 | 286.0 / 1.9 ms | 329.1 / 3.4 ms | 6.3 |
| dense | tile_divisions | 14 | 190.9 / 3.7 ms | 230.9 / 4.2 ms | 37.3 |
| dense | tile_view_regions | 14 | 194.9 / 3.8 ms | 213.1 / 4.5 ms | 40.1 |

Against the budget (p95 at most 50 ms, every call at most 100 ms as a 12-call series): **every group holds**, the
walk's zoom 9-10 at p95 0.8 ms and every call at most 0.9 ms; the slowest tiles are now the canon's main page
(0/0/0 at 28.6 ms). The clip above the join is what meets the budget; the fine rung alone takes the walk's zoom 9-10
only from 285.7 to 261.9 ms, and on top of the clip it cuts their bytes by a third (p95 6.3 to 4.2 KB) and their
time from 1.0 to 0.8 ms. Cases: geometry-873 (the ladder, the fine rung at zoom 10 and as the display fallback),
geometry-880 (the fine rung's tolerance), geometry-881 (a commune's tile reads no other unit's outline under a hashed
join); mutations WRITERS-M15 to M18, each red at its case.

## Not measured again

- The functions were split for the SQL gate after the measure (`sibling_rungs` into `_pass` and `_band`,
  `region_ground_geom` into `_parts`, `_cuts` and `_band`, `region_set_owed`): the same statements, so the same cost.
- `outline_parent_units`, `draw_divisions`, `build_canon_shapes` and the view's sets ran with the old
  `validate_multipolygon` (linework on every shape); the new one only skips work, so their figures are upper bounds.
- The cleaning windows (`clean_units`) are REL's and the builder's GEOM measures them.

The volumes `v14writers-data` and `v14writers2-data` were dropped after their measures (`writers.sh drop`);
`v13tiles-data` was only read.
