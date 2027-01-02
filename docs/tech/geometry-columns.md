# Geometry System Reference

This document describes the geometry pipeline: columns, rules, functions, triggers, and tile serving strategy.

## Pipeline Rules

### Core Geometry Rules

1. **`geom` is sacred** — never simplify source geometry. `administrative_divisions.geom` holds GADM at full resolution and nothing writes a simplified shape back into it, and since #443 no writer of `regions.geom` coarsens what it stores either — no simplification, and nothing else that sheds or rewrites vertices. (Snapping is not that, and it is worth having the whole account here rather than a reassuring half of it, because this rule is where the compute code's comments send their reader. Where a region has child regions and the writer does not skip the step, the union path snaps those children to one another within 0.001°, which is what stops two adjacent children leaving a sliver between them; moving a vertex onto a neighbour's is not a coarsening, since it makes borders agree rather than making an outline cheaper. The step replaces the geometry collected for the union, so what it hands back has to be the whole of that geometry and not only the part it touched: it snaps the children, and it collects the region's **direct members** back out with them, untouched. Reading the children alone is what it used to do, and on a region holding both kinds the members' territory never reached the union — Andorra stored 439.3 km² of its member division's 451.1, and North America's member held 9,843,418 km² that no child of it held, because Canada's own region row had no geometry yet (#736). The collect step keeps the members apart on the region's `union_work` row and the snap reads them from there rather than from `region_members`, so the union is made of the very shapes the collect step gathered. Snapping aligns borders; it does not decide which inputs the union is made of.

   Whether it runs at all is a caller's choice on both writers — the SSE stream and the bulk core — and one they make the same way: `skipSnapping`, absent meaning *snap*. One Zod schema, `computeGeometryQuerySchema`, is mounted on `/compute-geometries`, and on `/geometry/compute-stream` through `computeSSEQuerySchema`, which takes it less the bulk endpoint's `force` and adds the stream's token, rather than one written per endpoint, and `computeRegionGeometryCore`'s own signature carries the same default, so an absent instruction means the same thing in process as it does over HTTP — it used to mean the opposite there, which was the one place this rule was decided twice. The bulk endpoint read the parameter off a query nothing validated until #736, so nothing supplied the default. Both UI paths pass "skip" explicitly — the editor's checkbox defaults to on — and a direct API call that names nothing gets the borders cleaned. An ordinary leaf assembled from divisions has no children to snap and never reaches the step.) The union path used to end its hole/sliver cleaning step with `ST_SimplifyPreserveTopology(geom, 0.0001)` — roughly 11 m at the equator — while the single-division fast path and the two smaller union writers (`recomputeRegionGeometry`, the reset-to-GADM handler) simplified not at all; the pass was removed rather than spread, because 11 m of error at the source is inherited by `geom_3857` and every `geom_simplified_*` column and can never be recovered there, and what it bought was storage — 2–25 % over the six largest union regions, 10 % over Ukraine's. It is not a light touch on every shape: on a fragmented coastline it discards far more, taking Thailand's 194,059-point union down to 87,335. **No departure is left** ([ADR-0123](../decisions/0123-a-regions-union-is-made-of-full-resolution-inputs-and-bounded-where-it-runs.md), #459). A union is made of full-resolution inputs, however many points they hold. The statement bound that once made the union path pre-simplify inputs above 300,000 points at 0.005° (~500 m) is now set per runtime instead, in `GEOMETRY_STATEMENT_TIMEOUT_MS` (`controllers/worldView/geometryTimeouts.ts`):
   - **30 minutes in the dump worker,** which runs a world view's computation (ADR-0122). That is three times the slowest union measured on 2026-10-18: Canada 3 min 18 s, Asia 6 min 15 s, Europe 9 min 42 s, at 3.9 to 4.8 million points each.
   - **5 minutes for the editor's single-region stream,** a request the backend answers.

   A statement that outruns its bound is loud. In the worker, the region's geometry is cleared, so no outline older than its members stands for it, and the run's end line counts an error, not a skip (`clearedOnTimeout` in `geometryComputeSingle.ts`). Every region above it in the run is cleared and counted the same way, never unioned, since its union would lack the child's territory (`computeOneGroup` in `computationRun.ts`). A stop of the worker cancels the statement in flight in the database instead of waiting out the bound, and writes nothing. In the stream, the region's geometry is not written, though children its pre-step computed stay, and the error names the world view's computation as the way to compute the region.

   The union's time grows with the region, and the bound is what a region that grows too large for it meets. The full-resolution inputs of the three continents still without geometry on the development database on 2026-10-18 hold between 3.9 and 4.8 million points. Their unions keep GADM's own gaps between neighbouring divisions, 4,465 holes in Europe, which the hole and sliver cleaning handles as it does for every union region.

   **The union's geometry stays in the database from the collect to the write** (`controllers/worldView/unionWork.ts`). Each step of the union path — the collect, the snap, the union and the cleaning — reads and rewrites the region's row of `union_work`, a temporary table of the connection, and answers Node only counts; the writer stores the row into `regions.geom` with its own statement and then drops the table, since a temporary table is never vacuumed and would otherwise keep every dead version it held. A step that handed its geometry back to Node, to be bound into the next statement, received it as hex text, and North America's collected inputs passed the longest string V8 can hold (0x1fffffe8 characters) on 2026-10-18 inside the driver's protocol parser, where no handler can catch it: the dump worker died with every build it was running. Full-resolution inputs are what that rule asks for, so the geometry no longer crosses.

   See `world-views.md` § Geometry Computation.
2. **Always validate** — every geometry write uses `validate_multipolygon()` for canonical validation.
3. **Type consistency** — always MultiPolygon via `ST_Multi()`.
4. **SRID discipline** — store 4326, compute in appropriate SRID, render 3857.
5. **Derivation chain** — derive from source, not from derived.
6. **Computation order** — bottom-up for hierarchies.
7. **Simplify last** — only in derived columns.
8. **Triggers idempotent and deterministic** — same input = same output.
9. **NULL vs empty geometry** — `validate_multipolygon()` returns NULL for empty.
10. **Antimeridian** — never assume [-180, 180].
11. **Operation cost awareness** — pre-compute expensive ops.

### Coastline & Island Rules

12. **Never drop small islands entirely** — minimum vertex floor (>=4 vertices per polygon); if simplified polygon degenerates, keep unsimplified. **Narrowed by ADR-0031 for the two cheap rungs**: `geom_overview` and `geom_simplified_coarse` drop the parts below their own scale (the tolerance squared) and keep the largest part unconditionally, so a region that *is* an archipelago never simplifies to nothing. The rungs at 5 km and finer, and everything at zoom 5 and beyond, keep every part. This is the rule that made the ladder expensive: no simplification deletes a ring, so preserving every ring put a floor of half a million vertices under the mirror's leaves that no tolerance could get under.
13. **Use Visvalingam-Whyatt for coastlines** — area-based elimination preserves coastal shape character better than Douglas-Peucker's distance-based one. **Narrowed by ADR-0036 to its topology-preserving form**: the call is `ST_CoverageSimplify`, which GEOS implements with `TPVWSimplifier`, and never `ST_SimplifyVW`. Plain VW moves each ring on its own, so the simplified outline crosses itself and two parts that were disjoint come to overlap — and rule 2's `ST_MakeValid` then resolves each overlap the only way it can, by carving it out as an interior ring. That is why the rung the map serves drew 66 holes over north-eastern Thailand where the data has 8, and why it dropped 436 of Asia's 26,151 pieces against rule 12 (#685). A row's parts are disjoint polygons — a coverage by construction — so the pass applies to one row the way rule 15 applies it to a sibling set.
14. **Coverage-aware simplification for GADM siblings** — `ST_CoverageSimplify` for GADM import ensures gap-free borders between adjacent divisions (`simplify_coverage_siblings()`).
15. **Coverage-aware simplification for region siblings** — `simplify_coverage_regions()` runs `ST_CoverageSimplify` on sibling regions (same parent) to eliminate slivers between adjacent regions at simplified zoom levels. Called automatically after geometry computation. **All five derived rungs go through it**, the two cheap ones included (ADR-0031): they were per-row Douglas-Peucker until then, which is why the world map drew Scandinavia as shards and put white cracks between neighbours. What it makes gap-free is a border *inside* one sibling set. Three kinds of border are outside it, and ADR-0031 decision 3 measures what each costs: **across two sibling sets** (`tile_world_view_all_leaf_regions` draws every set of a world view on one layer, so a border between leaves with different parents spans two runs — about 1.4 km apart on the Grand Est / Rheinland-Pfalz border, 0.15 of a pixel at zoom 3), **a world view's root regions** (the pass is keyed on a parent id and they have none), and **every rendered rung of `administrative_divisions`** (its own pass runs on the 4326 columns instead). All three predate this change and belong to #560. Per-row simplification is what a row outside a sibling set falls back to.
16. **Area-proportional tolerance** — small islands got gentler simplification scaled to their bounding box. **Retired by ADR-0036.** Its only implementation was `simplify_for_zoom()`'s second stage, which retried at a tenth of the largest part's envelope width when the first stage came back empty — and it existed because plain `ST_SimplifyVW` could annihilate a part below its tolerance. Coverage simplification does not, so there is nothing left to retry at a gentler tolerance; `renderedRungTopology.test.ts` fails if the stage comes back. What still protects a small island is rule 12's vertex floor and, at the two cheap rungs, `drop_small_parts()` keeping the largest part unconditionally.

### Hull Rules

