# WorldView Import

Import a source-agnostic region hierarchy into a WorldView with automatic GADM division matching.

## Overview

The WorldView import feature lets admins create a WorldView from a region hierarchy. Every import starts from one panel with a source selector; see "Import Sources" in `docs/tech/world-views.md` for the three sources today (Wikivoyage, JSON file, administrative base layer), and "How to Add a New Import Source" in `docs/tech/world-view-import-format.md` for how a new one gets registered. This doc covers what every source shares once import starts — the matcher and the review UI. Whichever source is picked, the pipeline:

1. Creates a WorldView with all regions (hierarchical)
2. Matches regions to administrative divisions (with optional subdivision drill-down)
3. Provides a match review interface for manual corrections

Wikivoyage is the only source with an extraction step of its own: a TypeScript backend service (`backend/src/services/wikivoyageExtract/`) reads the region hierarchy from English Wikivoyage's copy kept from the monthly dump (#2089) before handing it to the same import pipeline.

## Architecture

### Data Flow

```text
Option A: Wikivoyage source ("Fetch from Wikivoyage" button)
  → wikivoyageExtract service (TypeScript)
    → Phase 1: Extract tree from Wikivoyage API (status='extracting')
    → Phase 2: Enrich with Wikidata IDs (status='enriching')
    → Phase 3: Import into WorldView (status='importing') — calls importTree() directly
    → Phase 4: Match to GADM (status='matching') — runMatchingPolicy(defaultMatchingPolicy('wikivoyage'), …)
    → Complete → "Review Matches" button

Option B: JSON file source (upload)
  → Admin Upload → worldViewImport service
    → import_runs + WorldView + Regions + region_import_state
    → Matcher → region_members (auto-assigned)
             → region_match_suggestions (for review)

Option C: Administrative base layer source
  → buildBaseLayerTree() reads administrative_divisions down to the chosen depth
    (backend/src/services/worldViewImport/baseLayerImporter.ts)
  → Shapes it as an import tree — names and hierarchy only, never the division
    a node was read from
  → Same worldViewImport service as Option B from here:
    → import_runs + WorldView + Regions + region_import_state
    → Matcher → region_members (auto-assigned)
             → region_match_suggestions (for review)
```

### Database Tables

Import state is stored in dedicated relational tables (not JSONB):

- **`import_runs`** — tracks each import operation (world_view_id, source_type, status, data_path, stats, timestamps)
- **`region_import_state`** — 1:1 with region (region_id PK, import_run_id, source_url, source_external_id, match_status, needs_manual_fix, fix_note, region_map_url, map_image_reviewed)
- **`region_match_suggestions`** — 1:N per region (division_id, name, path, score, geo_similarity, rejected flag, `conflict_type`, `donor_region_id`, `donor_division_id`, `donor_region_name`, `donor_division_name` — the last five are non-null when the suggestion conflicts with a sibling assignment, see ADR-0012). A region holds at most one active (un-rejected) suggestion per division: the schema's partial unique index `idx_region_match_suggestions_active_unique` refuses a second one, and every writer skips a division already suggested, rejected or assigned, or clears the region first (#1620). A rejected suggestion stays outside the index, since the rejection is what keeps the division from being offered again: grouping, which keeps a region's rejections when it rewrites its suggestions, skips the divisions they name, and the geo-similarity step's un-reject of an auto-matched region with zero overlap (`revokeAutoMatchOnZeroOverlap`) leaves a rejection beside an active copy alone
- **`region_map_images`** — 1:N per region (image_url candidates, and `image_credit`: who Commons credits the file to, read the first time a dialog draws it — § Map image credits)
- **`world_views.source_type`** (VARCHAR) — `'manual'` (default), or one of the import source types in `backend/src/services/worldViewImport/sourceTypes.ts` (`'wikivoyage'`, `'imported'`, `'base_layer'`) while its match review is open, with a `_done` suffix once finalized (e.g. `'wikivoyage_done'`, `'base_layer_done'`). The review-status listing, finalize, and rematch endpoints resolve which source types they own through that file instead of an inline allowlist, so a new source type is added in one place
- **`world_views.dismissed_coverage_ids`** (INTEGER[]) — GADM division IDs that the admin has explicitly dismissed from coverage checks (e.g., Caspian Sea). Reset on re-match
- **`administrative_divisions.name_normalized`** (TEXT, generated) — `lower(immutable_unaccent(name))`, indexed with GIN trigram for fast fuzzy matching
- **`immutable_unaccent()`** function — IMMUTABLE wrapper around `unaccent()` for use in generated columns and indexes

Match statuses (in `region_import_state.match_status`):
- `auto_matched` — country or subdivision matched to a GADM division with high confidence
- `children_matched` — region's children were ALL matched independently (region itself has no direct assignment, shown as "matched" in UI)
- `needs_review` — candidates found but confidence too low for auto-assignment
- `no_candidates` — no matching GADM divisions found
- `manual_matched` — manually accepted by admin
- `suggested` — candidate match found for a non-leaf region (never auto-assigned)

## Matching Policies

The matching policy determines how imported regions are auto-matched to GADM divisions. The policy is selected per-import:

| Policy | Behavior | Use case |
|--------|----------|----------|
| `country-based` (default) | Walks the tree looking for country names, matches to GADM, optionally drills into subdivisions | Wikivoyage imports, geographic hierarchies whose nodes may group several divisions |
| `hierarchical` | Descends the division hierarchy alongside the import tree, resolving each node among the divisions under its nearest resolved ancestor | Sources that mirror the hierarchy one-to-one — the administrative base layer |
| `none` | Skips auto-matching entirely; all regions start as `no_candidates` | Non-geographic hierarchies, manual curation |

The policy is not chosen at each call site: `defaultMatchingPolicy(sourceType)`
(`sourceTypes.ts`) decides it in one place, so the import path, the re-match path
and the Wikivoyage extraction path cannot drift apart. `base_layer` gets
`hierarchical`; Wikivoyage extractions and file uploads get `country-based`, and
the upload UI can override it per import. See
[ADR-0019](../decisions/0019-matching-policy-per-source-shape.md) for why this is
a policy choice rather than one algorithm, and `docs/tech/world-views.md`
§ "Matching policies" for what the descent's two properties buy.

**Progress while matching** (#457). The country policy counts countries
(`totalCountries`, `countriesMatched`), and the import panel draws "Matching
countries: N/M" from them. The policies that match regions instead fill
`matchTotal` (the regions the phase looks at) and `matchDone` (how many it
has), and the panel draws "Matching regions: N/M" from those. The hierarchical
descent is in-memory work over tens of thousands of nodes, so it hands the
event loop a turn every `NODES_PER_YIELD` outcomes, and the backend keeps
answering while it runs, the import's own status poll included.

## JSON Tree Validation

Uploaded JSON trees are validated with a recursive Zod schema:

```typescript
{
  name: string,          // 1-255 chars (the width of regions.name)
  regionMapUrl?: string, // absolute http(s) URL, max 2000 chars once normalised
  mapImageCandidates?: string[], // max 20, each an absolute http(s) URL
  wikidataId?: string,   // Q-ID format (Q\d+)
  children: TreeNode[]   // recursive, default []
}
```

`regionMapUrl` and every candidate are pictures a dialog draws, so they are
held to what a stored url may be — the rule declared once in
`backend/src/types/urlSafety.ts` and described in
[experiences.md](experiences.md) § "What a URL field may hold" — in its link
form: an absolute `http(s)` URL and nothing else, since no map is a path on our
own origin. The value is judged by the URL parser rather than by a pattern, and
stored in the form the parser read (`HTTPS://…` becomes `https://…`, a
non-ASCII file name is percent-encoded). The schema used to be
`z.string().url()`, which is `new URL()` in a try/catch and accepts
`javascript:` and `data:` as readily as `https:` (#694).

`sourceUrl` is the third url a node carries and the only one that becomes a
link, and it reads the same link form of the rule — as do the `sourceUrl` of
`POST /add-child-region` and `POST /rename-region`, which write the same
column during review (#703). What makes it a different class from the map:
a `javascript:` value in an `img src` draws nothing, but in an `href` it runs
on click, in the admin's session. So the page is offered on screen only
through `safeHref` (`frontend/src/utils/safeHref.ts`) — the glyph in the
review tree, the source-page button of the Custom Subregions map view, the
"View source page" button of the CV match review (which opens it with
`window.open`, the one sink React does not guard), an AI Review action's page
link and an extraction question's title — and a page the rule refuses is not
linked at all. An empty `sourceUrl` stays refused, as `z.string().url()`
refused it: the rename route writes what it is given, so `''` would land in
the column as a value rather than as NULL, and no reader means anything by
it — a page is either named or not sent.

Additional limits:
- **Max 50,000 nodes** — prevents memory exhaustion (the controller)
- **Max 15 levels deep** — prevents stack overflow (the controller)
- **50 MB of body** — the route's own `bodyLimit`, where every other body holds 1 MB (ADR-0296)

## The copy the extraction reads

The extraction reads English Wikivoyage from the copy kept from the monthly dump (`wikivoyage_pages`, `docs/tech/dumps.md` § English Wikivoyage's articles), never from the live wiki (#2089). Two extractions of one copy read the same pages, so they build the same tree, where the live Action API's answers moved between two runs; and a run asks the wiki nothing, so it has no rate limit to wait on and nothing to cache. `PageCopy` (`pageCopy.ts`) is what the tree builder and the enrichment read through (`WikivoyagePages`): an article's wikitext, whether a title names a page, and the Wikidata item a page names. It looks a title up as MediaWiki stores it (`normaliseTitle`) and follows it through its redirects as `redirects=1` did, up to ten, a cycle naming nothing; a title that redirects to the page being read is only an alias of it, so it counts as no page of its own. An article's sections are read from its wikitext (`articleSections`, `sections.ts`) as the API's `parse` listed them, so the parser reads the same section text it was handed before.

No copy, no extraction: *Fetch from Wikivoyage* stays disabled and says to build *English Wikivoyage's articles* under Public Dumps, and the start route refuses with 409. A build that swaps in a newer copy while an extraction reads the old one fails that extraction before its import, rather than importing a tree read from two months (`PageCopy.unchanged`). The import run names the copy it was read from (`import_runs.source_dump_date`, migration 185).

The AI review of one region's children (`wvImportAIController.ts`) still reads that region's live page through `WikivoyageFetcher` (`fetcher.ts`): it audits a region against its article as it stands now, one page at a time.

## Startup Cleanup

On server start, orphaned `import_runs` with status `running` or `matching` are marked as `failed` (same pattern as sync log cleanup).

**What a restart leaves** (#1152). The import, the re-match, the AI match and the Wikivoyage extraction each hold their progress in memory only (`runningImports`, `runningRematches`, `runningAIMatches`, `runningExtractions`), so a backend restart — a deploy, or any source edit on the development stack — abandons them, and a panel following one loses it. What each leaves in the database:

- **An import killed in phase 1** leaves nothing: `importTree` writes the world view, its regions, their `region_import_state` rows and the `import_runs` row in one transaction.
- **An import killed in phase 2** leaves the world view and its regions, every region at the `no_candidates` it was created with, since a matching policy writes its results in one transaction at its end; the startup sweep marks the `import_runs` row `failed`. The review lists the world view as an import under review (it reads `world_views.source_type`, not the run's status), and **Re-match** is the remedy. No screen reads `import_runs.status`, so the sweep's `failed` is a record rather than something the admin is shown.
- **A re-match** resets the world view in a transaction of its own first — every region member and suggestion deleted, every region back to `no_candidates`, the dismissed coverage gaps cleared — and matches after it. Killed after that reset, it leaves the world view with no members, and so no computed geometry, until **Re-match** is run again.
- **The AI match** (no screen starts it; the routes remain for a direct call) applies its answers as it goes, a batch of 25 leaves at a time in a transaction each (`applyAIResults`), so what it applied stays. A run again takes every leaf still `needs_review` or `no_candidates` — the ones the killed run suggested for without assigning among them, since a suggestion leaves a leaf `needs_review` — so it spends those model calls again rather than resuming.
- **The Wikivoyage extraction** writes nothing before its import phase: it reads the kept copy, so a run started again reads the same pages. It creates its `import_runs` row only in its import phase, through the importer, so a restart before that leaves no row at all, and one after it the import's own cases above.

An import run's `status` is never NULL and walks one way: `running` → `matching` → `reviewing`, or `failed` from either of the first two. A trigger, `guard_run_status_move()`, refuses every other move, so a run in `reviewing` or `failed` never reopens; the moves are `RUN_STATUS_MOVES` in `@tyr/shared/runStatuses`, and `runStatusMoves.db.test.ts` walks every pair against it. A region's `match_status` has no such list: every move between its six values is some admin action — accept, reject, reset, flatten, undo, or the copy of one region's match onto another with the same source page — so a list would refuse nothing.

## Matching Algorithm

### Country-Level Matching

The matcher identifies countries in the Wikivoyage tree by name-matching against GADM country names, then optionally drills down one level to subdivisions. This approach is simpler and more reliable than the previous leaf-based matching — countries are the natural unit of geographic assignment.

### How It Works

1. **Pre-load GADM data** into memory:
   - `gadmCountries`: Map of normalized country names → GADM division IDs
   - `childrenOf`: Map of parent division ID → child divisions (for subdivision drill-down)
   - Name variants generated for common alternate names (accents, suffixes)

2. **Walk the Wikivoyage tree** recursively. For each node:
   - Try to match the node name against `gadmCountries`
   - If matched and the node has **no Wikivoyage children**: mark as `auto_matched`, assign the GADM country
   - If matched and the node **has children**: try subdivision drill-down (see below)
   - If not matched: treat as a container (continent, sub-region), recurse into children

   **Which divisions are countries**: the units their provider states at level 0 (`countryIdsOf`, `matcherUtils.ts`). In a database loaded by name no level is stated: there most countries stand under continents and some (e.g., Australia) at the root, and the matcher tells them apart by checking whether a root entry's children are countries (making it a continent) or subdivisions (making it a country).

3. **Subdivision drill-down** (all-or-nothing):
   - Get the GADM country's direct children (level-1 subdivisions)
   - Try to match EACH Wikivoyage child to a GADM subdivision using in-memory name matching
   - If ALL children match with high confidence (score >= 700):
     - Mark the country as `children_matched` (no direct assignment)
     - Mark each matched child as `auto_matched` with its GADM subdivision
   - If any child fails to match:
     - Fall back to marking the country itself as `auto_matched` with the GADM country division
     - Children remain unmatched containers

4. **Multi-division countries**: In a database loaded by name, some countries span multiple continents (e.g., Spain has divisions under both Europe and Africa); loaded by GADM's keys, each is one unit. When multiple GADM divisions match a single country name, all are suggested with `needs_review` status. The tree view lists each GADM division with its hierarchy path (e.g., "Europe > Spain" vs "Africa > Spain"), each with map preview, accept, and reject buttons. The admin can accept any combination — accepting one removes it from suggestions and adds it as an assigned division while keeping remaining suggestions visible. Rejecting dismisses a suggestion without assigning it

5. **Unmatched countries**: If a country name doesn't match any GADM country, it's marked as `needs_review` or `no_candidates`

### Scoring

In-memory name matching with normalization:
- **Exact match** (normalized): score 700
- **Variant-to-variant match**: score 650 (e.g., "Bayern" ↔ "Bavaria" via name variants)
- **Prefix match**: score 650 — catches cases where one name is a prefix of the other (e.g., "Ingushetia" ↔ "Ingush", "Kabardino-Balkaria" ↔ "Kabardin-Balkar"). Requires minimum 4 chars and 60% length ratio. For hyphenated names, checks each part independently
- **Subdivision drill-down threshold**: score >= 700 (all children must have exact normalized matches)

Name normalization strips accents, common geographic suffixes (Province, State, Prefecture, Oblast, etc.), and parenthetical annotations from Wikivoyage names.

### Performance

All matching happens in-memory after the initial GADM data load. The country-level approach processes ~200 countries instead of ~3,500 leaves, completing in seconds.

### Editor Integration

When splitting a GADM division into children via the WorldView Editor's "Add Children" dialog:

1. **Existing child regions shown as assignment targets**: If the parent region already has child regions (e.g., from Wikivoyage import), each GADM child row shows a dropdown to assign it to an existing region or create a new one. This lets GADM divisions provide geometry while Wikivoyage regions provide structure.

2. **Pre-assignment detection**: On dialog open, the system fetches members of all existing child regions in parallel. GADM children already belonging to an existing child region are pre-assigned in the dropdown.

3. **Explicit assignments**: The `assignments` parameter (`Array<{ gadmChildId, existingRegionId }>`) lets the backend skip name-matching and assign GADM children directly to specified regions (with world-view ownership verification).

4. **Name-match fallback**: For unassigned GADM children, the system falls back to **case/accent-insensitive matching** (`immutable_unaccent()`). This means GADM's "Bayern" will match an existing Wikivoyage region named "Bavaria" under the same parent.

5. **Custom Subregions dialog pre-populates groups**: When opening the "Create Custom Subregions" dialog (Group button), existing child regions appear as pre-populated target groups with an "existing" badge. Divisions can be dragged or assigned to these groups. On apply, members are moved to the existing region (no new region created). Groups without `existingRegionId` create new regions as before.

6. **Region map overlay**: The Map View tab's image overlay button is highlighted when a Wikivoyage region map URL is available (`regionMapUrl`, from the region's `region_import_state` row). Clicking it opens the Image Overlay Dialog with a "Load Wikivoyage Map" button that fetches the region map from Wikimedia Commons and sets it as the reference image overlay — no manual upload needed. The overlay supports manual adjustment (position, rotation, scale, opacity) and 4-point calibration for precise alignment with GADM division boundaries. Once an image is loaded, a toggle appears next to the image button to switch between **overlay mode** (image rendered on the map behind divisions) and **side-by-side mode** (map on left, zoomable/pannable reference image on right).

7. **Descendant context layer**: The "Group" button (Custom Subregions dialog) is available for any region with direct division members OR child regions. When opened for a region that has children but few/no direct divisions, the map fetches descendant member geometries (recursive walk through all child and grandchild regions) and renders them as a read-only context layer (dashed outline, low-opacity fill). Descendants are color-coded by their root ancestor group — each descendant feature carries a `rootAncestorId` (the direct child region it falls under), which maps to the corresponding subdivision group's `existingRegionId`. Hovering a group chip highlights both its direct members and its descendant divisions on the map. Only direct division members of the selected region are interactive — descendants are visual context only, not assignable or splittable.

8. **Move to parent**: The Map View tab includes a "Move to parent" click tool (arrow-up icon) that moves clicked divisions from the current region to its parent region. An "All to parent" chip button appears next to the Unassigned chip when there are unassigned divisions, moving all of them to the parent in one action. This is useful after splitting and assigning — leftover divisions that don't belong to any subregion can be pushed up to the parent rather than staying unassigned.

### Bidirectional Sync: Editor ↔ Admin Panel

The match review interface (Admin Panel) and the WorldView Editor both modify `region_members`. To keep both interfaces consistent:

**Editor → Admin sync**: When the Editor's member-mutation endpoints (`addDivisionsToRegion`, `removeDivisionsFromRegion`, `moveMemberToRegion`, `addChildDivisionsAsSubregions`, `flattenSubregion`, `expandToSubregions`) modify members, they call `syncImportMatchStatus(regionId)`. This utility:

1. Checks if the region has a `region_import_state` row (no-op for non-imported regions)
2. Counts actual `region_members` for the region
3. Updates `region_import_state.match_status`:
   - Members > 0 → `manual_matched`
   - Members = 0 + has non-rejected suggestions → `needs_review`
   - Members = 0 + no suggestions → `no_candidates`

**Admin → Editor sync**: Already works — `acceptMatch` / `acceptBatchMatches` create `region_members` AND update `region_import_state`.

**Member count visibility**: Both the table view (`WorldViewImportReview`) and tree view (`WorldViewImportTree`) show a "N div" badge next to the status chip when a region has assigned divisions. The Match column shows actual assigned divisions (with map preview for each) instead of the original match suggestions. Expanding a row lists all assigned divisions with individual preview buttons, plus the original suggestions below for reference.

### Per-Region Matching (Two Buttons)

Each unmatched region (`no_candidates` or `needs_review`) has up to five action buttons:

1. **Geocode Match** (pin icon) — geocodes the region name via Nominatim (OpenStreetMap) to get coordinates, then uses `ST_Contains` on GADM geometries to find all divisions containing that point. Returns the full hierarchy (country → state → district) sorted deepest-first. Works even when names don't match at all — as long as Nominatim can locate the place, the spatial query finds the correct GADM division. Adds ancestor context to the search query for geo-disambiguation (e.g., "Kabardino-Balkaria, Russia"). Free, no API key needed. It goes through `services/nominatim.ts`, the process's one door to Nominatim, shared with the curator's place search: one request at a time, at least 1.1 s apart, answers cached for a day, a refusal not retried (#1308). The policy calls bulk geocoding "not encouraged" and limits a script that runs for more than a day, or at regular intervals, to 4 requests a minute; a match is an admin's one-off pass over an import, single-threaded and cached, which keeps it under the general rule.

2. **DB Search** (magnifying glass icon) — searches GADM divisions using PostgreSQL `pg_trgm` trigram similarity. Returns up to 5 candidates sorted by similarity (threshold > 0.3). Catches name variations like "Ingushetia" ↔ "Ingush", "Kabardino-Balkaria" ↔ "Kabardin-Balkar". Results are added as suggestions for the admin to accept/reject. Fast and free — no external API calls.

3. **AI Match** (sparkle icon) — uses OpenAI (the AI features' default model, `DEFAULT_MODEL` in `aiSettingsService.ts`) for intelligent matching.

4. **Geoshape Match** (terrain icon) — reads the shape `wikidata_geoshapes` holds for the region's Wikidata item, computes IoU (Intersection over Union) against GADM divisions, and returns the best-covering set of divisions as suggestions. Uses a precision drill-down: if the covering set has low precision (<0.5), each imprecise GADM division is replaced by its children and re-evaluated. GADM descendants of already-assigned divisions are excluded from candidates to avoid double-counting, and a division already suggested, rejected or assigned is never offered again by the drill-down, though it still counts towards replacing its parent (`refineCoveringSet` in `geoshapeCoverage.ts`). The covering set never holds a division and its descendant: candidates are taken shallowest first by their depth in GADM, and the ancestor check walks the parent of every intersecting division, filtered or not (`buildCoveringSet`). A node with no matched ancestor searches all of GADM, where that depth is the division's own (Africa above Egypt above a governorate), so Lower Egypt's set is not Africa and Egypt side by side. Requires `wikidataId` on the node (button disabled otherwise). A match fetches nothing to fill the store (`geoshapeHeld`, `geoshapeCache.ts`). An item's shape is cut from the OpenStreetMap layer instead: the layer keeps whole every object that carries a region's own item, which the world-view import names, or an item a `{{mapshape}}` on the region's Wikivoyage page lists, so the mapshape match finds Lower Saxony's districts (ADR-0158), and each build swapped in refills the store under the item's QID with the largest area among them, a relation before a way, simplified to about 100 m, under ODbL (`refillRegionShapes`, `docs/tech/dumps.md` § The OpenStreetMap layer, ADR-0157). An item an import names or a page lists for the first time has its shape from the next build, and an item no relation or way carries has none. Wikimedia Maps (`maps.wikimedia.org`), where the shapes came from before, does not allow a third-party service to use it (Maps Terms of Use, #2084), and migration 182 deleted what it had returned, the unions built from those shapes, and the readings taken from them (`geo_available`, `geo_similarity`). A region no object draws, such as the Middle East or West Africa, is given the union of its child regions' shapes when every child holds one from the layer, built in the same refill (`composite_of`, ADR-0159); a region with a child that holds none gets no composite, since a partial union is a wrong outline. The store's other rows are Commons map data files, kept under `commons:<file>` (`getOrFetchCommonsMapGeoshape`): a Wikivoyage `{{mapshape}}` that names a file with `wikicommons=` rather than an item is read from Commons once, with the licence the file declares, and the mapshape match draws it (§ Shape credits). With no shape held, the button answers `shapeUnavailable` and matches the region by its Wikivoyage markers, as Point Match does, and the tree's status line says the region has no shape. Suggestions are automatically accepted/rejected when IoU is high enough (configurable thresholds in `geoshapeCache.ts`).

   **Scope fallback** (ADR-0012): geoshape match searches within the GADM parent that contains the region's geoshape centroid (typically the country-level division). If the centroid falls outside all GADM polygons (island groups, disputed territories), the search returns zero candidates and the backend includes `nextScope: { ancestorId, ancestorName }` in the response. The UI then shows a **"Try wider: `<ancestorName>`"** link inline with the status message. Clicking the link retries the geoshape search with `scopeAncestorId` set to that ancestor (country → continent → world), widening the scope without auto-triggering. The link appears at most 2–3 times before the scope is global.

   **Conflict detection** (ADR-0012): if a covering GADM division is already assigned to a sibling region, the suggestion is annotated with a conflict chip — e.g. **"from Mexico (split Baja California Sur)"** — indicating that accepting this match requires a transfer from that donor region.

5. **Point Match** (scatter plot icon) — fetches Wikivoyage marker coordinates from the region's article (parsing `{{marker}}` and `{{geo}}` templates), then queries GADM using `ST_Contains` to find all divisions containing at least one marker point. Under a matched ancestor it offers the shallowest divisions below that ancestor that hold a point (`buildCoveringSet` in `pointCovering.ts`). A node with no matched ancestor gets the deepest division that holds every point, one for the points under each GADM root (`deepestCommonDivisions`). The unscoped query answers the ancestors of every division holding a point too, since a simplified outline can miss a point its child holds (Calvados one that Caen holds). Unscoped, every division holding a point is a candidate down from the continent. For a point on Tahrir Square that is Africa, Egypt, Al Qahirah and Qasr an-Nil, and only Qasr an-Nil is offered. A leaf whose sights fall in two Cairo districts gets Al Qahirah, and a region whose points span Luxor and Aswan gets Egypt. Offered sets never hold a division beside its descendant (#1623). Only active when `geoAvailable === false` (no geoshape available). Resolved marker points are stored in `region_import_state.marker_points` (JSONB) for later preview. An article Wikivoyage did not give is a failed match, not one that found nothing. A marker with a Wikidata id alone takes its coordinate from the item. Where Wikidata does not answer for one, the match fails and writes nothing: matched by some of its markers, the region would be offered divisions the others rule out. GADM descendants of already-assigned divisions are excluded from candidates. Supports the same **scope fallback** and **conflict detection** as Geoshape Match. The `User-Agent` of every outbound call is built in `backend/src/config/userAgent.ts`; the import's calls use `userAgent()` there. The import's own services — the point matcher, the geocode matcher, the Commons map fetch — carry the `bot` marker wherever they are called from, while a controller's own single fetch does not: the marker describes the traffic, not the click (#864).

Geocode Match, DB Search, AI Match, and Point Match never auto-assign on their own: their results become suggestions for the admin. The geo similarity step that follows them (`computeGeoSimilarityIfNeeded`) scores what the region then holds, and auto-accepts the one suggestion whose IoU rounds to 100 %, alone or beside others, as Geoshape Match does (thresholds in `geoshapeCache.ts`). A region whose suggestions are all rejected that way becomes `no_candidates`, or `manual_matched` while it still holds divisions. Previously rejected suggestions (`region_match_suggestions` with `rejected = true`) are excluded from results.

**The two spatial scorers also run on their own, after the name matcher** (#622). The name matcher gives up where names diverge, yet a node such as Kabardino-Balkaria still carries its own Wikidata item (Q5775) in `region_import_state.source_external_id`. So `runMatchingPolicy` (`services/worldViewImport/index.ts`), which an import, a re-match and the Wikivoyage extraction all go through, ends with `runSpatialPass` (`spatialPass.ts`). That pass takes every leaf the policy left `no_candidates` or `needs_review` that carries a Wikidata id, one at a time:
- **Geoshape Match** runs first (`geoshapeMatchRegion`).
- **Point Match** runs only where no geoshape could be had (`geoshapeUnavailable` on the geoshape result, the case its button is for), and is followed by a one-second pause, since it reads a Wikivoyage page and Wikidata coordinates.
- **Geo similarity** follows on every leaf the pass reaches, whether or not either scorer added to it (`computeGeoSimilarityIfNeeded`, `geoshapeCache.ts`, the step the buttons take), so a single suggestion the name matcher left is scored too. It auto-accepts under the same IoU thresholds: the one suggestion whose score rounds to 100 %, whether it stands alone or beside others (#1629). The *Handle as grouping* button scores the children it leaves for review the same way, a single suggestion included (`runGroupingGeoComparison` in `matcherGrouping.ts`).

The pass changes when the scorers run, not how they decide: rejected suggestions and divisions already assigned stay out because the scorers exclude them. A leaf whose scoring throws is left as the name matcher left it. A leaf is read again before it is scored and skipped unless it is still `no_candidates` or `needs_review`: the list is read once, the pass can run for hours, and the review stays editable meanwhile.

- **Pacing.** After each leaf the pass waits as long as that leaf took, up to `MAX_PAUSE_MS`, and at least `POINT_PAUSE_MS` after a point fallback. A shape held in `wikidata_geoshapes` costs milliseconds and waits almost nothing. The work that leaves the machine waits its own length: a point fallback's Wikivoyage page.
- **Cancel.** A cancel during the pass stops the scoring and nothing else. The policy's results are written by then, so `runMatchingPolicy` answers `{ cancelled: false }`, the caller finishes the run, and the import goes to `reviewing` rather than staying in `matching`. Only a cancel the policy itself saw cancels the run.
- **Reporting.** The pass writes "Spatial pass: N of M leaves with a Wikidata id" on the status line, which the Wikivoyage extraction mirrors onto its own, and counts in `matchTotal` / `matchDone`, which the import panel's bar draws only for a policy that does not count countries. Afterwards it puts the policy's own message back and adds one sentence to the completion message (`spatialSentence`): how many leaves it gave suggestions, how many it auto-accepted, and where a cancel stopped it.

**A container's descendants are matched by name inside the container.** Auto-resolving a container's leaves and a smart flatten's match of its unmatched descendants both search by trigram. They search only among the members of the region's nearest matched ancestor and everything GADM holds under them (`descendantSearchScopes`, `services/worldViewImport/dbSearchMatcher.ts`). The walk up skips ancestors with no members. A worldwide search proposed namesakes: "Northern Benin" found Sudan's Northern state, and "Southern Benin" a province of Zambia (#1035). A generic name with no match inside the container is left unmatched. A region with no matched ancestor still searches the world, since there is nothing to scope it by. The scope follows GADM's tree, and the loader files a territory under its sovereign (Åland under Finland, Svalbard and Jan Mayen under Norway, Christmas Island under Australia), so a hierarchy that lists it under that country still finds it. A territory GADM files under the wrong sovereign is searched for there too: the Faroe Islands under Norway (#1048). Each ancestor's subtree is walked once and shared by the regions under it.

### Accept-With-Transfer (ADR-0012)

When a suggestion carries a conflict chip, accepting it is a two-stage flow:

1. **Preview**: clicking Accept (or the map icon) calls `POST /transfer-preview` and opens the Division Preview Dialog in **transfer preview mode** — a full-width three-layer map showing:
   - **Red** — the donor region's full geometry (the sibling that currently owns the division)
   - **Orange** — the moving divisions (what would be transferred)
   - **Dashed blue** — the target region outline (the Wikidata geoshape of the region being matched)

2. **Accept Transfer**: clicking "Accept Transfer" in the dialog calls `POST /accept-with-transfer`. This atomically:
   - `transferType = "direct"`: removes the division from the donor's `region_members`
   - `transferType = "split"`: leaves the GADM parent in the donor; only the listed child divisions move
   - Adds the divisions to the target's `region_members` and sets `match_status = 'manual_matched'`
   - Clears both donor's and target's geometry in the same transaction, through the member trigger on the rows that moved (ADR-0068)

If multiple suggestions all have conflicts (e.g. after a wide-scope geoshape match), the **"Accept all N"** button becomes **"Preview transfer (N)"** — opening the same preview dialog for the batch.

### Additional Per-Region Actions

- **Reset Match** (restart icon) — clears all suggestions, rejections, and assigned region_members for a region, resetting it to `no_candidates`. Useful when cached suggestions from a previous search pollute results or when starting fresh after a bad match.

- **Reject Remaining** (red text button) — bulk-rejects all remaining suggestions when a region already has at least one accepted division. Saves clicking reject on each suggestion individually.

### Undo for Destructive Operations

Six tree operations are destructive and support undo — one arm of `dispatchUndo`
(`wvImportHierarchyController.ts`) each:

- **Dismiss children** — deletes all descendant regions and their members, making the parent a leaf
- **Prune to leaves** — deletes every grandchild and deeper, making the direct children leaves
- **Smart flatten** — deletes all descendants and absorbs their divisions into the parent
- **Handle as grouping** — clears the parent's match and re-runs matching on children, overwriting their state
- **Collapse to parent** — clears every descendant's suggestions and members, keeping the regions, and re-searches at the parent
- **Auto-resolve children** — assigns divisions to the children in one pass, overwriting what they held

After any of them succeeds, a **Snackbar** appears at the bottom with an "Undo" button (15-second auto-dismiss, clickaway-resistant). Clicking Undo restores:

- **Operations that deleted regions** (dismiss, prune, smart flatten): re-inserts the deleted regions (parent-first for FK ordering) and restores their `region_import_state`, `region_match_suggestions` and `region_members`; smart flatten also restores the parent's members, which it had absorbed
- **Operations that only rewrote members** (grouping, collapse, auto-resolve): restores each child's original `region_import_state`, suggestions and `region_members`, and the parent's state and members

A restored region arrives with **no geometry**, which is what puts it and every
ancestor of it back into the next run's closure — see
`import-review-tree-ops.md` § *What a tree operation leaves stale* for why that
makes undo self-healing on the first three. The last three restore members, and the member trigger clears their regions as they do (ADR-0068).

Implementation: **in-memory** undo store (`Map<worldViewId, UndoEntry>`), one entry per world view (last operation only). The snapshot captures all affected table rows before the destructive transaction. After a successful undo or a new destructive operation on the same world view, the previous undo entry is discarded.

### Division Preview Dialog

Clicking the map icon on any suggestion or assigned division opens a preview dialog showing the GADM division polygon on an interactive map. The dialog supports three modes depending on available data:

1. **Region map image** (`regionMapUrl` present, and one `toThumbnailUrl` will draw) — widens to `md`, shows the Wikivoyage region map image on the left and the GADM polygon on the right. ~1,066 regions have static map images.

2. **Marker points fallback** (no `regionMapUrl`, `markerPoints` present) — widens to `md`, shows two maps side-by-side:
   - **Left map**: orange circle markers from Wikivoyage `{{marker}}`/`{{geo}}` templates, labeled "Marker points (N)", framed through `frameGeoJson` with `maxZoom: 8`, so a single marker still shows where it sits (#672)
   - **Right map**: GADM division polygon
   - `markerPoints` are stored in `region_import_state.marker_points` (JSONB) after a Point Match operation and returned with the tree API

3. **GADM only** (none of the above available) — for a region with a Wikidata id, widens to `md` with a *No source map available* panel on the left, which says that neither a region map image nor marker points exist and that the region's shape is not available, beside the GADM polygon; without a Wikidata id, a single map at `sm` width, no labels

4. **Transfer preview** (ADR-0012) — triggered when a suggestion has a conflict chip. The dialog receives a `GeoJSON.FeatureCollection` with role-tagged features instead of a plain geometry. It shows a full-width single map with three layers:
   - **Red** (filled + outline) — `role: "donor"` — the donor region's full geometry
   - **Orange** (filled + outline) — `role: "moving"` — divisions that would be transferred
   - **Dashed blue** (line only) — `role: "target_outline"` — the Wikidata geoshape of the region being matched
   A colour legend is shown under the map, with the credit of the drawn outline under it (`credits` on the answer, § Shape credits). The Accept button becomes **"Accept Transfer"**; Reject and Accept-and-reject-rest are hidden in this mode.

This helps the operator visually verify whether a suggested GADM division matches the Wikivoyage region's expected boundaries.

### AI-Assisted Batch Re-matching

The bulk "AI Match" button triggers batch re-matching for all unresolved regions (`needs_review` + `no_candidates`). Sends batches of 25 to OpenAI with the same alternate-names support, each through `chatCompletion()` with an output cap of 4,000 tokens and its own row of the usage log (`matching`); once the AI spending limit refuses a batch the run stops there (§ What the AI calls cost, and the spending limit). For leaf regions, high-confidence AI matches are auto-assigned; medium-confidence get added as top suggestions. Non-leaf regions always get `suggested` status regardless of AI confidence.

The model's JSON is read key by key (`aiMatchResultsOf` in `aiMatcher.ts`) before the apply step sees it: an entry whose `regionIndex` is not one of the batch's or whose confidence is not `high`, `medium` or `low` is dropped, and a name that is not a string is left out, so an answer of the wrong shape costs that entry rather than rolling back the batch and failing the run. A `divisionId` is kept only when it is one of the candidates the prompt offered that leaf: the auto-assignment of a high-confidence leaf has no admin's accept in front of it, so the model reaches a division it was not offered only by name, through the same exact and trigram lookup (`aiMatcherApply.ts`) a matcher's name goes through.

Cost: ~$0.05-0.20 for all unresolved leaves in a typical import.

## Wikivoyage Extraction Service

`backend/src/services/wikivoyageExtract/` — TypeScript service that reads the Wikivoyage region hierarchy from the kept copy of English Wikivoyage, enriches it with Wikidata IDs, then imports and matches via the worldViewImport service.

### Service Architecture

```
backend/src/services/wikivoyageExtract/
├── types.ts              — ExtractionProgress, ExtractionConfig, TreeNode, PageData
├── pageCopy.ts           — PageCopy: the kept copy of English Wikivoyage, titles normalised and redirects followed
├── sections.ts           — An article's sections, read from its wikitext
├── fetcher.ts            — WikivoyageFetcher: one region's live page, for the AI review of its children
├── parser.ts             — Pure wikitext parsing (Regionlist, map images, bullet links)
├── htmlEntities.ts       — A region name as a traveller reads it: references decoded, direction marks dropped
├── treeBuilder.ts        — Recursive tree builder over the copy + parser
├── wikidataEnricher.ts   — Wikidata IDs from the copy onto the tree
└── index.ts              — Service entry: start/status/cancel + full pipeline
```

### Pipeline Phases

1. **Extraction** (`status='extracting'`) — recursive tree build from the kept copy of English Wikivoyage (§ The copy the extraction reads)
2. **Enrichment** (`status='enriching'`) — each node's Wikidata item, the one the copy keeps for the page its title names through its redirects (`wikibase_item`). IDs stored as `wikidataId` on each node
3. **Import** (`status='importing'`) — calls `importTree()` directly from `worldViewImport/importer.ts`
4. **Matching** (`status='matching'`) — goes through `runMatchingPolicy(defaultMatchingPolicy('wikivoyage'), …)` from `worldViewImport/index.ts`, like every other path; it does not name a matcher of its own

Progress is forwarded from import/matching phases to the unified `ExtractionProgress` object.

### Wikitext Parsing

All parsing logic is in `parser.ts` as pure functions:

| Function | Purpose |
|----------|---------|
| `findRegionsSection(sections)` | Find "Regions" section index from section list |
| `extractAllWikilinks(text)` | Extract all `[[Target]]` links, skip namespace links; a section link `[[#Greater Newcastle]]` names its section's title |
| `parseRegionlist(wikitext)` | Parse `{{Regionlist}}` → mapImage + regions + extraLinks |
| `extractFileMapImage(wikitext)` | Three-pass map image detection (strong → weak → SVG fallback) |
| `extractImageCandidates(wikitext)` | Collect up to 15 plausible map candidates |
| `parseBulletLinks(wikitext)` | Extract links from `* [[Link]] — desc` format |
| `classifyMultiLink(links, rawText)` | Classify conjunction / possessive / parenthetical patterns |

### Region map extraction

Map URLs are extracted from two sources (in priority order):

1. **`regionmap=` inside `{{Regionlist}}`** — e.g. `|regionmap=Algeria regions map.png`. Converted to `Special:FilePath/` URL.
2. **`[[File:...]]` tags in the Regions section** (fallback) — many pages place the map image outside the template. The parser matches filenames containing `map`, `region`, `district`, or `province` keywords, while skipping flags, coats of arms, banners, locator maps, and logos.

### Map image candidates

Auto-detecting the correct map image from `[[File:...]]` tags is error-prone (false positives from photos, false negatives from missed maps). To solve this, the parser collects **all plausible image candidates** (up to 15 per region) alongside the best-guess `regionMapUrl`.

`extractImageCandidates()` applies only a minimal hard-skip list (`flag`, `coat`, `seal`, `emblem`, `logo`, `icon`, `banner`, `wikivoyage`) — much broader than the map detection algorithm. Candidates are collected from the Regions section first, then merged with full-page candidates (deduplicated).

The admin reviews candidates via a **picker dialog** in the match review tree:
- **Image button** (camera icon) appears on tree rows with more than one candidate
- **Warning color** when unreviewed, **success color** after admin confirmation
- **Preview interception** — clicking a division preview on an unreviewed region opens the picker first
- **Picker dialog** shows a 3-column thumbnail grid; admin selects the correct map or marks "none are maps". Each candidate is drawn through `toThumbnailUrl` (`frontend/src/utils/imageUrl.ts`), like every other stored picture, and a candidate it refuses is not offered at all: anything but an absolute http(s) url on a Commons host, a file on `upload.wikimedia.org` outside `/wikipedia/commons/`, a url that does not name a picture file — which the parser can produce, since `extractFileNames` keeps any format and a `[[File:Map of X.pdf]]` is built into a Commons url like any other — or the `/wiki/File:` page *about* a file, which ends the way a picture ends and answers HTML, and which is exactly what pasting from Commons' address bar into `regionMapUrl` or `mapImageCandidates` produces (the format doc's example uses the `Special:FilePath` form for that reason) (ADR-0043). A picture no `<img>` may draw is not a map to choose. The same function sizes the map in every dialog that shows it beside a division (`?width=500`, which is what those dialogs used to append by hand), and `extractImageUrl` judges it, unsized, for the editor's image overlay (#694)
- Selection saves `region_import_state.region_map_url` and sets `map_image_reviewed = true`
- "None are maps" clears `regionMapUrl` and marks reviewed

API: `POST /api/admin/wv-import/matches/:worldViewId/select-map-image` with `{ regionId, imageUrl }`. `imageUrl` is held to the absolute-http(s) rule and then compared, as sent, against the candidates list — judged but not rewritten, because a candidate stored before the rule may carry a non-ASCII file name that normalising would percent-encode, and a pick names a row in that row's own spelling.

### Map image credits

A region's map is a Commons file, most often CC BY-SA and drawn by one of Wikivoyage's mapmakers — the Algeria map is Peter Fitzgerald's, under CC BY-SA 4.0 — and the licence asks that the author is named wherever the work appears, the admin's screens included (ADR-0043). So every admin surface that draws a region map draws it with its credit under it: the picker's candidates, the Division Preview dialog, the CV match review, the Smart Flatten preview, Smart Simplify, Gap Analysis, Overlap Resolution, and the reference map of Create Subregions, laid over the map or beside it.

The credit is read from Commons' `extmetadata` (`fetchCommonsCredits`, the read every synced picture's credit comes from) the first time a dialog draws the file, and kept on its `region_map_images` rows as `image_credit`, in the shape of an experience's `metadata.imageCredit`. The import itself does not ask: it holds thousands of candidates, and only a drawn one owes a line. `POST /matches/:worldViewId/map-credits` (`wvImportMapCredits.ts`) takes the addresses a dialog is about to draw, at most 50 (a region can hold 31 candidates, and Commons answers 50 files in one request), answers the stored credits, asks Commons once for the rest with a 5-second limit and stores what came back. An address no region of the world view holds is left out of the answer, so the endpoint is never a way to make the server fetch an arbitrary file; a credit Commons did not give in time is answered as null and not stored, so the next draw asks again. A credit is the file's, not the region's: a region with no map of its own draws its parent's, and it is asked for by address. So a region's own map always has a row: an imported tree that names a region's map without listing it among the candidates has it added to them (`insertRegion` in `importer.ts`).

The frontend draws a map through `RegionMapPicture` (`frontend/src/components/admin/RegionMapPicture.tsx`): the picture sized by `toThumbnailUrl` and its `ImageCreditLine`, together or not at all, a failed load held by address as `PictureWithCredit` holds it. `useRegionMapCredits` is the read behind it, which the picker uses for its grid, and `RegionMapCreditLine` is the credit alone, for the reference map. That map is kept as bytes (`region_image_overlays`, ADR-0113), so it also keeps the address it was loaded from (`source_url`) and is credited by that file; an image an admin uploaded keeps none and carries no line.

### Shape credits

A Commons map data file is its author's work under the licence it declares, and the licence asks for the credit wherever the shape is shown, the admin's screens included, as a region map's does (§ Map image credits) and a site's outline's does (ADR-0059 decision 3). `Data:North_Sea_Coast_region.map` declares ODbL and says it is based on OpenStreetMap data. So the store keeps a shape with its credit: `getOrFetchCommonsMapGeoshape` reads the file through Commons' Action API (`action=query&prop=revisions`, the file's page content), which answers the shape together with its `license` and `sources`, and stores both beside the geometry (`licence`, `attribution`, the sources' wikitext reduced to plain text). A file that declares no licence is kept as no shape, and the schema refuses a held shape without one (`wikidata_geoshapes_credit_presence`); migration 187 deleted the files stored before the licence was read, so the next match reads each again. A file Commons is too busy to answer (429, 5xx, or a refusal such as `maxlag`, which the API answers with HTTP 200 and an `error` body) is not stored, so the next match asks again. Neither is one whose read timed out or was cut, or whose answer did not fit (`external-services.md` § How an answer is read).

A shape kept under an item's QID was cut from the OpenStreetMap layer (§ Geoshape Match) and is OpenStreetMap's work under ODbL: it is stored with the licence `ODbL-1.0`, and its credit is "© OpenStreetMap contributors", linked to OpenStreetMap's copyright page (`shapeCredit`). A map that draws several such shapes credits OpenStreetMap once (`shapeCreditsFor`).

`shapeCredit()` (`backend/src/services/worldViewImport/shapeCredit.ts`) turns a stored row into the credit a screen shows: the file's page, linked, its licence and what it was drawn from. Every answer that draws a stored shape carries it beside the shape, and `ShapeCreditLine` (`frontend/src/components/admin/ShapeCreditLine.tsx`) draws it beside the map, and only where the map draws the shape. It sits under the map on the coverage comparison (`CoverageGeometry.geoshapeCredit`) and on the transfer preview of the Division Preview dialog (`TransferPreview.credits`). On the Wikivoyage map of the colour match (`wikivoyagePreview.credits`) it sits above the map, since that strip of maps clips whatever hangs below one, and lists one entry per file the map draws.

### Link validation and missing pages

Wikivoyage `{{Regionlist}}` templates sometimes list sub-regions that don't have their own articles. This happens in three ways:

1. **Plain text names** (no `[[wikilink]]`) — the editor didn't create a link because no article exists. Example: `regionNname=Santa Luzia` (uninhabited island). These become **grouping nodes** if they have `regionNitems`, otherwise they're dropped.
2. **Multi-link names** (multiple `[[wikilinks]]`) — classified by pattern:
   - **Conjunctions** (`[[France]] and [[Monaco]]`, `[[A]], [[B]]`, `[[A]] / [[B]]`) — grouping nodes whose children are the linked pages
   - **Possessive** (`[[Russia]]'s [[North Caucasus]]`) — single link to the last page (qualifier is context only)
   - **Parenthetical** (`[[Falster]] ([[Gedser]], ...)`, `[[Apulia]] ([[Italian]]: Puglia)`) — single link to the first page (parenthetical links are context/cities, not sub-regions)
3. **Section links** (`[[#Greater Newcastle]]` on Hunter) — a region described on its parent's own page. The name is the section's title, without the `#`, and the region is a leaf of its parent with no page of its own, so no source (`RegionEntry.section`): its title is never followed, since it may name another article, as Kef's disambiguation would under Saharan Tunisia; no reader of a region's source (the point matcher, the review markers, the children review) takes the parent's page for its own; and it takes no Wikidata item, since the title's redirect leads to the parent's. A section link among several names, piped or not, reads without its `#` too; in a bullet list, which carries no flag, the title is followed as a link.
4. **Red links** (`[[wikilink]]` to a non-existent page) — the editor intended to create an article but hasn't yet. These are **individually skipped** at build time when `build_tree()` returns `"missing"`.

A name is stored as a traveller reads it (`readableName`, `htmlEntities.ts`): its HTML character references are decoded, so `Abitibi-T&eacute;miscamingue` is Abitibi-Témiscamingue, linked, plain or a map shape's title, and its direction marks go, as the U+200E after Rheingau in Hesse's list; a reference it cannot read stays as written.

The script handles each type independently: grouping nodes are always processed (their children are the linked items), and red links are individually dropped without affecting valid siblings. This means a Regionlist with 10 entries where 2 are red links will produce 8 children, not 0.

After filtering, the tree contains ~5,800 regions (including duplicates from multi-parent regions like Caucasus, Egypt, Russia appearing under multiple continents). Countries with partial coverage (some subregions lacking Wikivoyage articles) can be simplified in the match review UI using the "Dismiss subregions" button.

### Multi-parent regions

Some regions belong to multiple continents on Wikivoyage (e.g. Caucasus under both Asia and Europe, Egypt under Africa and Middle East, Russia under Asia and Europe). The script uses **per-branch ancestor tracking** instead of a global visited set, so the same page can appear with its full subtree under multiple parents. Cycles are still prevented — if a page appears in its own ancestor chain, it's treated as a self-referencing leaf.

After import, each instance is a separate region in the database. Match decisions can be reviewed independently. A **"Sync to other instances"** button (sync icon) appears on matched regions that exist in multiple places. Clicking it copies the `region_import_state`, `region_match_suggestions`, and `region_members` from the source to all other instances sharing the same `source_url`. The button is **grayed out** (with tooltip "Already in sync") when all instances of a URL already share the same match_status and the same set of assigned division IDs.

### Self-referencing regions

Some Wikivoyage pages list themselves as sub-regions (e.g. Moldova lists "Moldova" + "Transnistria"). Others redirect to the parent (e.g. "Coastal Eritrea" → Eritrea). The script detects both patterns and includes these as leaf nodes representing "the rest of" the parent territory.

### AI Extraction Interview

When the extraction AI is uncertain about a page (e.g. ambiguous region/city distinction, low subregion page coverage), the page is queued for an admin interview. The interview AI (`backend/src/services/wikivoyageExtract/aiInterviewer.ts`) reads existing learned rules, formulates **one** structured question with 2–4 clickable options plus "Other", and surfaces a recommendation. Two outcomes per page:

1. **Generic rule (soft, global), proposed** — `processAnswer` proposes a sentence-long rule when the answer generalizes ("Cities should always be leaf nodes"). Rules dedupe against existing ones via the interview AI's prompt: contradicting answers supersede the older rule, aligned answers produce no new rule. The answer alone writes nothing to `ai_learned_rules` (#2926): `handleAnswerAction` holds the proposal in a store of its own (`services/wikivoyageExtract/proposedRules.ts`), with the context it would be saved under (the page, the question and the answer) and an id from one counter for the process, seeded from the clock so it does not repeat after a restart, since question ids restart at 1 in every run. The answer's response returns its words as `proposedRule`, and the status lists every waiting one as `proposedRules`, whatever run proposed it, so a reload, the run's removal from memory five minutes after it ends and a new run all leave it in view. `ProposedRulesList.tsx` shows each at the top of the import panel in an editable field. Only *Save this rule* writes it (`save_rule`, the admin's words held to the bound of a typed rule, `learnedRuleTextSchema`), and *Discard this rule* drops it (`discard_rule`). A rule stays listed while its save is written (`beginSave`, `endSave`), and a second save or a discard of it is refused meanwhile, so a double click saves once; a failed write leaves it waiting, with the admin's card and edit still on screen. A proposal waits until the admin saves or discards it, or until the server restarts: the store is the server's memory, like the runs, and a restart drops it unsaved. Saved rules inform future recommendations but never bypass the admin.
2. **Page is final** — `applyAnswerResult` in `wikivoyageExtractController.ts` re-extracts the page once with the interview model's guidance (`reExtractGuidance`), then marks the question resolved unconditionally. The guidance is the model's wording of the admin's answer, so the re-extract's prompt labels it "RE-EXTRACTION GUIDANCE (proposed by a model from the admin's answer …, not the admin's own words …)" and quotes it between `<<<` and `>>>` through `sanitizePromptText()`, cut at 2000 characters, as it quotes the page. Even if the re-extraction surfaces fresh uncertainties about the same page, the admin is **not** asked again. This prevents the "same question in different words on every retry" loop.

**The answer reaches the tree.** The walk does not wait for the admin. It builds the page's node from the regions the page had when the question was queued (`queuedRegions`) and carries on. `buildTree` records on the question every node it builds for that page (`nodes`), each with a rebuild under the depth, ancestors and country context that node was built under; a page can sit under more than one parent. Once the questions are resolved, `applyAnsweredRegions` (`treeBuilder.ts`) compares each answer's regions with the queued ones. Where they differ, it rebuilds every node of that page the tree still holds, fetching the pages it has not read (#368). An answer that collapses three regions into two imports two, and one that leaves no regions makes the page a leaf. A rebuild walks the page's children again, and a page reached again in the run is never handed to the model a second time. It is built from the admin's answer if there is one (logged as an `admin_answer` decision), otherwise from the regions its still-open question was queued with, otherwise from what the model settled for it the first time (`progress.modelRegions`). So each page gets one question. A node a parent's rebuild detached is left alone. A rebuild can still reach a page the walk never visited that the model is unsure of. That page queues a question of its own. An answer can also come in while a rebuild is fetching pages, after its question was passed over as open. So the wait repeats until no question is open and a pass over the answers rebuilds nothing, and the step that shows the wait opens the first time any question is open. The world view's region count is taken after the answers are applied. A page that got no node is left alone except in the leaf case, where it is found by its title.

The endpoint is `POST /api/admin/wv-extract/answer` with `{ questionId?, operationId?, action: 'answer' | 'accept' | 'skip' | 'delete_rule' | 'save_rule' | 'discard_rule', answer?, ruleId?, ruleText?, proposalId? }`. `questionId` names a question of the latest run, the one the status shows (`findPendingQuestion`), and is required by every action but the last two; `operationId`, which the panel sends, names the run the question was shown from, and once another run has started the question is not found, so a tab still showing a cancelled run never answers the new run's question of the same number. `delete_rule` (with `ruleId` required) re-formulates the current question after removing a rule the admin disagrees with. `save_rule` (with `ruleText` required) and `discard_rule` settle the rule an answer proposed, named by `proposalId`, and answer 404 when none waits under it: it was saved, discarded, or lost to a restart.


## API Endpoints

### Wikivoyage Extraction (`/api/admin/wv-extract/`)

All require admin auth: each route is declared `admin` in `backend/src/routes/adminImportRoutes.ts` (ADR-0071).

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/start` | Start Wikivoyage extraction + import pipeline; 409 while one runs or while no copy of English Wikivoyage is kept |
| GET | `/status` | Poll extraction progress (includes importedWorldViews, and `copy`, the date of the copy the next extraction reads, null while none is kept), with `operation` (`OperationProgressAnswer`, #1356): six steps, reading the hierarchy (against the estimated region count), waiting for the answers to the AI questions (a person answers them), reading the Wikidata ids, creating the regions, then the import's two match steps as steps 5 and 6 (`runMatchingPolicy`'s `steps`) |
| POST | `/cancel` | Cancel running extraction |
| POST | `/answer` | Answer, accept or skip a page's pending question, delete a rule it leaned on, or save or discard the rule an answer proposed |

Every call `frontend/src/api/admin/wikivoyageExtract.ts` makes answers through a schema in `backend/src/api/responses/wikivoyageExtract.ts` (ADR-0066). A pending question and the regions extracted from its page are read key by key in the controller (`interviewQuestionOf`, `regionPreviewOf`), so what a model or the service adds to them stays on the server. `InterviewQuestion` and `RegionPreview` are the schemas' types in the service too (`services/wikivoyageExtract/types.ts`).

### AI tools (`/api/admin/ai/`)

All require admin auth. Every call `frontend/src/api/admin/ai.ts` makes answers through a schema in `backend/src/api/responses/adminAi.ts` (ADR-0066).

| Method | Path | Answers |
|--------|------|---------|
| GET, PUT | `/settings`, `/settings/:key` | `AISettings`: the settings and the priced models they can name; `AISettingSaved`. A key is a feature's model (`model.<feature>`, `MODEL_FEATURES` in `@tyr/shared/aiSettings`) taking a priced model OpenAI has not retired, or `cv_pipeline_implementation` taking `javascript` or `python`; anything else is refused with 400 (`requireSettingValue`, `services/ai/modelChoice.ts`, #2931). The read also answers each feature's default (`defaults`) and the chosen models OpenAI has retired (`retired`, #3140) |
| GET | `/usage` | `AIUsageSummary`: cost today, this month and in all, by feature and model, the spending limits, and the spend they are held to with Jev's added (`limitedSpend`, #2955) |
| PUT | `/spending-limits` | `AISpendingLimits`: the day's and the month's limit in US dollars as they now stand, null for none |
| POST | `/update-pricing` | `PricingUpdated`: models whose price changed, models added, models priced |
| GET, POST, DELETE | `/rules`, `/rules/:id` | `LearnedRules` (learned and built-in), `LearnedRule`, `LearnedRuleDeleted` |
| POST | `/rules/review`, `/rules/apply-review` | `RuleReviewResult`, `ReviewSuggestionApplied` |
| POST | `/hierarchy-review/:worldViewId` | `HierarchyReviewResult`: the report, its actions and what it cost |

#### What the AI calls cost, and the spending limit

Every OpenAI and Anthropic call writes its row of `ai_usage_log` (`logAIUsage`, `services/ai/aiUsageLogger.ts`): the feature, the model, the tokens and the cost in US dollars, priced by `pricingService` and Claude's by `CLAUDE_USD_PER_MILLION_TOKENS`. Most write one row per call or per request. A route that asks twice logs its first call as soon as it answers, before the second asks: the children review's audit before its enrichment (`reviewRegionChildren`), the full-tree hierarchy review's first pass before its second (`runFullTreeReview`), and each batch of the editor's batch group suggestion before the next (`suggestGroupsForMultipleRegions`). So a second call that fails, or that the limit refuses, leaves the first counted, and the limit's check before the second reads it. The dedication pair of the Public art and Monuments & memorials run writes one per model every `LOG_EVERY_CALLS` calls of a pass and one for the rest at its end (`leadDedicationModels.ts`), so a long pass's spend is on the page while it runs. `GET /usage` sums the rows since midnight and since the first of the month in the database's time, the same sums the limit reads (`getSpendSoFar`).

The calls go through three doors, and nothing else calls a model's SDK (`modelCallDoors.test.ts`): `chatCompletion()` for every OpenAI chat call, the vision match and the import's AI match included, with its timeout and its retry without an unsupported parameter; the web search (`callResponsesAPIWithWebSearch`); and Claude's half of the dedication pair (`claudeModel`).

**A retired model** (#3140). OpenAI's model list (`GET /v1/models`) gives a model's `shutdown_date` once one is set; on 2026-12-17 it was 2027-01-14 for gpt-4.1, gpt-4.1-mini, gpt-4o and gpt-4o-mini, and gpt-5-mini and o4-mini were no longer listed at all. The backend reads the list at start, and again when AI Settings is opened and the last read is over an hour old (`readModelListIfStale` in `openaiShared.ts`). A model is retired from its shutdown date, or once the list no longer holds it (`isRetiredModel`, `services/ai/modelRetirement.ts`); before any read answered, none is. A retired model is offered nowhere: not in AI Settings, not in the editor's lists, and a setting naming one is refused. An admin's earlier choice of one stays stored and is shown as retired under its feature, which runs on its default until another is picked (`getModelForFeature`, `featureModel.ts`). The defaults are current models with no shutdown date: gpt-5.4-mini for every feature with no default of its own (`DEFAULT_MODEL`), the CV cluster match and the import's AI matcher, gpt-5.4 for the editor's dialogs and the vision match's fallback, and gpt-6-luna for the dedication reader. Only the dedication reader's was measured (#3086); the rest are the current model of the retired one's tier, with no sample to measure on. How a default is chosen and when it moves is ADR-0265: by a measurement on the feature's own sample, recorded on the issue that moves it, before the provider's shutdown date or for a measured gain.

**The spending limit** (#2930) is two AI settings, `spending_limit.day_usd` and `spending_limit.month_usd`, in US dollars, which the *Spending limits* card of the AI Settings page sets or clears through `PUT /spending-limits` (`AISpendingLimitsCard.tsx`; `aiSpendingLimitsBodySchema`: an amount from 0 to 1,000,000, or null). Neither is set on a new deployment, and an unset limit is none: the amount is the maintainer's to choose. Each door calls `assertWithinSpendingLimit()` (`services/ai/spendingLimit.ts`) before it sends anything. With no limit set it reads only the cached settings. With one set, it sums the spend so far, Jev's included (`getJevSpendSoFar` in `services/jev/jevSpend.ts`, read from the rows of its six suggestion tables, #2955), and throws `AISpendingLimitReached` once today's or this month's spend has reached its limit, naming the month where both are reached. The settings are cached for 60 s in each process (`aiSettingsService.ts`), so a change made in another process reaches it within a minute. A stored value that is no amount reads as no limit; the generic `PUT /settings/:key` writes neither limit (#2931).

What a refusal does:

- **A route** answers 429 with `code: 'spending_limit'` and the sentence "This month's AI spending limit is reached. An admin can raise it under AI Settings." (or today's). The editor's AI assist (`modelFailure`), the AI geocode, the import's single match, cluster match, children review and vision match, and the hierarchy and rule reviews pass it through rather than turning it into their own 500.
- **The import's AI match** stops at the batch refused: it asks about no other batch, keeps what the earlier batches applied, and ends `failed` with the limit and how many leaves it asked about in its status.
- **A kind's run** asks the dedication pair about no lead after the first refusal (`reader.refused` in `leadDedication.ts`): every lead still to ask is unread, as a failed call's is, so each place's line stands, and the run goes on. Its visit questions ask Jev about no place after the first refusal (`visitQuestionsOf`): a place already read is still asked of a curator, the rest are left for the next run, and the run's line says how many and which limit.
- **Jev** is asked the limit once per ask, before its first call (`askJevChoices`): an ask long enough to take several calls finishes the calls it started. A curator's card past the limit shows no Jev reading, as on a deployment without Jev.
- **The Wikivoyage extraction** has each page's call refused before it is sent. The page falls back to the deterministic parser, as on any failed call, and the run goes on.

What it does not hold: the calls already in flight when the spend reaches a limit are answered and paid for, since the check reads what is logged; so are a dedication pass's last calls not yet logged, at most `LOG_EVERY_CALLS` a model. Nor is a call whose usage row could not be written: it was paid for, but the sums, the page's and the limit's, miss it. Jev's spend is counted, at about $0.00003 for a call of one question (`JEV_USD_PER_MILLION_INPUT_TOKENS`): the *Spending limits* card shows the spend the limits are held to, Jev's included (`limitedSpend`), while the usage dashboard's sums are the logged calls' and Jev's has its own card (`GET /api/admin/jev/usage`).

What a model writes is read key by key before it is answered. A rule review's suggestion names a learned rule by its number in the prompt, which is mapped back to its id (`suggestionOf` in `ruleReviewService.ts`), and its replacement text, applied on the admin's click, is held to the bound of a typed rule (`LEARNED_RULE_TEXT_MAX` in `types/learnedRuleSchemas.ts`). A hierarchy review's action type the model made up is `other`, and an action with no id is `action-N` by its place in the list (`hierarchyActionOf` in `aiHierarchyReviewController.ts`). The report itself is markdown the model wrote, and the drawer that shows it (`AIReviewDrawer.tsx`) draws no image from it, since an image's URL is fetched from its host when the drawer opens, and sends every link through `safeHref`, showing a refused one as its text; a group suggestion's `sources` are linked the same way in the AI assist tab (`AIDivisionList.tsx`). A page's wikitext is quoted as data the same way in the extraction (`extractRegionsWithAI` in `aiRegionParser.ts`): the page's title, its whole section and the names read from it go in the user message between `<<<` and `>>>`, through `sanitizePromptText()` and `sanitizePromptData()` (`openaiShared.ts`), under `UNTRUSTED_DATA_RULE`. What each model call reads and where its answer goes is `docs/security/llm-threat-model.md`.

### WorldView Import (`/api/admin/wv-import/`)

All require admin auth. Every route that answers with a JSON body — the import's start, status and cancel, and the match review's reads, decisions, per-region matchers, tree edits, coverage, finalize and rematch — is declared `admin` in `backend/src/routes/adminImportRoutes.ts` (ADR-0071), with the limiter it had: `expensiveAdminLimiter` on `rematch` and its cancel, and `modelCallLimiter` on the routes that ask a paid model (`docs/tech/rate-limiting.md` § Admin/curator lists them, #2929), none on the rest. The colour-match and coverage streams, the cluster and water-crop images and the review answers are declared `admin` in `backend/src/routes/adminImportReviewRoutes.ts`, with no limiter: the streams say `private, no-cache` (`revalidate`), and the images `private, max-age=300`, since the editor draws one several times over a review.

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/import` | Start import from JSON body |
| POST | `/base-layer` | Start import from the administrative base layer (body: `{ name, providerLabel, maxDepth }`) |
| GET | `/import/status` | Poll progress (shared by every source, including base layer), with `operation` (`OperationProgressAnswer`, #1356): step 1 of 3 creates the regions, step 2 matches by name under the policy, step 3 is the spatial pass, each counted from the import's own counters. The country policy's step counts the countries it matched with no total, since its walk finds them as it goes; a cancel is said from the press |
| POST | `/import/cancel` | Cancel running import |
| GET | `/matches/:worldViewId/stats` | Match statistics |
| GET | `/matches/:worldViewId/tree` | Full hierarchical tree with match statuses |
| POST | `/matches/:worldViewId/accept` | Accept one suggestion (additive — keeps remaining) |
| POST | `/matches/:worldViewId/reject` | Dismiss one suggestion |
| POST | `/matches/:worldViewId/accept-batch` | Accept batch of matches |
| POST | `/matches/:worldViewId/accept-and-reject` | Accept one suggestion and reject the region's other open ones, in one transaction |
| POST | `/matches/:worldViewId/accept-batch-and-reject-rest` | The same for a selection (body: `{ regionId, divisionIds }`): the review's selection toolbar |
| POST | `/matches/:worldViewId/reject-batch` | Reject a selection of a region's suggestions (body: `{ regionId, divisionIds }`) |
| POST | `/matches/:worldViewId/ai-match` | Start AI-assisted re-matching (batch) |
| GET | `/matches/:worldViewId/ai-match/status` | AI matching progress, with `operation`: reading the unresolved leaves, then asking the model about them, counted per leaf |
| POST | `/matches/:worldViewId/ai-match/cancel` | Cancel AI matching |
| POST | `/matches/:worldViewId/geocode-match` | Geocode name via Nominatim, find containing GADM division |
| POST | `/matches/:worldViewId/geoshape-match` | IoU-score GADM divisions against the shape held; with none, match by Wikivoyage markers and answer `shapeUnavailable` |
| POST | `/matches/:worldViewId/point-match` | Parse Wikivoyage marker coords, find containing GADM divisions |
| POST | `/matches/:worldViewId/db-search-one` | DB trigram search for a single region |
| POST | `/matches/:worldViewId/ai-match-one` | AI-match a single region (synchronous) |
| POST | `/matches/:worldViewId/handle-as-grouping` | Drill into children — match them independently against GADM |
| POST | `/matches/:worldViewId/dismiss-children` | Delete child regions, make parent a leaf |
| POST | `/matches/:worldViewId/undo` | Undo the last undoable tree operation — one of the operations listed in § Undo for Destructive Operations (in-memory, last only) |
| POST | `/matches/:worldViewId/sync-instances` | Copy match decisions to other instances of same region |
| POST | `/matches/:worldViewId/reject-remaining` | Bulk-reject all remaining suggestions for a region |
| POST | `/matches/:worldViewId/select-map-image` | Select map image from candidates for a region |
| POST | `/matches/:worldViewId/map-credits` | The credits of the map images a dialog draws (body: `{ urls }`), read from Commons the first time and kept — § Map image credits |
| POST | `/matches/:worldViewId/reset-match` | Clear all match data (suggestions, rejections, members) for a region |
| GET | `/matches/:worldViewId/coverage` | Check GADM coverage — find gap boundaries at every level, with region hints |
| GET | `/matches/:worldViewId/coverage-stream` | SSE streaming version — streams progress through gap finding, sibling match, and ancestor walk |
| POST | `/matches/:worldViewId/geo-suggest-gap` | Geographic suggestion — boundary KNN finds nearest assigned region, returns suggestion + nested context tree (ancestors + children of suggested region) for hierarchy selection (body: `{ divisionId }`) |
| POST | `/matches/:worldViewId/dismiss-gap` | Dismiss a GADM division from coverage checks (body: `{ divisionId }`) |
| POST | `/matches/:worldViewId/undismiss-gap` | Restore a dismissed GADM division to active gaps (body: `{ divisionId }`) |
| POST | `/matches/:worldViewId/approve-coverage` | Approve coverage suggestion — add member or create new region (body: `{ divisionId, regionId, action, gapName? }`) |
| POST | `/matches/:worldViewId/accept-with-transfer` | Atomically transfer conflicting division from donor to target, accept match (ADR-0012) |
| POST | `/matches/:worldViewId/transfer-preview` | Build 3-layer FeatureCollection (donor/moving/target_outline) for conflict preview (ADR-0012) |
| POST | `/matches/:worldViewId/finalize` | Close review — appends `'_done'` to current `source_type` |
| POST | `/matches/:worldViewId/rematch` | **Destructive**: delete every `region_members` row for the world view (manual matches included) and re-run the matcher under the world view's policy. Optional `matchingPolicy` in the body scores the same tree under another. Rate-limited (5/min) — it is long-running and each run destroys the previous one's output |
| GET | `/matches/:worldViewId/rematch/status` | Poll re-match progress, with `operation`: step 1 of 3 resets the match data, steps 2 and 3 as an import's |
| POST | `/matches/:worldViewId/rematch/cancel` | Stop a running re-match (#1613), rate-limited like the re-match; answers whether one was running. A stop while the name matcher runs ends the run `cancelled` with the world view as the reset left it — the matcher writes its results only at its end — and says so; a stop that lands while it is already writing finds its results committed and is taken by the spatial pass, which stops at once (`runMatchingPolicy` reads a cancel as one only where the matcher refused to write, `status = 'cancelled'`); a stop during the spatial pass keeps the name matches and the suggestions already made, and the run completes with where the pass stopped (`spatialSentence`) |
| POST | `/matches/:worldViewId/add-child-region` | Create a new child region under a parent (sets `match_status = 'no_candidates'`) |
| POST | `/matches/:worldViewId/remove-region` | Delete a region from the import tree (with optional child/division reparenting) |
| POST | `/matches/:worldViewId/rename-region` | Rename a region and optionally update its source URL / external ID |
| POST | `/matches/:worldViewId/ai-suggest-children` | AI audit + enrichment + verification — returns `ChildrenReviewed` |

**What the import and the review answer.** The import's start, status and cancel, the match statistics, the match tree, the verdicts on suggestions, instance sync and the transfer answer through schemas in `backend/src/api/responses/worldViewImport.ts` (ADR-0066). The statistics are whole numbers: `COUNT` answers a `bigint`, which the driver sends as a string, so each is cast to `int` in the statement. The tree is one recursive schema, `MatchTreeNode`, and each row is mapped by `matchTreeNodeOf` (`controllers/admin/wvImportAnswerRows.ts`). A row's suggestions and assigned divisions are built as JSON in SQL, and its marker points are stored JSON, so they are read key by key. A suggestion's `path` and `score` are nullable, as their columns are, and its `conflict` is `null` where no sibling holds the division. The import status names each progress key rather than spreading the progress record, and always carries the list of imported world views, empty where there is none. The matchers answer through the same module: the database search, geocode, geoshape and point matches, the single-region AI match, the whole-world-view AI re-match and the re-match. Each suggestion a matcher returns is mapped by `foundSuggestionOf`, and each run's progress names its keys, so the run's internal `cancel` flag stays on the server. No screen calls the whole-world-view AI re-match (`/ai-match`, its status and its cancel); the routes remain for a direct call.

**What the map matching answers.** The calls `frontend/src/api/admin/wvImportCvMatch.ts` makes answer through schemas in `backend/src/api/responses/wvImportCvMatch.ts` (ADR-0066):
- a reviewer's answer to a paused colour-match run (cluster review, water review, alignment) is `ReviewAnswered`;
- the mapshape match is `MapshapeMatchResult`, one of two shapes told apart by `found`. Where nothing was found it is only the reason, and otherwise it is:
  - the page's shapes grouped by colour;
  - the child regions;
  - the division preview and the page's own shapes, both as area features.

  A shape's matched region is sent as its id and name, so the child region's Wikidata id stays on the server;
- the model's reading of the colour clusters is `ClusterRegionSuggestions`, read key by key by `clusterRegionMatchesOf` (`controllers/admin/wvImportCvAnswerRows.ts`):
  - an answer to a cluster nobody asked about, or a second answer to one, is left out;
  - a region name that is not a child region is answered with no region;
  - a child region already given to one cluster is given to no other.

  The call's statistics are its `model`, `promptTokens`, `completionTokens`, `cost` and `durationMs`.

The colour-match stream (`/color-match-stream`) writes each event through `writeEvent()` against one union, `ColorMatchEvent`, told apart by `type`:
- `progress` and `debug_image` follow the run;
- `water_review`, `cluster_review` and `icp_adjustment_available` pause it until the reviewer answers;
- the run ends with `complete`, which carries a `ColorMatchResult`, or with `error`, including when the source-map pipeline throws, so the screen shows the reason rather than a lost connection.

The pipeline's parts take its `SendEvent`, typed with that union. A traced border (`BorderPath`), a cluster's result (`ColorMatchCluster`), a spatial anomaly (`SpatialAnomaly`, also sent by smart simplify) and an adjacency edge are the schemas' types on the server as well. A water review from the Python pipeline is read key by key before it is sent.

**What the tree edits answer.** Every call `frontend/src/api/admin/wvImportTreeOps.ts` makes answers through a schema in `backend/src/api/responses/wvImportTreeOps.ts` (ADR-0066). The plain edits cover:
- removing a region (`RegionRemoved`: kept children, or the whole branch), merging its only child, dismissing its children or pruning to leaves;
- simplifying a region's or its children's members;
- undoing the last undoable edit, whose `operation` is the `UndoOperation` the undo store is typed with;
- resolving a container's unmatched leaves;
- adding, renaming and moving a region;
- a region's hierarchy warnings, members, map image and manual-fix mark.

An edit that runs in a transaction answers after it commits; clearing a region's members is two separate statements, not one transaction. No screen calls the auto-resolve preview (`/auto-resolve-children/preview`), and its answer is declared all the same, as `AutoResolvePreview`.

The edits that propose or reshape more at once answer through the same module:
- **Flattening.** The preview (`FlattenPreviewResult`) and the flatten (`SmartFlattenResult`) run the same name match on descendants without members (`planDescendantMatches`, `controllers/admin/wvImportFlattenController.ts`), which finds the matches and stores none. Where some are left unmatched, either one answers `FlattenBlocked` with their names, and the screen lists them. The blocked outcome is a success answer: an error body carries only its message, so the names would not reach the screen. The preview draws the shape from the members and the planned divisions, and writes nothing. The flatten never writes the matches onto the descendants it is about to delete: it absorbs the planned divisions into the region beside the descendants' members, in the transaction that deletes them and after its undo snapshot. So a flatten that is blocked or fails writes nothing, and *Undo* restores the subregions as they were before, with no match on them (#1097).
- **Collapsing and grouping.** Collapsing a region's children clears their matches and keeps the regions (`ChildrenCollapsed`); grouping matches them as countries (`ChildrenGrouped`).
- **Smart simplify** (`SmartSimplifyMoves`, `SmartSimplifyApplied`). A move is proposed for a GADM parent whose children are all held among the siblings, but split between them. The answer carries the spatial anomalies left by the current assignment.
- **Overlaps between siblings** (`DivisionOverlaps`, `OverlapChildren`, `OverlapResolved`). A GADM child's `areaKm2` is `ST_Area` over the geography divided by 10⁶, since `safe_geo_area` answers square metres.
- **A model's review of a region's children** (`ChildrenReviewed`). The audit and the enrichment are read key by key by `auditOf` and `enrichmentsOf` (`controllers/admin/wvImportChildReviewRows.ts`):
  - an action of an unknown type, one naming no child, or a rename to nothing is left out;
  - a Wikidata id that is not a `Q` number is read as none.

**What the coverage check answers.** Every call `frontend/src/api/admin/wvImportCoverage.ts` makes answers through a schema in `backend/src/api/responses/wvImportCoverage.ts` (ADR-0066).
- **The check.** `CoverageResult` carries the gaps, each with its suggestion and, for a gap with GADM divisions under it, the first level of them (`children`, each a `GapChild` saying whether it has divisions of its own), plus the dismissed gaps. A deeper level is read when the reviewer expands a node, through `GET /api/divisions/:divisionId/subdivisions` (`useGapChildren`), whose page of 1,000 holds every child of any GADM division (the most on 2026-09-28 is 897). The whole subtree of every gap used to come with the answer: on the development database's Wikivoyage import (world view 2, 342 gaps, 176 with divisions under them) that was 8,111,526 bytes of JSON, and one level is 298,478 (#1030).
- **The stream.** The streamed check (`/coverage-stream`) writes each event through `writeEvent()` against `CoverageEvent`: `progress`, then `complete` with the same `CoverageResult`, or `error`.
- **A gap's geographic suggestion.** `GeoSuggestResult` has a `suggestion` of `null` where no assigned division is near. Otherwise it also carries the nearest division, both centres, the distance and the suggested region's ancestry (`RegionContextNode`, recursive).
- **The verdicts and the review's close.** `GapDismissed`, `GapUndismissed`, `CoverageApproved` and `ReviewFinalized`.
- **The geometry the review draws.**
  - Containers' coverage is `ChildrenCoverage`.
  - A region's own, its descendants' and its geoshape's outlines are `CoverageGeometry`, each an `AreaGeometry` or `null`, with the geoshape's credit (`ShapeCredit`, § Shape credits) or `null` where it is not drawn.
  - The divisions between a region and its children are `CoverageGapAnalysis`, with the children's outlines as `SiblingRegionGeometry`.
  - The children's outlines on their own are `ChildRegionGeometries`.
  - Divisions previewed together, or split into their GADM children, are `UnionGeometryResult` and `SplitDeeperResult`, whose `DivisionPreview` holds division shapes and the article's markers.
  - The model's reading of the region's map is `VisionMatchResult`: `openaiVisionMatch.ts` keeps only the whole numbers the numbered map shows, and a `reasoning` that is text.

  The dialogs merge gap outlines into a sibling's on the client, and turf can answer a GeometryCollection there. So the dialogs keep their siblings as `DrawnSiblingRegion` (`CvMatchMap.tsx`), whose geometry is any GeoJSON geometry.

A verdict on suggestions has one writer per rule, whether it is given for one division or for a selection: `acceptDivisionsRejectRest` and `rejectDivisions` (`controllers/admin/wvImportMatchDecisions.ts`), each in one transaction. The single routes (`accept-and-reject`, `reject`) pass one division, and the batch routes pass the selection. After a rejection the region's status follows what is left: open suggestions make it `needs_review`, members `manual_matched`, and nothing `no_candidates`.

**Every path the admin client calls is a declared route.** The modules in `frontend/src/api/admin/` call the client generated from the OpenAPI document (ADR-0073), which the route declarations produce (ADR-0071, ADR-0072). So a drifted path, a wrong parameter or a wrong body field fails the frontend's typecheck instead of answering a 404 only when somebody presses its button.

## Backend Structure

```
backend/src/services/wikivoyageExtract/
├── types.ts              — ExtractionProgress, ExtractionConfig, TreeNode, PageData
├── pageCopy.ts           — PageCopy: the kept copy of English Wikivoyage, titles normalised and redirects followed
├── sections.ts           — An article's sections, read from its wikitext
├── fetcher.ts            — WikivoyageFetcher: one region's live page, for the AI review of its children
├── parser.ts             — Pure wikitext parsing (Regionlist, map images, bullet links)
├── htmlEntities.ts       — A region name as a traveller reads it: references decoded, direction marks dropped
├── treeBuilder.ts        — Recursive tree builder over the copy + parser
├── wikidataEnricher.ts   — Wikidata IDs from the copy onto the tree
└── index.ts              — Service entry: start/status/cancel + full pipeline

backend/src/services/worldViewImport/
├── types.ts              — Type definitions (ImportTreeNode, ImportProgress, RegionImportState, etc.)
├── sourceTypes.ts        — Source type registry (open + `_done` finalized name per type); review, finalize and rematch endpoints resolve source types through here instead of an inline allowlist
├── importer.ts           — JSON tree → WorldView + regions
├── baseLayerImporter.ts  — administrative_divisions → import tree, names and hierarchy only, for the base layer source
├── matcher.ts            — Policy barrel naming the public matchers
├── matcherUtils.ts       — Shared core: name normalization, GADM load, scoring
├── matcherCountryPolicy.ts      — `country-based`: anchors on country names
├── matcherHierarchicalPolicy.ts — `hierarchical`: descends the division tree
├── matcherLeafPolicy.ts  — legacy leaf matcher, not reached from the pipeline
├── aiMatcher.ts          — AI-assisted re-matching via OpenAI
├── geoshapeCache.ts      — held-shape read, Commons map fetch with its licence, IoU scoring, covering-set matching with precision drill-down
├── shapeCredit.ts        — the credit of a stored shape, answered beside it wherever it is drawn (§ Shape credits)
├── pointMatcher.ts       — Wikivoyage marker coord extraction → GADM ST_Contains matching, stores marker_points in region_import_state
├── pointCovering.ts      — which of the divisions holding the points Point Match offers, scoped and unscoped
├── index.ts              — Exports, in-memory progress management
└── colorMatch/           — The CV colour match's computation: no pool, no request, nothing from controllers/
    ├── context.ts        — PipelineContext, the SSE callback types, ImageDims, ReclusterPreset, WaterReviewDecision and the askWaterReview port
    ├── cvTypes.ts        — OpenCV namespace types, type-only: the JS branch loads OpenCV onto globalThis.__cv
    ├── pixels/
    │   ├── colorLines.ts      — Downscaled buffers (buildDownscaledBuffers), drawn-line removal, rgbToHsl
    │   ├── meanshift.ts       — Mean-shift filter and the sequence that builds the country mask (meanshiftPreprocess)
    │   └── landWaterMasks.ts  — Background, sea, inland water, foreign land and coastal band masks
    ├── water/
    │   ├── waterComponents.ts — The water mask cut into components and cropped for the curator
    │   └── waterFinalize.ts   — Edge filter, dilation, and the mask rebuilt from the curator's answer (reviewAndFinalizeWater)
    ├── cluster/
    │   ├── kmeans.ts            — k-means over CIELAB (runKMeansClustering)
    │   ├── clusterClean.ts      — Clean-up between k-means and the review (cleanClusters)
    │   ├── clusterPasses.ts     — Divisive split, fragment merge, noise exclusion
    │   ├── clusterComponents.ts — Eroded components, the review's summary and images, split/exclude/merge
    │   └── reclusterPresets.ts  — The JS branch's recluster presets (applyJsReclusterPreset)
    ├── geometry/
    │   ├── svgPath.ts        — ST_AsSVG path parsing and resampling
    │   ├── borderTrace.ts    — OpenCV findContours borders, Douglas-Peucker simplification
    │   ├── borderPreview.ts  — The border preview a reviewer sees first (renderBorderDebugPng)
    │   └── divisionsSvg.ts   — The numbered divisions SVG the vision match is shown
    ├── icp/
    │   ├── icp.ts          — The alignment fit and its verdict (alignDivisionsToImage)
    │   ├── icpOptions.ts   — The candidate transforms, options A to D
    │   ├── icpOutliers.ts  — Bounding-box inflation and the divisions to leave out of it
    │   └── icpAdjust.ts    — The adjustment's strategies B and C (runIcpAdjustment)
    ├── assign/
    │   ├── divisionRaster.ts — Division walls, scan-line fill, flood fill from a centroid
    │   └── assignment.ts     — Voting and recursive splits (assignDivisionsToClusters; children read through loadChildDivisions)
    └── result/
        └── matchResult.ts    — Votes, gap filter, suggestion rows, preview features, the complete payload, the Python service's assignments

backend/src/services/wikivoyageExtract/
├── markerParser.ts   — Pure parser for {{marker}} and {{geo}} Wikivoyage wikitext templates

backend/src/controllers/admin/wikivoyageExtractController.ts — Extraction endpoints
backend/src/controllers/admin/wvImport*.ts                 — Import + match review endpoints and their helpers, one module per concern (the review callbacks in wvImportMatchReview.ts, the colour-match stream in wvImportMatchPipeline.ts); the routes import each directly
backend/src/controllers/admin/baseLayerImportController.ts   — Base layer import start endpoint
```

**The colour match splits across the layers.** What stays under `controllers/admin/` is the request and the database: the SSE entry point (`wvImportMatchPipeline.ts`), the two branches (`wvImportMatchJsBranch.ts`, which loads OpenCV at module load, and `wvImportMatchPythonBranch.ts`), the review registry (`wvImportMatchReview.ts`) and the cluster review's loop that waits on it (`wvImportMatchClusterReview.ts`), and the queries with the sequence that runs them (`wvImportMatchScope.ts`, `wvImportMatchShared.ts`, `wvImportMatchPhase5.ts`, `wvImportMatchMarkers.ts`). Everything they compute over is `services/worldViewImport/colorMatch/`. Where a computation needs the database or the curator, the controller hands it in: `AssignmentParams.loadChildDivisions` reads the children of a division being split, and `PipelineContext.askWaterReview` puts the water question to the curator. `SERVICE_LAYER_IMPORTS` in `backend/eslint.config.mjs` refuses a static import from `controllers/` anywhere under `services/`, and a static value import of OpenCV there; a dynamic `import()` is beyond it (Development Guide § Services).

## Frontend

Admin panel section "WorldView Import" (`WorldViewImportPanel.tsx`) with these views:

1. **Source selection** (`ImportSourcePanel.tsx`) — one source selector (Wikivoyage, JSON file, administrative base layer) plus a shared WorldView name field; only the selected source's form is mounted. See "Import Sources" in `docs/tech/world-views.md` for the source registry. The Wikivoyage form runs the full extraction → enrichment → import → matching pipeline, with multi-phase progress UI (extraction counts, import progress, matching progress), and names the copy of English Wikivoyage it reads, or, with none kept, says to build one under Public Dumps and stays disabled. The JSON file form has a matching policy dropdown (country-based or none). The base layer form has a provider label field and a depth selector (1-3, default 2); it matches under the `hierarchical` policy, which its source type selects
2. **Existing WorldViews** — if imported world views exist in DB, shows a source type badge (`wikivoyage`, `imported`, or `base_layer` — always the bare form: the chip strips any `_done` suffix via `.replace('_done', '')`, even after finalize, though the stored `world_views.source_type` column itself does gain that suffix, e.g. `wikivoyage_done`), a "Review Matches" button for active reviews, and a separate "Review complete" badge that carries the finalized signal instead (persists across sessions/relogins)
3. **Match review** (`WorldViewImportReview.tsx`) — two view modes:
   - **Table view** — filterable/paginated table, accept/reject suggestions, map preview per suggestion
   - **Tree view** (`WikivoyageMatchTree.tsx`) — clean hierarchical tree with role-based rendering: containers (continents, sub-regions) show "X/Y matched" summary, countries show status chips with GADM names. Unmatched countries (`no_candidates`) have a per-region AI match button that sends the single region to OpenAI for identification. Matched countries with children have a **"Match children independently"** button (tree icon) that drills down — clears the parent's own match, marks it `children_matched`, and runs country-level matching on each child independently (works for subcontinents, large countries like USA, etc.). `children_matched` regions display as regular "matched" in the UI. Expand/collapse all controls for quick navigation. **"Show N Gaps to Review"** button appears in the toolbar when shadow insertions from the coverage dialog are pending — expands the tree directly to regions that have pending shadow entries and scrolls to the first one, so the admin can quickly find and approve/reject them without manually searching. **Shadow-applied state sync**: when the coverage dialog is closed and shadows are accepted or rejected in the match tree, the coverage dialog's grayed-out (applied) state automatically syncs — accepted gaps disappear from the list, rejected gaps reappear as active
   - **Re-match All** button — opens a plain confirmation dialog warning that all match assignments, suggestions and rejections will be lost; it offers no policy choice. On confirm, clears all `region_match_suggestions`, resets `region_import_state.match_status`, deletes `region_members` (manual matches included), then re-runs the matcher under the policy the world view's source type implies. An explicit `matchingPolicy` in the request body overrides that, which is how one tree is scored under two policies — the UI does not send one. Useful after matcher improvements. Runs in background with progress polling, rate-limited to 5/min. While it runs, the progress notice offers **Cancel** (`RematchProgress`, #1613); a cancelled run leaves its own notice saying what it left
   - **Check Coverage** button — opens a dedicated `CoverageResolveDialog` (`maxWidth="lg"`, side-by-side layout) for resolving GADM coverage gaps. Runs a deep GADM coverage check using recursive walks both UP (ancestor chain) and DOWN (descendants of assigned divisions). Finds "gap boundaries" at every level — uncovered divisions whose parent has partial coverage. For example, if USA has most states assigned but Texas is missing, Texas appears as a gap under "United States." Available once all `needs_review` and blocking `no_candidates` are resolved. **Layout**: left panel (~55%) shows an interactive gap tree grouped by parent with expand/collapse; right panel (~45%) shows an inline map preview with gap geometry (red), suggestion geometry (blue), distance circles, and suggestion details. **Per-node actions**: every tree node — top-level gaps, intermediate GADM divisions, and leaf divisions — has individual action buttons: map preview (shows geometry in right panel), geo-suggest (find nearest assigned region by geographic proximity), and dismiss (top-level gaps only). A gap's first level comes with the answer and each level below is read the first time it is expanded ("Loading…" meanwhile); every node is rendered as an expandable child with its own preview and geo-suggest buttons, so the admin can drill into abstract entries like "Antarctica → Australia" and suggest at the leaf level (e.g., "Heard Island → Add to Australia"). **Tree-based suggestions**: pre-computed using pure integer joins on the GADM `parent_id` tree — no geometry queries. Step 1 (sibling match): finds gaps whose GADM siblings are directly assigned to regions → suggests "add to existing region." Step 2 (ancestor walk): for remaining gaps without direct siblings, walks UP the GADM tree to find the nearest assigned cousin → suggests "create new region" under the cousin's parent region. Both steps complete in milliseconds. Suggestions appear as inline chips below each node. **Geo-suggest**: triggers a per-gap geographic lookup using boundary-based KNN search. The gap's anchor point is compared against assigned divisions using `geom <->` (GiST bounding-box proximity), which correctly finds large regions whose boundary is close but centroid is far (e.g., Antarctica for Heard Island). Returns the nearest assigned region with distance (gap anchor point to nearest polygon boundary edge). Also returns a **context tree** — a nested hierarchy from the root down to the suggested region, with the suggested region's children attached. This lets the admin pick not just an ancestor but also a more specific child (e.g., for "Heard Island → Antarctica," the tree shows World → Oceania → **Antarctica** → South Ocean Islands / Antarctic Peninsula). The right panel renders this as a compact mini-tree with indentation; clicking any node selects it as the target region. Every division with geometry carries `anchor_point`, written by `update_division_focus_data()` from `geometry_focus()` (#674). The gap and its neighbours are both placed there, never at the centre of an envelope, which for a division over the dateline is on the far side of the world: Chukot's envelope is centred on longitude 0 (#1029). A division without one falls back to its centroid. Because `<->` measures plain degrees and does not wrap, the candidates are collected twice: from the gap's point, and from the point shifted by 360°. A neighbour just across the dateline, such as Tonga from Fiji or Alaska from Chukotka, is then ranked by its real distance too. Useful for isolated territories and overseas departments where tree-based suggestions are wrong (e.g., Clipperton Island, BIOT). Updates the suggestion in-place and shows the result on the inline map (gap + suggestion + distance circle). **Manual region search**: a "Choose region manually..." link always appears below the suggestion area in the right panel. Clicking it reveals an Autocomplete that searches all regions in the world view via `searchRegions()`. Selecting a region writes a manual override into `selectedTargets`, which takes highest priority in `getNodeSuggestion` — even when there's no geo-suggest result. The override appears as a "Manual: X" chip with a clear button. This is useful when the geo-suggest is wrong or when there are no suggestions at all. **Per-gap apply**: each gap row (both top-level gaps and subtree nodes) shows a green checkmark button when it has an effective suggestion (from tree-based, geo-suggest, or manual search). Clicking it immediately sends that single gap as a shadow insertion to the match tree — the row then grays out (opacity 0.45), hides its action buttons and suggestion chip, and collapses any subtree children. An undo button (↩) replaces the action buttons to restore the row. Applied gaps are excluded from the global "Apply N to tree" count and bulk action. The global button still works for unapplied gaps. **Shadow insertions**: clicking "Apply to tree" creates ghost entries in the match tree — each gap appears as a semi-transparent dashed-border row under the suggested region. `add_member` shadows appear below the region's assigned divisions; `create_region` shadows appear as synthetic child nodes. Each shadow has approve (green check) and reject (red X) buttons. Approving creates the region_member (or new region + member), auto-dismisses the gap, and removes all shadows for that gap. Dismissed gaps are stored in `world_views.dismissed_coverage_ids`, persist across sessions, and reset on re-match. A collapsible "N dismissed" section below the active gaps allows undismissing. Coverage passes when active gaps = 0 (dismissed don't count). Coverage data resets when match assignments change. **SSE streaming**: the coverage check uses Server-Sent Events to stream real-time progress through three phases — (1) finding coverage gaps via recursive CTE, (2) batch sibling match, and (3) ancestor walk for remaining gaps. The dialog shows step text, elapsed time, and a progress bar
   - **Close Review** button — finalizes the match review, appending `'_done'` to the current `source_type` (e.g., `'wikivoyage'` → `'wikivoyage_done'`, `'imported'` → `'imported_done'`, `'base_layer'` → `'base_layer_done'`). Requires both: (1) no blocking match issues and (2) a passing coverage check (0 active uncovered GADM divisions — dismissed don't count). Backend also validates — returns 400 if unmatched regions exist. The world view remains fully editable from the WorldView Editor but no longer appears in the active review list

## Usage

### Wikivoyage

1. Open Admin Panel → WorldView Import — "Wikivoyage" is the default source
2. Confirm or edit the WorldView name (default: "Wikivoyage Regions")
3. The form names the copy of English Wikivoyage the extraction reads; with none kept, build *English Wikivoyage's articles* under Public Dumps first
4. Click "Fetch from Wikivoyage" — the extraction pipeline runs automatically (20-40 min). Always uses country-based matching
5. After all phases complete, click "Review Matches"
6. Accept auto-matches in bulk, review suggestions individually
7. Click "Compute Geometries" in the review, beside Close Review, to draw the regions (the world view's computation, `POST /world-views/:id/compute-geometries`, queued for the dump worker, with its progress, cancel and error count in the alert under the stats); the WorldView Editor has the same job for later geometry work

### JSON File Upload

1. Open Admin Panel → WorldView Import, select "JSON file" from the source selector
2. Enter a WorldView name and upload a JSON file with the expected tree format (validated against recursive Zod schema, max 50K nodes, 15 levels deep)
3. Select matching policy: "Country-based" (default) or "None" (skip auto-matching)
4. Click "Start Import"
5. Continue with match review as above

### Administrative Base Layer

1. Open Admin Panel → WorldView Import, select "Administrative base layer" from the source selector
2. Enter a WorldView name (default: "Administrative"), a provider label (names the dataset currently loaded), and a depth (1-3, default 2) — see "Base Layer Import" in `docs/tech/world-views.md` for what depth controls and the measured match outcome
3. Click "Import base layer" — matches under the `hierarchical` policy (ADR-0019), which resolves every region of a depth-2 mirror
4. When it completes, the import card offers **Compute Geometries** below Review Matches (`ComputeGeometriesOffer`, `WorldViewGeometryCompute.tsx`, #621): every region of a mirror is divisions, or a continent over its countries, so its outlines can be drawn before any review. The button starts the same background job the review and the editor start, and the alert under it reports its progress, its error count, a job that stopped (in red) and, if it cannot start, the server's reason. A screen that opens while the job runs — the card after the review, or the review after the card — follows it rather than offering a second start. It is offered rather than started on its own: a continent-sized union can time out (#459), and the admin should be on the screen that reports it. An import of another source offers nothing here, since its matches are reviewed first
5. Continue with match review as above

## AI Review Children

The **AI Review Children** feature lets an admin audit the current child set of any region against its live Wikivoyage article. It is available on tree rows where `region_import_state.source_url` is set. A sparkle icon button triggers the flow; the button is disabled while another region is being reviewed.

### Three-Phase Pipeline

The backend handler `aiSuggestChildren` (`wvImportAIController.ts`) runs three sequential phases:

1. **AI Audit** — fetches the region's Wikivoyage article wikitext via `WikivoyageFetcher`, extracts the "Regions" section, and sends it to OpenAI together with the list of current child region names. The AI returns a JSON list of actions:
   - `type: 'add'` — child present in Wikivoyage but missing from the tree
   - `type: 'remove'` — child in the tree that no longer appears in the article
   - `type: 'rename'` — child whose name in the article differs from the stored name

   The model is selected by `getModelForFeature('review_children')`. The prompts of this phase and the next are built in `wvImportChildReviewPrompts.ts`: our instructions and `UNTRUSTED_DATA_RULE` in the system message, and the region, its children and up to 4000 characters of the section in the user message, each between `<<<` and `>>>` with those characters taken out of it, since anyone can edit the page (#2927). The section's HTML comments are dropped first, as the extraction drops them: no reader of the page sees them, and an entry commented out would read as a live one once its markers are gone. A name keeps its spacing, since the answer is matched to the children by name. The reply is read key by key by `auditOf` (`wvImportChildReviewRows.ts`): an action of another type, one naming no child, or a rename to nothing is left out.

2. **AI Enrichment** — for `add` and `rename` actions, and for existing children that lack a Wikivoyage URL or a Wikidata QID, a second AI call resolves each target into a canonical Wikivoyage page title and a Wikidata QID. The AI is given the article wikitext as context and asked to produce `{ name, wikivoyageTitle, wikidataQID }` for each target. `enrichmentsOf` reads the reply, and takes a `wikidataQID` that is not a `Q` number as none.

3. **Programmatic Verification** — the enriched Wikivoyage titles are verified in parallel batches via the MediaWiki `action=query&prop=info` API. Each action is marked `verified: true` if the page exists and `verified: false` otherwise.

The answer is `ChildrenReviewed` (`backend/src/api/responses/wvImportTreeOps.ts`). It carries:
- `actions`: each a `ChildAction`. That is an `add`, `remove` or `rename` from the audit, or an `enrich` for an existing child that gained a Wikivoyage URL or a Wikidata QID. Each has its `sourceUrl`, `sourceExternalId` and `verified`.
- `analysis`: the model's own account, or its reply as it came where it could not be parsed.
- `stats`: the tokens used and their cost. It is `null` where no model was called, because the page has no Regions section.

### Frontend Dialog

`WorldViewImportTree.tsx` shows the results in a grouped dialog (`AIReviewChildrenDialog`):

- **Add** section — actions pre-selected by default. Each row shows the new region name, a reason chip, and (if verified) a source URL link with a check icon.
- **Remove** section — actions **not** pre-selected (destructive). Each row shows the existing region name and a reason chip. Unverified remove actions show a warning.
- **Rename** section — actions pre-selected by default. Each row shows "old name → new name", a reason chip, and an optional source URL link.

The admin checks/unchecks individual actions, then clicks **Apply**. The dialog calls the matching REST endpoints (`add-child-region`, `remove-region`, `rename-region`) using `Promise.allSettled` for all selected actions, then invalidates the tree query once for a single refresh.

### Supporting Endpoints

Three new endpoints support the dialog's apply phase:

| Endpoint | Body | Effect |
|----------|------|--------|
| `POST /add-child-region` | `{ parentRegionId, name, sourceUrl?, sourceExternalId? }` | Creates region + `region_import_state` (`no_candidates`) |
| `POST /remove-region` | `{ regionId, reparentChildren, reparentDivisions? }` | Deletes region; optionally reparents children/members to grandparent |
| `POST /rename-region` | `{ regionId, name, sourceUrl?, sourceExternalId? }` | Updates region name and import state metadata |

All three are validated with Zod schemas (`wvImportAddChildSchema`, `wvImportRemoveRegionSchema`, `wvImportRenameRegionSchema`) and require admin auth.

## Manual Cluster Paint Editor

When CV auto-clustering produces incorrect division assignments, admins can switch to a
vector-border paint editor to manually reassign pixels to clusters (ADR-0013, ADR-0014).

### Entry Modes

From the cluster review step in the CV pipeline (wired in Chain D):
- **Fix mode** ("Edit manually") — loads the CV-detected cluster overlay as a starting point.
- **Scratch mode** ("Draw from scratch") — blank canvas over the source map image.

### Architecture

Three-layer stack:
- **Background image** (Layer 1): source or original map image (non-editable). Toggle
  between "processed" (quantized/mean-shift) and "original" with the Background control.
- **SVG border overlay** (Layer 2): vector paths extracted from the cluster label map via
  OpenCV `findContours` (backend), rendered as smooth `<path>` elements (Catmull-Rom →
  cubic Bezier). The eraser tool splits these paths; the line tool draws new polylines.
  Internal borders render blue; external (cluster-to-background) render red. Open endpoints
  are shown as orange circles for snapping.
- **Color canvas** (Layer 3): holds cluster color fills only. Flood fill rasterizes the
  SVG paths on demand to an off-screen canvas, then runs boundary-aware flood fill.

Border opacity slider (0–100%) controls SVG layer visibility.

### Tools

| Tool | Key | Behaviour |
|------|-----|-----------|
| Paint bucket | F | Rasterizes SVG borders, then flood fills from that boundary image |
| Eraser | E | Drag over SVG paths to split them at the hit segment |
| Line | L | Click vertices to draw polyline; snaps to open endpoints; Enter = open polyline, click near start = closed polygon |

### Data Flow on Submit

1. Frontend reads the color canvas as PNG data URL.
2. Sends `{ type: 'manual_clusters', overlayPng, palette }` to `POST /api/admin/wv-import/cluster-review/:reviewId`.
3. Backend (`wvImportMatchReview.ts`) passes to the pipeline via `resolveClusterReview()`.
4. Pipeline decodes the PNG with sharp, maps pixel colors to cluster labels using
   nearest-color matching, replaces `pixelLabels` and `colorCentroids`.
5. Pipeline resumes at ICP alignment + division assignment — completely transparent to
   downstream code.

### Key Files

| File | Role |
|------|------|
| `ClusterPaintEditor.tsx` | SVG border overlay + color canvas; fill/eraser/line tools, undo/redo, zoom/pan |
| `clusterPaintUtils.ts` | Flood fill (border-aware), overlay↔pixelLabels conversion, color helpers |
| `svgBorderUtils.ts` | Catmull-Rom path smoothing, endpoint detection, rasterization for fill, eraser hit detection |
| `services/worldViewImport/colorMatch/geometry/borderTrace.ts` | OpenCV findContours border extraction, Douglas-Peucker simplification |
| `wvImportMatchReview.ts` | `ManualClusterDecision` type, `ClusterReviewResponse` union, overlay image store |
| `wvImportCvMatch.ts` (frontend API) | `BorderPath`, `ManualClusterResponse`, `ClusterReviewCluster` |

Zod validation schemas: `wvImportClusterReviewBodySchema`, `wvImportClusterHighlightParamSchema` in `backend/src/types/worldViewImportSchemas.ts` (re-exported from the `types` barrel).

## Future Enhancements

- Incremental updates (re-import without losing manual matches)