17. **Single flag: `uses_hull`** — controls hull display in tile functions, simplified column derivation, and island tile source filtering. Auto-detected on INSERT only, preserved across geometry recomputation (invalidate→recompute cycles don't reset it). Manually editable.
18. **Hull is for overview, real geometry for detail** — hull provides territorial extent at z0-8; real coastlines at z9+.
19. **Simplified columns derive from hull when `uses_hull = true`** — `COALESCE(hull_geom_3857, geom_3857)` for z0-8 overview. Because the flag *chooses* the input, changing it alone rebuilds the derived rungs: `trg_regions_geom_3857` and `trg_regions_geom_fine` test `uses_hull` for a change beside `geom` and `hull_geom`. The invalidation is the database's rather than a caller's, for ADR-0035's reason — `updateRegion` writes the flag by itself, and a writer that has to remember is a writer that will forget.
20. **Real geometry must be accessible at all zoom levels** — the island tile source serves real coastlines with zoom-appropriate simplification (pre-computed `geom_simplified_*_real` columns).
21. **Auto-detection with three criteria** — see `should_use_hull()` function.
22. **Post-batch refresh** — `refresh_uses_hull_flags()` re-checks after all siblings are computed.
23. **Hull generation should auto-trigger** — when `uses_hull` is detected and geometry is available, auto-generate hull.
24. **Hull is never the only geometry at high zoom** — tile functions serve `geom_3857` (not `hull_geom_3857`) at z9+.

---

## Who writes `regions`

The table's writers are a closed list (ADR-0069 applied to regions, #1073), which the backend lint holds (`REGION_WRITE_RULES` in `backend/eslint.config.mjs`, with rows in `backend/src/db/catalogueWriteLint.test.ts`). An `INSERT INTO`, `UPDATE` or `DELETE FROM regions` anywhere else fails `lint:backend`. A delete is on the list because it changes a parent's union and its tiles.

A region's period columns (`from_*`, `until_*`, but for the generated `from_first` and `until_last`) and `ended` have one writer of their own, `setRegionPeriod`, since a closing records its change and asks where each place put in the region by hand goes: the backend lint refuses those columns in any other writer of `regions`, the geometry computations among them (`REGION_PERIOD_WRITE_RULES`, with rows in the same spec).

- **`backend/src/db/regionWriter.ts`** — every write that is not a geometry computation, as a named function taking the caller's connection: the World View Editor's create, edit, reparent and delete; a region's period and its closing, which `setRegionPeriod` alone writes (#2891); its drawn outline; the find-or-create of a subregion, which the import's tree insert uses too; the import review's rename, reparent, merge, remove, dismiss, prune, smart flatten, added child, coverage region and undo; and `invalidateRegionGeometry`, the structural clearing.
- **The geometry computations**, each writing the outline its own pipeline made, in the statement the pipeline's tolerance and member guards read: `controllers/worldView/geometryCompute.ts` (reset, the focus refresh, `recomputeRegionGeometry`), `geometryComputeSSE.ts`, `geometryComputeSingle.ts` and `computeSingleMemberFastPath.ts`. Each runs only on an admin's explicit action (#1658): a world view's computation in the dump worker, which takes it from its ledger (`computationRun.ts`, [ADR-0122](../decisions/0122-a-world-views-geometry-computation-runs-in-the-dump-worker-beside-its-builds.md)), and one region's in the backend, over the editor's stream or a reset. The backend lint refuses an import of the world view's run, the region pipeline or `recomputeRegionGeometry` from anywhere else (`GEOMETRY_COMPUTE_IMPORTS` in `backend/eslint.config.mjs`).
- **The hull generator** (`services/hull/generator.ts`), which stores the hull it made.
- **The seed** (`db/seed/`).

**Every write runs in a transaction (#689).** Each writer function takes a `RegionTx`, which only `beginRegionTransaction(client)` (for a handler that runs its own transaction) and `inRegionTransaction(work)` produce, after `BEGIN` has run on that connection, so a write outside one does not compile. A handler's statements then commit together or not at all:

- a reparent never lands without the invalidation of both parents;
- a delete, a flatten or an expand never leaves the children or members it moved moved;
- the ticks on a deleted region move in the same transaction, read under the region's lock (`tickedRegions`, #2653).

Where a handler decides on what it read of a region, it reads it with `lockRegion` (`SELECT … FOR UPDATE`). A handler that moves or deletes a branch reads it with `lockSubtree`, and then acts on exactly the ids it locked: a branch read in one statement and deleted by walking it again in another can lose a region moved out in between, with its members deleted and the region itself kept. The walk runs before the locks are granted, so `lockSubtree` walks again once they are, until two walks agree; locked, no row can be moved or deleted, and no region moved under one, until the commit. Smart flatten reads its branch before auto-matching, outside the transaction, and refuses with 409 when the branch it locks is no longer that set. `backend/src/db/regionWriter.db.test.ts` holds the lock, the rollback and the restore order against PostgreSQL.

**A delete takes the hand placements with it to the region that takes its place** (ADR-0219 decisions 6 and 7, #2652). Every handler that deletes regions reads them with `retireRegions` before it moves a child or a member, and passes what it returns to `deleteRegions`, which takes nothing else: `retireRegions` finds each region's S, the nearest region above it the edit keeps, writes the `region_changes` row (the act, S, the editor, and the divisions the region held as `division_ids`), compares the region's bricks with S's (`regions_hold_same_bricks()`) and takes the place keys of the records placed in it by hand; `deleteRegions` moves each manual row to S, plainly or asked about, before the delete. A region with a hand placement and no S, a root no edit hands its land to, refuses the edit with 409 before any write. `saveDrawnOutline` asks about the hand placements on a region that holds no division. `experiences.md` § Region assignment has the rule; `backend/src/db/handPlacement.db.test.ts` holds it against PostgreSQL.

**Which region of another view holds a region is read by bricks, and never stored but on a hand placement's own row** (`listed_region_ids`, `experiences.md` § A hand placement moves with its region) (ADR-0219 decision 4, #2652, #2653). `region_brick_shares()`, `regions_holding()` and `covering_regions()` (`db/init/11-hand-placement.sql`) take a set of regions and one world view and answer for each region given, so a reader asks every region it needs in one call: a traveller's visited state reads the covers of all of their ticks on other views at once (`regionVisitStates`, `experiences.md` § How a region reads visited). `regions_hold_same_bricks()` compares two regions: whether each holds the other's bricks. A division nested under another the holder holds whole is read once through the brick's path (the `shadowed` step of `region_brick_shares()`), not by a search of every path for every division.

**A region closed as an entity keeps its ground in its parent's outline** (#2891). A closed region is drawn on no tile of today (the three region tile functions leave out `ended`), but a parent's union still collects every child with geometry, the closed one among them. Its ground would otherwise read as a hole in Azerbaijan's parent until an editor gives Artsakh's land to a region of today. That is the one place the build departs from the target model, and it ends when a release brings its correspondence (#587) or the editor gives the ground.

What a write changes on a tile is not the writer's to track: the table bumps the world view's tile version (§ Tile cache busting).

## `regions` table geometry columns

### Source geometries (SRID 4326 — WGS84 lat/lon)

| Column | Type | Description |
|--------|------|-------------|
| `geom` | MultiPolygon | **Primary geometry**. Computed by merging member division geometries, with small holes and slivers removed on the union path and no coarsening applied to its inputs or its result on any path. Rule 1 has the whole of it, the snapping step included. **This is what a writer stores from now on, not what the table holds**: #443 came with no backfill, so a row computed before it still carries the 0.0001° pass until its geometry is next computed, and nothing in the row says which. The authoritative shape: every simplified column derives from it. |
| `hull_geom` | MultiPolygon | **Concave hull** generated for hull regions. Provides territorial extent for scattered island groups. |
| `hull_params` | JSONB | Parameters used to generate the hull (buffer, concavity, simplify tolerance). |
| `anchor_point` | Point | Label anchor point. Auto-computed by `update_region_focus_data()` trigger. |
| `focus_bbox` | double precision[4] | `[west, south, east, north]` for `smartFitBounds()`, never for a raw `fitBounds()` — a `west > east` box, which says antimeridian crossing, is what that call cannot frame (#666). |
| `land_bbox` | double precision[4] | The box of the region's main land, which a traveller's map opens it on in place of `focus_bbox` (`openingBox`, `frontend/src/utils/mapUtils.ts`): Tokyo's furthest islands lie 700 km off. Null where the whole is the frame: the main land is under nine tenths of the land, or brings the frame less than a quarter closer, or the region crosses the antimeridian (`main_land_box()`, `db/init/29-region-land.sql`). Editors and every rule about the antimeridian read `focus_bbox`. |

### Derived 3857 geometries (SRID 3857 — Web Mercator)

Auto-maintained by the `trg_regions_geom_3857` trigger whenever source geometries change, when `uses_hull` changes — the flag chooses which source the rungs are made of (rule 19), and `updateRegion` writes it on its own — or when `geom_simplified_low` is written directly, which `simplify_coverage_regions()` does.

| Column | Type | Derived from | Description |
|--------|------|-------------|-------------|
| `geom_3857` | MultiPolygon | `geom` | Full-resolution in Web Mercator for MVT generation. |
| `hull_geom_3857` | MultiPolygon | `hull_geom` | Full-resolution hull in Web Mercator. |
| `geom_overview` | MultiPolygon | `geom_simplified_low` | **Zoom 0-1**. 25km tolerance, coverage-aware, parts under 625km² dropped (ADR-0031, ADR-0326). |
| `geom_simplified_coarse` | MultiPolygon | `geom_simplified_low` | **Zoom 2-3**. 10km tolerance, coverage-aware, parts under 100km² dropped (ADR-0031). |
| `geom_simplified_low` | MultiPolygon | `COALESCE(hull_geom_3857, geom_3857)` when `uses_hull`, else `geom_3857` | **Zoom 4**. 5km tolerance. Also the arm the ladder falls through to at zoom 0-3 when a cheap rung is NULL, and the input both cheap rungs derive from. |
| `geom_simplified_medium` | MultiPolygon | Same logic | **Zoom 5-6**. Simplified with 1km tolerance. |
| `geom_simplified_fine` | MultiPolygon | Same logic | **Zoom 7-8**, and what an over-budget row draws from at zoom 9+. 250 m tolerance, coverage-aware. Made by `trg_regions_geom_fine` (`db/init/23-tiles.sql`), not by the trigger that makes the others. |
| `geom_simplified_low_real` | MultiPolygon | `geom_3857` (always real, never hull) | **Island tile source zoom 0-4**. Real coastlines simplified. |
| `geom_simplified_medium_real` | MultiPolygon | `geom_3857` (always real, never hull) | **Island tile source zoom 5-6**. Real coastlines simplified. |
| `geom_simplified_fine_real` | MultiPolygon | `geom_3857`, on a hull region only | **Island tile source zoom 7-8**, and what an over-budget row draws from at zoom 9+. NULL on every other region, whose `geom_simplified_fine` is its coasts already. |

> Note: Despite lacking `_3857` in the name, all simplified columns are stored in SRID 3857.

### Which outline a zoom is drawn from

**An outline is served only while it is at most two pixels off just before the next tile zoom replaces it**
(ADR-0325). A tile of zoom z is drawn until the map reaches zoom z + 1, so that is where the error is counted,
and where a change of the map is looked at: just below map zoom 1, 2, 3 and so on, never at the zoom itself.
`tile_outline_tolerance(z)` in `db/init/23-tiles.sql` is the rule, and every tile function asks it which
outline is fine enough; `backend/src/db/tileOutline.db.test.ts` holds them to it.

```
Zoom 0-1:  geom_overview           (25 km)
Zoom 2-3:  geom_simplified_coarse  (10 km)
Zoom 4:    geom_simplified_low     (5 km)
Zoom 5-6:  geom_simplified_medium  (1 km)
Zoom 7-8:  geom_simplified_fine    (250 m)
Zoom 9+:   geom_3857, unless the row exceeds the display budget of 10 MB, which
           serves geom_simplified_fine instead (ADR-0031, decision 5)
```

**No tile draws an edge on the 180th meridian.** A region on both sides of it is stored cut there, and the
cut's edge is no border. In the tiles of the first and the last column every tile function passes its outline
through `tile_past_the_meridian()`, which carries the land past the cut into the tile's margin, where the map
draws nothing. The provider's cut stands up to 233 m short of the meridian, so an edge within 250 m of it
counts as the cut, and so do the last 250 m of a coast that meets it, as Taveuni's does. The cut has steps of
its own that lean as a coast does, so the lean cannot tell the two apart. `backend/src/db/tilePastTheMeridian.db.test.ts` holds the tile functions to it.

**Land that reaches a pole is two rows of its tile.** The flat map ends at 85.05°, and on the globe MapLibre carries
a fill from the tile's own edge there to the pole. In the first and the last row of tiles `tile_shapes()` therefore
ends the land on that edge and marks it `at_pole`, and gives its border beside it as a line without the edge. Land
that went on into the margin was carried to the pole from both sides of the edge, and Antarctica had a disc and a
ring on its pole. So a layer that fills a region reads `LAND`, and one that draws its border reads `BORDER`
(`CountedRegions.tsx`): without them a fill would close the line into a shape, and a line would follow the edge.

A row whose 250 m outline is not computed is drawn from the 1 km one. One place is over the limit: from zoom 9
on, a row over the display budget, which is the continents and the heaviest countries and provinces, such as
the United Kingdom, Canada and Chile. 250 m is 3.3 pixels just before zoom 10, and twice that a zoom later.

#### Why the two cheap rungs exist, and why there are two of them

Tile cost is proportional to what `ST_AsMVTGeom` is handed, and what it is handed
is dominated by *pieces*, not by outline detail. No simplification this pipeline
uses deletes a ring: `ST_SimplifyPreserveTopology` keeps every polygon at a
minimum of four points, which PostGIS documents, and `ST_CoverageSimplify` does
the same — measured rather than documented, which is why the catalogue check
`rung-unlike-its-source` asks the rungs at 5 km and finer whether they still hold
every piece their source has (see the function's own entry below). (Plain `ST_SimplifyVW` did delete
one — a part below its tolerance came back degenerate and the vertex floor then
dropped it, which cost Asia 436 of its 26,151 pieces at the 1 km rung against
rule 12. That was a defect, not a saving: it went with ADR-0036 and the rungs got
*cheaper*.) The
mirror's 3,594 leaves hold 117,100 pieces between them, so the 5 km rung's
773,264 vertices are mostly a floor that no tolerance can lower — 50 km of
topology-preserving simplification still leaves 576,428. That is why the rungs
between the cheapest and the full geometry were near-duplicates, and why a zoom-3
tile of that layer cost 483 ms to answer 103 kB (#551).

A cheap rung therefore has to drop parts, which is what ADR-0031 permits and rule
12 now says: below the rung's own scale, and never the largest one. Both rungs
take a single tolerance and floor their parts at its square, and each is served
only where that tolerance is within the limit (§ Which outline a zoom is drawn from).

| rung | tolerance | floor | zooms | mirror's leaves |
|------|-----------|-------|-------|-----------------|
| `geom_overview` | 25 km | 625 km² | 0-1 | 61,371 vertices, 4,500 parts |
| `geom_simplified_coarse` | 10 km | 100 km² | 2-3 | 183,052 vertices, 6,047 parts |
| `geom_simplified_low` | 5 km | — | 4 | 773,264 vertices, 117,100 parts |

Two rungs rather than one, because a single rung cannot serve both ends. Sized
for zoom 3 it makes the world tile 1,494 ms and 428 kB, against 217 ms and 158 kB
— eight times finer than zoom 0 can draw. Sized for zoom 1, where a world view
opens, it is five pixels off just before zoom 4 (ADR-0326 has the weights).

Both are coverage-simplified (rule 15). Before ADR-0031 the overview rung was
per-row Douglas-Peucker, and it drew the world map with the borders of
neighbouring regions diverging by up to twice the tolerance — white gashes
through the Baltic, Scandinavia in shards, cracks between countries across
Africa. Douglas-Peucker also annihilated 1,324 of the mirror's 3,594 leaves
outright, and the staged fallbacks that rescued them gave those rows *more*
detail than their neighbours. Dropping parts by area and simplifying the rest by
coverage replaces both behaviours: nothing is annihilated, because the largest
part is always kept.

`NULL` in either column means "not computed", and the tile functions fall through
to `geom_simplified_low` when they see it, so a row whose rungs are not computed
yet renders slowly instead of rendering nothing.

Three writers keep both current. The geometry triggers maintain them — including
on `geom_simplified_low` alone, because `simplify_coverage_regions()` writes that
column directly and nothing else in the trigger would notice. That same coverage
pass then overwrites what the trigger wrote, since only it can keep a shared
border shared. The GADM bulk import fills them in `db/init-db.py`, which runs
with the triggers disabled and hand-computes the derived columns.

None of them reaches rows that were already in the table when a column was added
or its meaning changed: a change of that kind carries a migration that recomputes
them.

For `uses_hull` regions at z0-8, the simplified columns already derive from hull geometry (via trigger), so the transition is automatic.

The island tile source separately serves real coastlines for hull regions:
```
Zoom 0-4:  geom_simplified_low_real
Zoom 5-6:  geom_simplified_medium_real
Zoom 7-8:  geom_simplified_fine_real
Zoom 9+:   geom_3857 — unless the row exceeds the 10 MB display budget, which
           serves geom_simplified_fine_real instead
```

No cheap rung here, deliberately: this layer exists to draw the small parts
`drop_small_parts()` throws away, so flooring it would empty it. The display
budget is orthogonal to that and applies as it does everywhere else — these rows
are hull regions, whose real geometry is every island they are made of.

The map asks for these tiles only where the world view has a region drawn as a hull
(`WorldView.hasHullRegions`, read again after every edit that rebuilds tiles), or where that last reading
failed. In any other every one of them is empty.

`world_view_id` is required on this source, the way `parent_id` is on
`tile_region_subregions` and `tile_division_subdivisions`: `uses_hull` is the only other thing it filters on, so a
request that named no world view answered with the islands of every hull region
in the database — drawn over whichever world view was open, above the main
source, and clickable there (#660). It answers an unscoped request with an empty
tile rather than with everything, and `tile_world_view_root_regions` and
`tile_world_view_all_leaf_regions` have answered the same way since #662. `parent_id` stays optional and narrows within the world view:
the root of a world view draws all of its hull regions, a selected region draws
its children's.

---

## `administrative_divisions` table geometry columns

### Source geometries (SRID 4326)

| Column | Type | Description |
|--------|------|-------------|
| `geom` | MultiPolygon | **Primary geometry** from GADM data. Full-resolution boundary. |
| `geom_simplified_low` | MultiPolygon | Simplified in 4326. Used for GeoJSON API responses. |
| `geom_simplified_medium` | MultiPolygon | Simplified in 4326. Used for GeoJSON API responses. |
| `anchor_point` | Point | The centre of the frame `focus_bbox` describes. Auto-computed by `update_division_focus_data()` from `geometry_focus()` (#674). |
| `focus_bbox` | double precision[4] | `[west, south, east, north]` for `smartFitBounds()`, never for a raw `fitBounds()` — a `west > east` box, which says antimeridian crossing, is what that call cannot frame (#666). Auto-computed with `anchor_point`; read by the division lists, so a click frames without downloading the geometry. |
| `geom_area_km2` | double precision | The area of `geom` in km², on the sphere. Auto-computed with the focus data by `update_division_focus_data()`, filled by the base-layer import (`db/init-db.py`) and once by migration 295; the weight of a brick when one region is compared with another (`region_bricks()`, `db/init/11-hand-placement.sql`, #2652). |

### Derived 3857 geometries (SRID 3857)

| Column | Type | Derived from | Description |
|--------|------|-------------|-------------|
| `geom_3857` | MultiPolygon | `geom` | Full-resolution in Web Mercator. |
| `geom_overview_3857` | MultiPolygon | `geom_simplified_low_3857` | **Zoom 0-1**. 25km tolerance, parts under 625km² dropped (ADR-0031, ADR-0326). |
| `geom_simplified_coarse_3857` | MultiPolygon | `geom_simplified_low_3857` | **Zoom 2-3**. 10km tolerance, parts under 100km² dropped (ADR-0031). |
| `geom_simplified_low_3857` | MultiPolygon | `geom_3857` | **Zoom 4**. 5km tolerance. Input to the two rungs above, and the arm the ladder falls through to at zoom 0-3 when one of them is NULL. |
| `geom_simplified_medium_3857` | MultiPolygon | `geom_3857` | **Zoom 5-6**. 1km tolerance. |
| `geom_simplified_fine_3857` | MultiPolygon | `geom_3857` | **Zoom 7-8**, and what an over-budget row draws from at zoom 9+. 250 m tolerance. Made by `trg_admin_div_geom_fine` (`db/init/23-tiles.sql`). |

### Render geometry selection

The zooms are those of § Which outline a zoom is drawn from, over the `_3857` twins of the same columns.

Same contract as `regions`: a NULL rung means "not computed" and falls through to
`geom_simplified_low_3857`, so a database that has not run the backfill renders
as it did before. `tile_root_divisions` and `tile_division_subdivisions` both
follow this ladder.

The display budget matters here and nowhere else. In a base layer
loaded by name, the eight roots weigh 386 MB between them and the 237 countries another 437 MB; reading those columns
is 1.9 s for the roots alone, which was the floor under every tile that touched
them at any zoom — a zoom-9 tile over Lisbon spent 2,746 ms to answer 62 bytes.
`pg_column_size()` reads the TOAST header rather than the geometry (0.4 ms for
the same 386 MB), so the ladder can ask what a row weighs for free.

Unlike `regions`, **every 3857 rung on this table is simplified per row**. This
table's coverage pass (`simplify_coverage_siblings`) works on the 4326 columns
the GeoJSON API answers with, and nothing has ever made the rendered columns
gap-free, so two neighbouring divisions can diverge by up to twice the tolerance
along a shared border. Tracked as part of #560.

---

## `region_members` table

| Column | Type | Description |
|--------|------|-------------|
| `custom_geom` | Geometry | Optional partial geometry override when a division is split across regions. |
| `custom_name` | VARCHAR(255) | Optional name override for the member. Same width as `regions.name`, which the request bound behind it has to fit — see "Field limits" in `world-views.md`. |

Effective geometry: `COALESCE(rm.custom_geom, ad.geom)` — centralized in `region_member_effective_geom` view.

---

## `region_geom_pieces` table

| Column | Type | Description |
|--------|------|-------------|
| `region_id` | INTEGER | The leaf region the piece belongs to. `ON DELETE CASCADE`, so a deleted region or world view takes its pieces with it. |
| `geom` | MultiPolygon (4326) | One piece of that leaf's `geom`, cut by `ST_Subdivide` to at most 256 vertices. GiST-indexed piece by piece. |

What placement tests a place's ground against (`point_regions()` and
`place_shape_regions_expected()` in `db/init/09-placement.sql`,
[ADR-0054](../decisions/0054-placement-reads-leaves-through-their-pieces.md), ADR-0232 decision 5). A test against a
whole geometry reads all of it, and a bounding box narrows nothing where the box spans every
longitude: Russia's parts reach both sides of the antimeridian, so the boxes of Russia and of Asia
— 7.1 million vertices — hold every point on Earth, and a point in Paris was read against both. A
piece of a hundred vertices is found by its own box. `experiences.md` § Region assignment has the
rule placement follows and what it measured. A place's coordinate, its own outline and its own
line are placed through the same pieces (ADR-0207): the leaf holding the coordinate, the share of
a line each leaf holds and of the part of an outline the leaves hold, the leaves a line's ends lie
on, and the leaf nearest ground no leaf holds, measured from the coordinate, the outline, the line
or a line's end, cut into pieces as the leaves are.

- **Leaves only.** Placement takes a non-leaf's rows from the tree, and asks a non-leaf directly
  only about a point no leaf holds. Cutting continents too would add minutes to every write of
  their unions for a pass that reaches a few hundred points.
- **Kept by the database, on every write of `geom`**, through one function,
  `cut_region_geom_pieces()`, which the trigger and migration 054's backfill both call and which
  reads the row as it stands rather than a trigger's `NEW`. Not on a change of `is_leaf`: a parent
  left without children is nulled for recompute by the handler that emptied it, and cutting its old
  outline first would be up to a minute of work thrown away inside a request. So the pieces a region
  has are always those of its current geometry, and a leaf may have none — it became a leaf without
  a geometry write, or its cut failed, which warns instead of failing the write. Placement tests
  such a leaf whole, so a missing piece costs time and never a row.
- **Never drawn.** ADR-0031 turned down storing a subdivided geometry for tiles, where the cuts
  would render as borders, and that stands: no tile function reads this table, and Martin publishes
  no table. The pieces meet their leaf to floating-point noise along the cuts, not bit for bit:
  Lazio's 106 pieces leave none of its 17 234 km² uncovered and reach 13 m² past it, and of 20 000
  random points inside Lazio none fell in no piece and none in two (measured 2026-09-10). A point
  that falls exactly on a cut is asked of the whole leaf.
- **Cost.** A write of a leaf's geometry pays for its cut, inside the writing statement and so
  inside the 300 s bound the compute paths set on it. About 0.3 s for an ordinary leaf (Lazio,
  13 902 vertices, 106 pieces); 26 s for the Far Eastern Federal District (774 745 vertices, 7 139
  pieces); 56 s for Scotland, the largest (1 575 052 vertices, 15 404 pieces), whose write took
  98 s before it. Measured on 2026-09-10 on a loaded machine (load average 4–6). A compute of every
  leaf of a world view pays it once per leaf — 11.5 minutes for the mirror's 3 594 leaves measured
  idle, 21½ when migration 054 cut them on a loaded machine, into 456 135 pieces.

---

## Database functions

### `validate_multipolygon(geom)`

Canonical validation applied at every geometry write site:
```sql
CASE
  WHEN geom IS NULL THEN NULL
  WHEN ST_IsEmpty(geom) THEN NULL
  ELSE ST_Multi(ST_CollectionExtract(ST_MakeValid(geom), 3))
END
```

### `should_use_hull(geom, parent_region_id, region_id)`

Auto-detection for `uses_hull`. Three criteria (any match = true):

| Criterion | Condition | Examples |
|-----------|-----------|----------|
| (a) Small multi-part | >= 2 parts AND < 5000 km^2 | Bermuda, Saint-Barthelemy |
| (b) Many-part with high sparsity | >= 10 parts AND area/hull ratio < 0.1 | Fiji, Indonesia |
| (c) Single small isolated | < 100 km^2 AND not touching siblings | Nauru, Jarvis Island |

Criterion (c) filters out inland enclaves like Vatican (touches Italy).

### `children_focus_arc(p_region_id)`

The smallest longitude window round a region's children's `focus_bbox`es, as an arc on
the circle: each child contributes `[start, start + span]` with the span measured the
way its box says (the short way round for a `west > east` box), and one running past 360 is folded back in as `[0, end − 360]`; sorted by start, a
running maximum of the ends finds every gap the union leaves, the gap between the last
end and the first start plus 360 closes the circle, and the window starts where the
widest gap ends. Returns `west, south, east, north, center_lng, center_lat` and
`covers_globe` — true when the children leave no gap or when the window would exceed
`near_global_deg()` (a child whose own box is global is one such window by construction);
then the caller keeps
`geometry_focus()`'s answer. `update_region_focus_data()` reads it for a near-global
parent (#673). Nothing else aggregates focus boxes.

### `refresh_uses_hull_flags(parent_region_id)`

Re-checks all children of a parent region. Called after batch geometry computation since auto-detection depends on sibling geometry existing.

### `simplify_for_zoom(geom, tolerance, min_area, smooth_iterations)`

Fills the rungs derived from full resolution, at 5 km, 1 km and 250 m:
`geom_simplified_low`, `_medium` and `_fine` on `regions`, each with its `_real`
twin, and `geom_simplified_low_3857`, `_medium_3857` and `_fine_3857` on
`administrative_divisions`.

`ST_CoverageSimplify` at the tolerance, wrapped in `validate_multipolygon()`.
The row goes through the pass as **one element**: the parts of a valid
MultiPolygon are disjoint polygons, which is what a coverage is, so they stop
colliding with each other as they are simplified. This is rule 13's algorithm —
GEOS implements the call with `TPVWSimplifier`, topology-preserving
Visvalingam-Whyatt — and it is the same call `simplify_coverage_regions()` makes
over a whole sibling set. What that function makes shared *between* two rows,
this makes consistent *within* one; neither does the other's job, and this stays
what a row outside a sibling set falls back to.

The tolerance is passed as the distance it is. `ST_SimplifyVW` reads an *area*
and was handed the square; `ST_CoverageSimplify` reads a distance and squares it
itself for the same Visvalingam-Whyatt criterion, so 1 km still means 1 km —
Asia's 1 km rung is 243,877 points against VW's 247,651.

It used to be `ST_SimplifyVW`, which is where the holes on the map came from:
1,933 interior rings across the eight root regions of the Administrative world
view at the 1 km rung, against the 610 they hold (#685, ADR-0036). Both rungs
now come back with exactly 610, for 1.1 % and 2.1 % *fewer* vertices, and with
every part kept.

`min_area` and `smooth_iterations` are passed as 0 by every caller. They stay in
the signature because narrowing it would leave the four-argument function behind
on every database that already holds it, beside the new one — the same hazard
`simplify_coverage_regions()` names about widening its own.

The two fallback stages are gone. Measured on PostGIS 3.7.0 / GEOS 3.15.1,
coverage simplification drops neither a part nor a hole — a 100 m speck 50 km
from a square and a 200 m lake inside it both survive a 5 km pass — so the retry
at a tolerance scaled to the largest part's width has nothing left to catch. That
is a measurement, not a documented guarantee, and a new image brings a new GEOS: the
catalogue check `rung-unlike-its-source` is what notices if it stops holding, and
the last resort stays — a rung that came back empty keeps the unsimplified shape
rather than nothing.

### `drop_small_parts(geom, min_part_area)`

Keeps the parts of a MultiPolygon at or above `min_part_area`, plus the largest
part unconditionally. The area is SRID 3857 area, which is the point: Web
Mercator inflates area away from the equator by the same factor it inflates
everything else on the screen, so a fixed 3857 area is a fixed number of screen
pixels. Keeping the largest part is what makes the rule safe for a region that
*is* an archipelago — Åland, the Aegean islands, Nauru — and for the e2e
fixture's single 56 × 87 km region.

### `simplify_for_overview(geom, tolerance)`

Fills both cheap rungs: `geom_overview` / `geom_overview_3857` at 25 km, and
`geom_simplified_coarse` / `geom_simplified_coarse_3857` at 10 km. Two steps, in
this order:

1. **Floor** — `drop_small_parts(geom, tolerance²)`. The parts go first because
   they are the cost: no simplification this pipeline uses deletes a ring, so a
   rung that keeps every piece cannot get under four points per piece however
   wide its tolerance.
2. **Simplify** — `ST_SimplifyPreserveTopology` at the tolerance, wrapped in
   `validate_multipolygon()`. The topology-preserving variant because what
   survived the floor is what a reader looks for, and it must not be annihilated;
   the fallback stages the Douglas-Peucker version needed are gone with it.

The floor is the tolerance squared — the area of a tolerance-sized square — so
one knob sets a rung's scale for both outlines and pieces. The two are different
kinds of number, deliberately: `ST_SimplifyPreserveTopology` takes a distance,
and the part floor takes the area a piece of that size covers on the screen.
One of the two
callers choose the tolerance; the zooms a rung is served at follow from it
(§ Which outline a zoom is drawn from).

Per-row, so it cannot keep a border shared with anything:
`simplify_coverage_regions()` runs the same reduction over a whole sibling set
and overwrites what this wrote. This is what a row outside a sibling set falls
back to — a world view's root regions, which have siblings but no parent to key
the pass on, and every row of `administrative_divisions`.

### `simplify_coverage_siblings(parent_division_id, tolerance_low, tolerance_medium)` and `simplify_coverage_countries(continent, …)`

Coverage-aware simplification using `ST_CoverageSimplify` (PostGIS 3.4+, GEOS 3.12+ — see PostGIS requirements below). Produces gap-free simplified versions of adjacent GADM divisions. Called from `precalculate-geometries.py` after computing parent geometries.

### `simplify_coverage_regions(parent_region_id, tolerance_low, tolerance_medium)`

Coverage-aware simplification for **sibling regions** (same parent). Uses `ST_CoverageSimplify` on `geom_3857` columns to produce gap-free `geom_simplified_low`, `geom_simplified_medium` and `geom_simplified_fine`, then the two cheap rungs from the low rung it has just written. Default tolerances: 5000m (low), 1000m (medium); 250m (fine) and the cheap rungs' 25000m and 10000m are constants inside the function rather than parameters, so the signature every caller passes today (the parent id alone) keeps resolving — widening it would leave an overload behind on databases that hold the three-argument version.

- Only affects non-hull regions (hull regions derive simplified from hull geometry)
- Requires >=2 siblings with geometry; returns 0 if skipped
- Called automatically after single-region compute (SSE and non-SSE endpoints)
- Called as post-pass after batch "Compute All" for each parent with >=2 children
- Overwrites the per-row trigger simplification with coverage-aware versions
- The cheap rungs run last, because writing the low rung fires the trigger that recomputes them per row, and the coverage result is the one that has to survive

---

## Triggers

| Trigger | Table | Fires on | Does |
|---------|-------|----------|------|
| `update_simplified_geometries` | `administrative_divisions` | `geom` change | Per-row simplification of 4326 simplified columns. Fallback for individual updates (batch import uses `simplify_coverage_siblings`). |
| `update_admin_div_geom_3857` | `administrative_divisions` | `geom` or simplified change | Transforms to 3857, computes 3857 simplified columns. |
| `update_region_metadata` | `regions` | `geom` change | Computes `geom_area_km2`, detects `uses_hull` on INSERT. The area goes with the geometry: a write that clears `geom` — ancestor invalidation, a member edit — or leaves it empty clears the area too, so a region with nothing on the map claims no area (#763; migration 048 repaired the rows the earlier trigger left). `uses_hull` is preserved on every UPDATE, invalidation included. |
| `update_region_focus_data` | `regions` | `geom` or `hull_geom` change | Stores `anchor_point` and `focus_bbox` from `geometry_focus()`, taking a near-global parent's box from its children instead. See [How a crossing region is told from a global one](#how-a-crossing-region-is-told-from-a-global-one). |
| `update_division_focus_data` | `administrative_divisions` | `geom` change | Stores `anchor_point` and `focus_bbox` from `geometry_focus()`. No children aggregation. Disabled during the bulk GADM load, which computes the columns in one pass (step 1b). |
| `trg_regions_geom_3857` | `regions` | `geom`, `hull_geom`, `uses_hull`, or `geom_simplified_low` change | Transforms to 3857, computes all simplified columns (hull-based and real-geom-based), including both cheap rungs. `uses_hull` is there because it *chooses* the input the rungs are made of (rule 19) and is manually editable (rule 17): `updateRegion` writes the flag on its own, and without this arm a region toggled to hull display kept rungs traced from its real outline while the island tile source switched to the hull at once. `geom_simplified_low` is there for `simplify_coverage_regions()`, which writes that column directly — without it `geom_overview` and `geom_simplified_coarse` would keep the pre-coverage shape and serve it at zoom 0-4. |
| `trg_regions_geom_fine`, `trg_admin_div_geom_fine` | `regions`, `administrative_divisions` | the outline the row is drawn by, or `uses_hull`, is written | Computes the 250 m outline (`db/init/23-tiles.sql`). Runs after the trigger that makes `geom_3857`, by name. It names its columns, so a write of anything else never reads an outline. |
| `trg_regions_land_bbox` | `regions` | `geom`, `hull_geom`, `uses_hull` or `geom_simplified_low` change | Stores `land_bbox` from the 5 km outline, which keeps every island (`db/init/29-region-land.sql`). Runs after the trigger that makes that outline, by name. |
| `trg_region_members_insert_invalidates_region` / `…_delete_…` / `…_update_…` | `region_members` | `INSERT`, `DELETE`, or an `UPDATE` of `region_id`, `division_id` or `custom_geom` (statement-level, transition tables) | Clears the stored geometry of each region whose union the statement changed, the hand-drawn ones excepted; that clearing is a `geom` write, so `invalidate_parent_region_geometry` takes it to the ancestors (ADR-0068, #718). A renamed part clears nothing. |
| `trg_regions_geom_pieces` / `trg_regions_geom_insert_pieces` | `regions` | `geom` change, or `INSERT` with a geometry | Replaces the region's rows in `region_geom_pieces` with the cut of its current geometry when it is a leaf (`cut_region_geom_pieces()`); a cut that fails leaves none and warns. Not on `is_leaf`, deliberately — see [the table](#region_geom_pieces-table). |
| `trg_regions_tile_version_rows` / `…_geometry` / `…_fine` / `…_attributes` | `regions` | `INSERT` or `DELETE`; an `UPDATE` that sets a geometry column; an `UPDATE` of a drawn attribute whose value differs (deferred to the commit) | Bumps the world view's `tile_version` once per transaction (`bump_region_tile_version()`, ADR-0075). See [Tile cache busting](#tile-cache-busting). |
| `trg_regions_made_mark` / `trg_regions_changed_mark` / `trg_regions_gone_mark` | `regions` | `INSERT`; an `UPDATE` in which an outline, a `parent_region_id` or a `world_view_id` is another than before; `DELETE` (statement-level, transition tables) | Adds one row for each world view to `region_change_marks`: its places are placed again once its outlines stand (ADR-0323). A write of derived columns alone, a name or a colour adds none. An outline the statement did not write is told by its stored value (`pg_column_toast_chunk_id`) and not read. |

**What a geometry change is.** `trg_regions_geom_invalidates_parent`, `trg_regions_geom_pieces` and
`regions_changed_mark()` act on an `UPDATE` whose geometry appeared, went, or is no longer `public.ST_OrderingEquals` to the
old one: the same coordinates in the same order and the same SRID, exact rather than a bounding-box
test, so a collinear redraw is a change and a write of the geometry the row holds is not.
`crowding_follows_place_change` tests `experiences.pin` the same way. The condition names its
function with its schema so that a dump restores whole (#2652): `pg_dump` prints `IS DISTINCT FROM`
without its operator's schema, and `pg_restore`, which runs every statement under an empty
`search_path`, finds no `=` for geometry and cannot create a trigger that compares geometries that
way. `sql:db` dumps and restores a database built from `db/init/` to hold that
([`docs/tech/gates.md` § The SQL gates](gates.md#the-sql-gates)).

### How a crossing region is told from a global one

`focus_bbox` is `[west, south, east, north]`, and `west > east` says the box
crosses the antimeridian. Deciding which of the two a shape is happens in
**one function, `geometry_focus(geom)`**, and is worth stating in full, because
getting it wrong is not visible in the data — the row looks like an ordinary
box, and only the map shows what it claims.

The shape is measured twice: once as it stands, and once with negative
longitudes carried up by 360. Whichever measurement is *tighter* is the truthful
one. A shape crossing the dateline is compact only in the shifted frame; one
that really wraps the world is wide in both, and keeps a full-width box, because
no window onto it would be a frame. `near_global_deg()` (350°) is where "wide in
both" begins, stated once for the function and for the children aggregation.

Where the answer lives (#674):

- **Stored, for what the database holds.** `update_region_focus_data()` and
  `update_division_focus_data()` both call `geometry_focus()` and write the two
  columns at geometry write time, so every read is a column read. The division
  lists carry them, and the map frames a division from the list entry instead
  of downloading its geometry to measure it — 17 MB of GeoJSON for the Far
  Eastern Federal District, on every click, until then. The regions trigger adds
  the one thing that needs its table: a parent whose own union spans nearly
  every longitude takes its box from its children (see below). The divisions
  trigger adds nothing; after the snap, Russia, Oceania and Kiribati measure
  compact on their own, and the only divisions that are wide either way are the
  two Antarctica rows.
- **Measured on read, for a whole's places.** A place made of parts has no
  coordinate of its own (#2122), and its row carries `focus`, the frame of the
  places the caller is shown of it: `wholeFocusSql` (`backend/src/db/placePins.ts`)
  hands their points, collected, to `geometry_focus()` inside the list, card and
  search reads (`readerPositionSql`). No box is stored, since the places a
  reader is shown move with every run and every verdict. On Europe's list of
  1 943 rows, 177 of them wholes, the frames cost about 10 ms of a 133 ms read,
  less the 3 ms a whole's nearest point no longer costs (2026-11-13). A stored
  frame, refreshed with the regions, is the way out if that grows.
  The web frames it with `frameFocus` (`mapUtils.ts`) while it holds none of the
  places, and the places with `frameGeoJson` once it does.
- **`focusFromGeoJson()`** (`frontend/src/utils/mapUtils.ts`), for what exists
  only in the client — a boundary being drawn, a cut in progress, a combined
  selection of several divisions. The same rule, with a one-way shift, so it
  needs no snap. `turf.bbox` is not a substitute: it returns the extremes of the
  raw longitudes, which for a shape over the dateline is `[-180, …, 180]`.
- **Nothing else decides.** A backend module reads `focus_bbox[1] > focus_bbox[3]`
  where the stored box describes the shape in question — the region geometry
  read does, for the hull it serves — or asks `geometry_focus()` in one query
  where it does not. Two places do the latter: the hull preview on a custom
  geometry sent in the request, and the hull generator, which measures the very
  `region_members` points it is about to hull. The generator cannot read the
  stored box: `focus_bbox` describes `COALESCE(hull_geom, geom)`, the hull is
  built from members, and a member change clears `geom` but not `hull_geom`
  (the member trigger, ADR-0068) — so until the next recompute, which
  neither hull endpoint runs first, that box describes the *previous* hull.
  Two detections were retired for reading Antarctica as crossing: an envelope
  test in the region geometry read, and a ±150° threshold over a hull's point
  cloud.
  `backend/src/db/regionFocusAntimeridian.test.ts` holds all of this — the one
  `ST_ShiftLongitude` in the schema, both triggers, the retired names, the
  frontend threshold — and fails on the mutation each guard exists for. What
  none of that can see is a wrong *row*; **Admin panel → Catalogue Checks**
  asks two questions of these columns independently
  (`docs/tech/data-assertions.md`): `framed-as-the-world` checks a stored
  `focus_bbox` claiming every longitude against the geometry, measured by its
  longitude bands rather than through this function so it cannot agree with the
  trigger on a row the trigger got wrong; `anchor-far-from-its-region` compares
  the stored `anchor_point` with the region's own shape, which is a different
  question and a watch rather than an invariant (#668).

Three things make the rule harder than it reads:

- **GADM's geometry overshoots the antimeridian.** Five vertices of the Far
  Eastern Federal District sit at `180.0000000000001`, nine of Fiji's do — 1e-13
  degrees past the meridian, about 11 nanometres on the ground at the equator and
  less further north. `ST_ShiftLongitude` wraps in *both* directions, so it
  carried those vertices back to `-179.9999999999999` and the shifted span came
  out at 370°, wider than the unshifted 360°. Both regions were filed as global
  and framed as the whole Earth at zoom 1, anchored in the wrong ocean (#666).
  `geometry_focus()` snaps to `1e-9` degrees before measuring — the measurement
  only; the stored geometry is untouched.
- **A parent's box comes from its children** when its own union spans the world,
  because a union of things either side of the dateline spans it by
  construction. That aggregation has to run bottom-up, and it is not a MIN and a
  MAX: a child's box is an interval on a circle, and `children_focus_arc()` finds
  the smallest window round a set of them as the complement of the widest gap
  between them (#673). MIN/MAX of the shifted edges read a child crossing
  Greenwich — `west < 0 < east`, which the shift turns into `west + 360 > east` —
  as two unrelated numbers, so a parent with Russia and France beneath it came
  out ending at France's western edge; and a child whose own box is global
  collapsed to a point under the shift, which is how Antarctica's continent row
  claimed a 347° window with a 13° gap over Queen Maud Land. The arc answers
  the first with a window — France east through the dateline to Chukotka — and
  the second with `covers_globe`, where the parent keeps `geometry_focus()`'s
  answer.
- **The triggers fire only on geometry writes.** An existing database does not
  heal itself when the function changes or a column is added: a change of that
  kind carries a migration that re-fires the trigger over the rows it can reach.
  The GADM loader computes the divisions' columns once per load
  (`db/init-db.py`), with the trigger disabled for the bulk insert.

## A place's ground

A place in the catalogue (`experiences`) holds its ground in the columns of the domain file
`db/init/08-ground.sql` ([ADR-0218](../decisions/0218-a-record-states-its-shape-and-its-pin-is-derived-from-what-it-holds.md),
[ADR-0232](../decisions/0232-a-place-holds-its-ground-each-sources-geometry-is-its-records-and-the-point-tables-go.md)):

| Column | Holds | Written by |
|--------|-------|------------|
| `shape` | `point`, `area`, `line` or `none` | `place_ground()`, by `default_shape()` unless a curator pinned it |
| `location` | the claimed coordinate (a source's or a curator's); none on `none`, and none on an area or a line standing on its own outline or line | the runs and the curator's writers; emptied by `place_ground()` |
| `boundary`, `boundary_view_id`, `area_km2` | the outline the place shows, a copy of its view in `record_geometries`: a source's record's, or the one a curator named, which no record holds (ADR-0354) | `place_ground_views()` alone |
| `claimed_location` | a coordinate the place gave up and would lose: a curator's, to an own outline or line or as a record of shape `none`, dropped when the curator's claim is released; or one no source gives, to an outline a curator named (ADR-0354), dropped once a source gives a point. Taken back first when the outline goes | `place_ground()` alone |
| `pin` | where every reader of where the place is stands: the coordinate, else `ST_PointOnSurface` of the outline, else the point of the line nearest its centroid; none on `none` | `place_ground()` alone |
| `extent` | `[west, south, east, north]` from `geometry_focus()`, on a place standing on its own outline or line; none on `none` | `place_ground()` alone |
| `shape_min_zoom` | the zoom, to its fraction, from which the place is drawn as its ground, a pin below it: for a line, the zoom at which the extent's longer side is 14 pixels long on 512-pixel tiles (`extent_min_zoom()`, ADR-0330); for an outline, the least such zoom over its pieces (`outline_min_zoom()`, ADR-0239). The API sends the first quarter of a zoom from it (`drawnFrom`, `@tyr/shared/drawnZoom`); none without an `extent` (`experiences_min_zoom_ok`), so none on `none`: a serial site's parts are drawn, each on its own ground (ADR-0242) | `place_ground()` alone |

`trg_place_ground` fires before every insert and every update that names `location`, `boundary`,
`path`, `shape`, `shape_pinned_at` or one of the derived columns, so no writer computes a pin. The
shape is a function of what the place holds as it stands, never of the order it arrived in
(ADR-0255): `shape_rule()` reads it and names the rule that decided it. A
write elsewhere that changes the default (a part gained or lost, a kind record's type) rewrites
the shape through `settle_place_shapes()`, which fires it. An outline is the place's own within
1 km of its point (`outline_reaches_place()`, 01-schema.sql), or at any distance under a curator's claim on
`boundary` (`outline_makes_an_area()` and `ground_is_own()` read the place's claims, ADR-0354), a line within 5 km
(`line_reaches_place()`, the reach `db/pathWriter.ts` gathers a bridge's line in). One whose object carries
the place's own name is its own at any distance ([ADR-0352](../decisions/0352-a-place-stands-on-the-outline-that-carries-its-name.md)):
`place_own_outline()` compares the names kept with the outline (`record_geometries.object_names`) with
the place's, and `place_stands_at()` puts the point on it before that test is asked. An outline a curator
named needs no name to do the same. Readers ask
`hasPinSql` and `shownByPartsSql` (`backend/src/db/readerPredicates.ts`); crowding, the near-place
searches and the distance checks measure the pin, through its GiST index `idx_experiences_pin`.

**What hangs on a row is derived at the commit of the write that changed it**
(`db/init/19-derived-at-commit.sql`, #3351,
[ADR-0283](../decisions/0283-the-target-models-ideas-are-taken-where-one-thing-has-several-writers-and-its-storage-is-not.md) decision 2.3).
A writer writes its row. A trigger on the row marks what the write reaches, and the first deferred
trigger of the commit derives for everything marked, once, however often the transaction moved it:

| A write | Marks | The commit derives |
|---|---|---|
| adds a place, changes its coordinate, outline, line, pin or shape, or folds it into another | the place (`place_ground_marks`, by `mark_place_ground()`) | where its ground lies in every world view with geometry, the leaves near its point, the regions it is listed in |
| changes what a kind's record reports for a place without a pin: a record added, deleted or moved to another place, a changed point, a kind that refuses the record or takes it back | the place (`mark_place_of_record()`), which stands where its records report it | the same |
| closes a region, or opens it again | every place whose ground lies in it or as near as a nearest leaf is looked for, and every one listed in it or asked about its border (`mark_region_ground()`, `places_around_region()`) | the same, in the region's own world view alone |
| makes, moves, answers or takes away a hand placement, or edits a world view's tree | the place, or the region, division or branch edited (`hand_placement_marks`, `experiences.md` § A hand placement moves with its region) | what each hand placement around it lists, and the regions of its place |
| gives a curator's answer to a pair of near places, or takes one back | nothing: a deferred trigger on the pair (`pair_answer_derives()`) | what lies within what for the two places (`experiences.md` § What lies within what) |

- **`settle_place_ground()` settles the marks**, each place's regions written once from all of them.
  One that reads the regions before its commit asks for it early: a curator's withdrawal and
  answers about a place's regions (`curationRegionController.ts`, `handPlacements.ts`) and the
  border ask (`borderAskAnswers.ts`), which records the leaves near the point it moved the place to.
  The commit then places only what changed after that.
- **No writer calls a derivation itself.** The backend lint refuses a statement that calls any function
  of the schema named `refresh_`, `settle_`, `recount_` or `mark_`, so one added later is refused too
  (`PLACEMENT_CALL_RULES`, `LIES_WITHIN_CALL_RULES`, `DERIVATION_CALL_RULES` in
  `backend/eslint.config.mjs`). Two modules derive where no row changed or for many at once: Region
  Assignment, which places every place of a view again (`regionAssignmentService.ts`), and the
  near-places drain, which derives what lies within what for all it paired (`mergeProposalFinder.ts`).
  Three calls have no write behind them: `settle_place_ground()`, asked early as above,
  `refresh_standing_due()` for a day that came (`standingSweep.ts`) and `refresh_crowding()` after the
  scores are read again (`crowding.ts`).
  The answers the drain gives itself derive nothing at its commit.
- A placement that fails fails the commit, so an outline and the regions it gives are written together
  or not at all.
- Every view's tree is shared before the first region key (`share_view_trees()`), inside the two
  functions that take those keys, so a writer and a region edit never wait for each other in a cycle
  (`backend/src/db/locks.ts`). The key of the crowding recount comes after the region keys:
  `recount_crowding()` places what the transaction moved before it takes its own.
- A change of a region's own outline, or of the region above it, places nothing at its commit, since the
  outlines a placement reads may be cleared for hours: it marks the world view (`region_change_marks`,
  `db/init/22-region-changes.sql`), whose places the backend places again once its outlines stand
  (ADR-0323, `experiences.md` § Region assignment).

## Tile cache busting

Martin caches tile responses in memory. When geometry changes, stale tiles must be invalidated.

- **`world_views.tile_version`** — integer column, bumped by the table (ADR-0075, #688). Four deferred constraint triggers on `regions` call `bump_region_tile_version()`: `trg_regions_tile_version_rows` on INSERT and DELETE; `trg_regions_tile_version_geometry` on an UPDATE that sets any geometry column (a set is taken as a change, since comparing would detoast both values); `trg_regions_tile_version_fine` (`db/init/23-tiles.sql`) on one that sets the 250 m outline; and `trg_regions_tile_version_attributes` on an UPDATE of `name`, `color`, `parent_region_id`, `world_view_id`, `uses_hull` or `is_leaf` whose value actually differs, so a form saved unchanged busts no URL. Those are the columns the tile functions read, with a region's children for `has_subregions`. The bump runs at commit, once per transaction per world view (the ids already bumped sit in the transaction-local setting `tyr.tile_version_bumped`), so the `world_views` row is locked last and two transactions writing one world view's regions cannot deadlock over it. No writer bumps by hand. A statement that sets a geometry column to its own value still bumps — the focus refresh's `hull_geom = hull_geom`, an invalidation of an outline already cleared — and a batch compute that commits region by region bumps once per region. `backend/src/db/regionTileVersion.db.test.ts` pins each arm against PostgreSQL. A migration that recomputes the rungs of `administrative_divisions`, which the GADM tiles draw and no trigger watches, bumps every world view itself, unqualified.
- **Frontend initialization** — `useNavigation` reads `tileVersion` from the world view API response and initializes the in-memory `tileVersion` state from it. This ensures fresh page loads use the correct version.
- **Frontend refresh** — `invalidateTileCache()` (called when the WorldView Editor closes) re-reads the world view list and takes the selected world view's `tileVersion` from it, so the `_v` on Martin tile URLs is the version the database gave the last edit. A local `+1` on the version read at load could name one the database had already given to an earlier write, whose tiles Martin may hold for another reader. Only where the list cannot be read does it step the version locally.
- **Why not timestamps?** — Using `Date.now()` would break caching entirely. The version must be a stable integer that only changes when geometry actually changes.

---

## Region creation workflow

```
1. Create world view
2. Create root regions (continents) — no geometry yet
3. Create child regions (country groups) — no geometry yet
4. Create leaf regions (countries/areas) — no geometry yet
5. Assign GADM divisions to leaf regions (region_members)
   -> Leaf geometry computable (from members via ST_Union)
6. Compute leaf geometry (manual trigger or on-the-fly cache)
   -> Triggers fire: metadata, focus_data, 3857+simplified
   -> uses_hull auto-detected on INSERT
7. Every derived ancestor's geometry is nulled: it is the union of its
   children and one of them just changed. The database does it, from
   trg_regions_geom_invalidates_parent, one level per firing.
   A hand-drawn boundary is left as drawn, and stops the walk there
8. The next world-view run computes what has no geometry AND every
   derived ancestor of one, deepest first, so a parent is unioned after
   the children it is the union of
9. Hull auto-generated for detected uses_hull regions
   -> hull_geom stored, triggers update simplified columns from hull
10. Post-batch: refresh_uses_hull_flags() corrects detection
```

**Steps 7 and 8 are what makes the tree converge, and both were missing
until #667.** A compute did nothing to its parent but simplify the siblings'
coverage, and a run selected `geom IS NULL`, which never revisits a parent that
already has geometry. A child computed after its parent therefore stayed outside
the parent's outline for good: the Administrative world view's North America drew
Mexico and the Caribbean, 18.3 % of what it contains, because the import attached
the members of countries split across continents three days after the continents
were computed. An ancestor is nulled rather than recomputed on the spot —
recomputing Asia is around a hundred seconds of union, which a curator computing
one Russian oblast should not wait for — so a continent is absent from the map
until the next run, and Catalogue Checks reports it in the meantime
(`region-without-geometry` — and that rule alone, since the stored area goes
with the geometry (#763) and `parent-short-of-its-children` reads the area; a
parent whose outline was kept *stale* rather than cleared is the other rule's).

Both steps stop at a **hand-drawn boundary** (`is_custom_boundary`, #283), in
both directions. Such a region's outline is drawn rather than unioned from its
members, so a descendant gaining geometry does not move it — and if it does not
move, nothing above it moves either. It is therefore neither nulled by step 7,
nor selected by step 8, nor walked *through* by either: an empty hand-drawn
region asks for no recompute above it, and one partway up the tree ends the walk
rather than passing a child's news to the continent overhead.

**Step 7 belongs to the statement that writes `regions.geom`, and is enforced
by the database** ([ADR-0035](../decisions/0035-ancestor-geometry-invalidation-lives-in-the-database.md)).
The run's selection in step 8 is evaluated once, so a write that skipped it
would break convergence rather than merely delay it: a parent whose own union
times out keeps its stale outline, nothing beneath it is `NULL` any more, and no
later run selects it again while every run reports Complete.

`trg_regions_geom_invalidates_parent` (`AFTER UPDATE OF geom`, when the
geometry changed) and `trg_regions_geom_insert_invalidates_parent`
(`AFTER INSERT`, `WHEN NEW.geom IS NOT NULL`) both run
`invalidate_parent_region_geometry()`, which nulls **the immediate parent only**:

```sql
UPDATE regions
SET geom = NULL, geom_3857 = NULL,
    geom_simplified_low = NULL, geom_simplified_medium = NULL
WHERE id = NEW.parent_region_id
  AND is_custom_boundary IS NOT TRUE
  AND geom IS NOT NULL;
```

The walk upward is the cascade: nulling the parent is itself a write to
`regions.geom`, so the trigger fires again for the grandparent, and again, until
one of the two guards writes no row. `is_custom_boundary IS NOT TRUE` is the
step-7 half of the hand-drawn stop above; `geom IS NOT NULL` ends the climb at an
ancestor already waiting to be recomputed, and is also what makes a cycle in
`parent_region_id` terminate, where a recursive CTE would not.

`IS DISTINCT FROM` on `geometry` is exact equality in PostGIS, not a
bounding-box test — a collinear redraw of the same outline reads as a change, an
identical geometry does not — so a write that changes nothing invalidates
nothing. Only four columns are cleared because a cleared `geom` does not clear
its own derivatives: `trg_regions_geom_3857` recomputes those only from a
geometry that is there. The two cheap rungs do follow, since that trigger sees
`geom_simplified_low` go to `NULL` and clears `geom_overview` and
`geom_simplified_coarse` with it.

**Until #680 this was eight calls in TypeScript, one per writer.** The review of
#679 found seven writers beyond the one #667 described, one round at a time, and
every miss was permanent in the way the paragraph above describes. Enforcing it
in the database ends the counting: `computeSingleMemberFastPath`,
`computeRegionGeometryCore`, `recomputeRegionGeometry`,
`runUnionPipelineSteps`, `updateRegionGeometry`, `resetRegionToMembers` and
`createRegion` now write and nothing more, and a writer added tomorrow carries
the rule without knowing it exists.

It also ends two problems the calls had. The invalidation could **fail on its
own**, after the write it belonged to had committed, leaving the ancestors stale
with nothing `NULL` beneath them; it was raised rather than swallowed for that
reason, and `createRegion` could not even raise, since an `INSERT` is not
idempotent and a 500 after the row had committed would have made a retry create
a second region. Inside the statement there is no separate failure to handle. And
no read path writes `regions.geom`. Two public region-geometry reads once cached
the union they computed for a region with none, as a side effect of a `GET`.
Storing a bare union took the region out of step 8's closure, so the pipeline
never computed the good geometry, and under the trigger it would have blanked a
continent for every visitor as well. Both reads had no caller and are gone
(#1006); `regionAncestorInvalidation.test.ts` keeps `geometryRead.ts` free of a
geometry write.

A region's *own* clearing is the database's too for a member change: a write to
`region_members` clears the region whose union it changed, in the same statement
(ADR-0068). What still lives in TypeScript is the structural half:
`invalidateRegionGeometry`, which a writer calls when a region changes parents
or a branch is deleted — nothing wrote a geometry or a member, but a parent's
union changed. It nulls that one region by primary key, and since that is itself
a write to `regions.geom`, the trigger takes it upward from there. It runs in the
transaction of the edit it answers for, so the clearing commits or rolls back
with the edit (#1026, #689), and a lock timeout or a deadlock fails the edit
whole rather than committing it with a parent left outside the next run's
closure.

**A structural change names its rows itself, because the trigger cannot see
one.** No geometry is written, and the unions change all the same:

- `deleteRegion` nulls the departed region's parent, since a `DELETE` fires no
  trigger on `geom`;
- `updateRegion` nulls the moved region, the old parent **and** the new parent
  when a reparent happens. The third is not redundant. The moved region's own
  call reaches the new parent through the trigger only while it writes a row,
  and for a hand-drawn region it writes none — nothing derived from members may
  wipe a drawn shape (#283) — while a parent's union *does* hold a hand-drawn
  child, since it collects every child that has geometry and filters none out.
  Without the explicit call, moving a drawn region into a continent would leave
  that continent short of what it holds, with geometry of its own and nothing
  `NULL` beneath it: outside every later run's closure, exactly the state this
  whole mechanism exists to prevent. `deleteRegion`'s move-children-to-parent
  branch is covered by the same call, since the parent it nulls is the parent
  those children move to;
- `flattenSubregion` nulls the parent that absorbed the subregion, which is
  deleted;
- `addChildDivisionsAsSubregions` nulls the region when it places a division's
  GADM children in subregions. A new subregion has no outline, so the member
  trigger that clears it carries nothing upward, while the region's union now
  holds what was placed there.

Those are the World View Editor's, and they were **not the whole set**. The
import-review tree operations move and delete regions too, and invalidated
nothing until **#496**. Six of them do now, each naming the rows whose own union
changed and leaving the ancestors to the trigger:

| Handler | What changed | What it nulls |
|---|---|---|
| `reparentRegion` | a region changes parents | the old parent and the new one |
| `mergeChildIntoParent` | the parent absorbs its only child's members and grandchildren | the parent |
| `removeRegionFromImport` | a region is deleted, its children and divisions moved up or deleted with it | the parent, when there is one |
| `dismissChildren` | every descendant is deleted and nothing moves up | the region they were under |
| `pruneToLeaves` | every grandchild and deeper is deleted | each direct child that lost descendants |
| `smartFlatten` | the descendants are deleted and their divisions absorbed | the region that absorbed them |

`reparentRegion` names two rows where `updateRegion` names three, and the
difference is not an omission: the editor's reparent also carries a division
membership between the two parents, so the moved region's own union changes,
while the import statement writes `parent_region_id` and nothing else.
`pruneToLeaves` names the direct children that actually lost descendants —
the `root` each locked row hangs under, as `lockSubtree` answers it — and not every direct child,
since one that was already a leaf draws exactly what it drew. `#496`'s own list
had five handlers; `smartFlatten` was the sixth, found by reading every
statement that deletes a region rather than by trusting the list — an inventory
that reads as complete is how the last one went stale one round at a time.

Their **undo** paths name nothing, deliberately. Every region an undo recreates
arrives with `geom NULL`, which is exactly what seeds a run's closure, so the
restored rows are selected and every ancestor of one with them. Restore a
snapshot of `geom` there and that stops being true;
`wvImportStructuralInvalidation.test.ts` fails if the restoring `INSERT` ever
names a geometry column.

The **member** half of that path is the member trigger's (ADR-0068). A dozen
import-review routes rewrite `region_members` *without* moving or deleting a
region — accepting a match, clearing members, resolving an overlap, collapsing a
parent, and the three undo arms that restore members without recreating one
(`handle-as-grouping`, `collapse-to-parent`, `auto-resolve-children`) — and each
clears the regions it touched by the write itself, with no call to remember
(#718).

A failed *pipeline* is still answered softly, and is now the only kind of failure
`computeRegionGeometryCore` has to answer: it wrote nothing, so the region stays
`NULL`, the next run takes it, and the run tallies a skip and reports Complete.

Neither of the heavy steps that follow a write makes an ancestor stale in its own
right, which is why they are not writers: `simplify_coverage_regions` writes only
the render columns (`geom_simplified_low`, `geom_simplified_medium`,
`geom_overview`) and hull generation writes `hull_geom`, while a parent's union
reads `geom` and nothing else. Neither fires the trigger.

The descendant writers were the subtle half of the old arrangement and are now
the ordinary case. Computing a region computes its missing descendants first, so
a curator who clicks Compute on a continent writes geometry to every country
under it *before* the continent's own union runs — and that union is the
expensive one, the one that hits the 300 s timeout (#459). Each of those child
writes marks the tree above it stale by being a write, so the attempt to repair a
continent cannot be what puts it beyond the reach of every later run.

**Cost.** Measured on the dev database over 400 real regions of the
Administrative world view (3 831 regions, maximum depth 3): 0.53 ms per `geom`
write, 6.1 % over a write that itself costs 8.7 ms — some two seconds added to a
run that writes every region, against per-region unions measured in seconds and
minutes. The trigger's behaviour is verified by a probe run by hand against the
dev database in a rolled-back transaction, since the mocked `pg` lane cannot see
a trigger and the repository has no executable SQL lane (#522);
`backend/src/db/regionAncestorInvalidation.test.ts` is the text-level guard that
the rule keeps having exactly one implementation.

---

## GADM import pipeline

```
1. init-db.py loads GADM divisions with validate_multipolygon()
   -> the three geometry triggers are DISABLED for the bulk insert
      (trigger_simplify_geom, trg_admin_div_geom_3857,
      trigger_division_focus_data) and re-enabled after step 1b, so none
      fires per row
1b. init-db.py, in the same transaction, batch-computes the derived columns itself, in one pass:
   -> geom_simplified_low/medium (4326), then geom_3857
      (trg_admin_div_geom_fine is on, and fills geom_simplified_fine_3857 here),
      then geom_simplified_low_3857/medium_3857,
      then geom_overview_3857 and geom_simplified_coarse_3857 from the low rung,
      then focus_bbox and anchor_point from geometry_focus() (step 4/4)
2. precalculate-geometries.py computes parent geometry bottom-up
   -> triggers are on again, so a parent's focus data is written per row
   -> ST_CoverageUnion for valid coverages, ST_Union fallback
   -> validate_multipolygon() wraps all writes
   -> No simplification applied to geom (Rule 1)
3. simplify_coverage_siblings() runs per-level, then simplify_coverage_countries() per continent
   -> ST_CoverageSimplify produces gap-free simplified versions
   -> Overwrites the per-row 4326 columns only. The rendered 3857 rungs are
      refilled by trg_admin_div_geom_3857, which that write fires — per row,
      so they stay per-row (see rule 15)
```

---

## PostGIS requirements

**PostGIS 3.4+ with GEOS 3.12+** is the floor. `docker-compose.yml` runs
`postgis/postgis:18-3.7` (PostGIS 3.7.0, GEOS 3.15.1), pinned by digest
([ADR-0285](../decisions/0285-the-database-runs-on-debians-postgresql-18-and-orders-text-by-code-point.md)).
A new digest can bring a new GEOS, so what the pass does about pieces and holes
is watched by a catalogue check rather than asserted from a version. What needs
the floor:
- `ST_CoverageSimplify` — the rungs `simplify_for_zoom()` fills (ADR-0036):
  topology-preserving Visvalingam-Whyatt within one row. It is also what
  `simplify_coverage_regions()` runs over a sibling set, which is where a border
  is made gap-free and where the two cheap rungs get it too; outside such a set —
  a world view's root regions, a lone child, a hull region, every row of
  `administrative_divisions` — those two are `ST_SimplifyPreserveTopology`, from
  `simplify_for_overview()`
- `ST_CoverageUnion` — faster parent geometry merging
