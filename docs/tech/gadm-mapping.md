# GADM Mapping

This document describes how GADM data is imported and mapped into the current schema.

## Source Format

The import pipeline expects GADM GeoPackage input (for example `gadm_410.gpkg`), loaded by:

- `db/init-db.py`

The script reads each row's chain of units (`GID_0` to `GID_5`, `NAME_0` to `NAME_5`) and its
continent, and writes one division per unit, each under its parent.

**Where the GADM commands find the file** (`extract_gadm_gpkg` in `scripts/db-cli.sh`, #2961).
`npm run db:load-gadm` looks, in this order:

1. at the file `GADM_GPKG` names (`GADM_GPKG=/path/to/gadm_410.gpkg npm run db:load-gadm`);
2. at `deployment/gadm_410.gpkg`;
3. at `gadm_410.gpkg` in the dumps directory on this machine;
4. where none is there, at the copy of GADM's zip in the dumps directory, downloaded first when it
   is missing (`docs/tech/dumps.md` § GADM and UNESCO's list).

A file found in steps 1 to 3 is used only when it is GADM 4.1's release: its exact size
(2,759,749,632 bytes) and its one feature layer, `gadm_410`, read from `gpkg_contents` with the
file opened read-only (`scripts/gadm-gpkg.mjs`). A name alone is not enough. A file that is not
the release stops the command, with a message naming it, and nothing is downloaded in its place. A
file named by `GADM_GPKG` that does not exist is refused the same way. The file is read where it
lies, mounted read-only into the loader's container, and never copied: GADM's terms forbid
passing it on.

## Target Schema

Imported rows land in `administrative_divisions`:

- `id`
- `name`
- `parent_id`
- `has_children`
- `provider_id`, `provider_key`, `provider_level`: the edition the unit was read from, the
  provider's own key for it and its own level, 0 for a country unit
- `provider_continent`: on a country unit, the continent its provider files it under
- `geom` (4326)
- simplified/display/derived geometry columns maintained by DB functions/triggers

This table is the authoritative administrative boundary dataset used by:

- division browsing/search APIs (`/api/divisions/*`)
- region member composition (`region_members.division_id`)
- geometry merges for user-defined regions

## What the division API answers

Every call `frontend/src/api/divisions.ts` makes answers through a schema in `backend/src/api/responses/divisions.ts` (ADR-0066):
- **A division is one shape wherever it is answered** (`AdministrativeDivision`): its id, name, parent, whether it has children, and the stored `focusBbox` and `anchorPoint` the map frames it by (null while it has no geometry). The roots, one division, its children, its ancestors and its siblings all select `DIVISION_COLUMNS` and map with `divisionOf` (`backend/src/controllers/division/divisionAnswerRows.ts`).
- **A search match** (`DivisionSearchResult`) adds its `path` from the root and how the asked-for world view already uses it: `usageCount`, `usedAsSubdivisionCount`, `hasUsedSubdivisions`. All three are 0 or false when no world view was named.
  A match holds every word of the query in its path and at least one in its own name, accents and case apart. Where nothing does, the names most alike are answered, for a typo. `searchDivisions` (`divisionSearch.ts`) scores every match on `name_normalized` and the length of its name, and reads the rest of a division only for the rows the limit keeps.
- **A division's boundary** (`DivisionGeometry`) is a GeoJSON feature of the stored `MultiPolygon`, at the `detail` the caller asks for (#1010). `low` and `medium` read the stored simplifications (`geom_simplified_low`, `geom_simplified_medium`, falling back to the full shape), which is what the previews ask for: the coverage, overlap, smart-simplify and import-review dialogs, and the editor's division search and custom-subdivision preview. France is 2.9 million characters of GeoJSON in full and about 100 000 simplified. `high`, the default, is the full shape, since the editor's split and cut tools store what they cut from it.

On the client, `AdministrativeDivision` in `frontend/src/types/index.ts` is derived from the answer, looser past the four keys every selection sets, as a region is.

## Hierarchy Strategy

GADM’s denormalized level columns are converted into a normalized tree:

- one row per administrative division
- explicit `parent_id` relation
- deterministic `has_children` flag

This enables fast recursive queries for:

- descendants/ancestors
- subdivision listing
- split tools in the World View editor

### What a unit is

A provider's units are loaded as the provider publishes them: its own tree, its own levels and its
own keys (#2982). `read_units()` in `db/gadm_units.py` turns GADM's rows into units and says every
decision it had to take. It needs no database and no file, and has tests of its own (`db/tests/`,
run by `npm run test:py` and by CI's Python job). The contract:

- **A unit is a distinct `GID` at its level**, keyed by it as GADM writes it. Two units are never
  merged for their names: Minsk Region (`BLR.5_1`) and Minsk City (`BLR.7_1`) are both called Minsk
  and are two.
- **A key is never parsed.** The level is the column the key stands in, and the parent is the key one
  column up, so the 322 keys of an unusual shape (`CHN.HKG`, `GHA1_2`, `RWA.4.5.1.3.?_1`) need no rule.
- **The rows vote.** A unit's parent and name are the ones most of its rows state, the first row's
  on a tie. 95 units carry two names.
- **A unit GADM names on no row is called by its key.** 2,833 units are, most of them in Russia, at a
  level the country does not fill. No name is borrowed from the parent.
- **A unit of several rows is the union of their shapes.** 17 units are, of 36 rows.
- **A row with no key of its own below a unit that other rows divide** is a leaf under that unit,
  keyed by GADM's row id (`UID`). GADM 4.1 has two.
- **A continent is no unit.** GADM files each row under one, and 19 countries have rows under two or
  three: Istanbul's districts stand in Europe and in Asia. So Turkey is one unit, and its
  `provider_continent` is the one most of its rows state. A base-layer world view groups its
  countries by it (`docs/tech/world-views.md` § Base Layer Import).
- **A disputed territory GADM codes apart is a country unit of its own**, as GADM publishes it: Jammu
  and Kashmir (`Z01`), Aksai Chin (`Z03`).

GADM 4.1 gives 400,170 units of its 356,508 rows: 263 country units, 3,661 at level 1, 47,216 at
level 2, 144,193 at level 3, 153,410 at level 4 and 51,427 at level 5.

### Neighbours share one border

GADM draws some borders twice, so a strip of ground lies in two units: Benin's and Togo's leaves both
hold the ground at Koalou. `clean_units()` (`db/init/31-clean-units.sql`) cleans an edition's leaves as
one coverage while it is loaded, before anything is drawn from them:

- ground two leaves both draw goes to the one it shares the longest border with;
- vertices within 1e-7 of a degree (about a centimetre) meet;
- a gap is never filled, so the sea and a lake GADM leaves out stay out.

A leaf whose ground its neighbours draw whole keeps its row and has no shape, and the load report
names it (`no ground left`). The edition's row keeps the snapping distance, the seam reach and the GEOS
version, and a cleaned edition is refused a second cleaning.

The world does not fit one statement, so the leaves are cleaned in windows cut by longitude, each of
`window_vertices()` vertices and up to one leaf's more, since a leaf is never split. The leaves along a cut are then cleaned with their neighbours, one
seam window after another, each from what the windows before it left. Were two seam windows cleaned
apart, both leaves of a pair could keep the ground they share, or neither.

Over the whole of GADM 4.1 (2027-01-02) it changes 792 of 356,489 leaves and leaves none without ground.
The strips are long and under a millimetre wide: around Togo and Benin 178 pairs of leaves share 20 m² in
all, and none after it. It takes 26 minutes and 3.1 GB at the peak. Compare the shapes before and after on the plane: a
vertex the cleaning sets into a long straight border changes the leaf's area on the sphere, by up to a
hectare, and moves no ground.

### The edition and its report

Each load writes one row of `division_providers` (`db/init/30-base-layer.sql`): the provider, the
SHA-256 of the file (its pin), the day it was read, GADM's label for it (4.1), its licence and its
address. The pin tells one edition from another and the label does not. The same file read again is
the same edition, and the loader then writes nothing.

`workbench.division_load_report` holds every decision of the load, one row each, by key and by
GADM's row ids: two names, another parent, another continent (19 countries, Turkey and Russia among them),
no parent on the row, several rows, no ground left, named by its key,
unusual key, no ISO code, country without divisions, keyed by its row. The loader prints their count.

```sql
SELECT key, source_rows, note FROM workbench.division_load_report WHERE kind = 'two names';
```

The edition, its units, their derived columns and the report are written in one transaction, so a
load that stops leaves nothing behind. The file is read polygon by polygon and never held in memory
whole.

**A database loaded by name** holds divisions with no provider's key: eight continents at the root,
units merged and named by a rule of our own, and the GADM row id of each leaf in `gadm_uid`. The
application reads it as before. A country there is a child of a continent, and elsewhere a unit at
level 0 (`countryIdsOf`, `matcherUtils.ts`).

## The country code

No division stores a country (#2135, ADR-0232 decision 5). A country is a row of the registry of
countries (`countries`, `db/init/13-countries.sql`): an ISO 3166-1 entry keyed by its alpha-2 code
(`ZM`, `JE`), or a country ISO does not list under a key of its own (`XK` for Kosovo,
`x-northern-cyprus`), each with its Wikidata item. A de facto state and a historical state are
entries of their own kind (`countries.kind`), as a release of the political territory set, a past or a backfill one,
attributes political territories to them. A region's country is an attribution under a point
of view (`attributions`), and GADM's reading of its own codes is one point of view, of kind `provider`
(`points_of_view` row `gadm`). Until the political territory set brings points of view it is the one reading, and every
reader passes it as the default (`neutralPovSql` in `backend/src/db/placeRegionNames.ts`: the neutral
view's row where there is one, else GADM's). `place_countries()` reads a place's country from the
attributions of the leaves it is placed in (`docs/tech/experiences.md`).

GADM's loader writes one attribution for every leaf of every base-layer world view, its review open or
closed (`source_type` `base_layer` or `base_layer_done`)
(`write_attributions` in `db/init-db.py`, `leaf_readings` in `db/gadm_countries.py`).
A leaf reads the keys of the country units its divisions lie in, so no name in the tree is read; each
code is then read as a registry key:

- **An ISO code reads as its alpha-2 entry.** `GID_0` is the ISO 3166-1 alpha-3 code of every
  country ISO lists, read through the ISO table: Jersey's `JEY` is `JE`, never the United Kingdom
  GADM files it under; Greenland's `GRL` is `GL`; the Sydney Tower's New South Wales `AU`; a town of Victoria named
  Denmark `AU` too.
- **GADM's own codes read as GADM files each one.** GADM 4.1 gives sixteen units a code ISO does not
  list. Thirteen are read under the state GADM's own `COUNTRY` or `SOVEREIGN` column names: `Z01`
  Jammu and Kashmir, `Z04` Kaurik, `Z05` Lapthal, `Z07` Arunachal Pradesh and `Z09` Sang India's;
  `Z02` Shaksgam Valley, `Z03` Aksai Chin and `Z08` Pa-li-chia-ssu China's; `Z06` Azad Kashmir
  Pakistan's; `XAD` Akrotiri and Dhekelia the United Kingdom's; `XCL` Clipperton Island France's;
  `XKO` Kosovo `XK`; `ZNC` Northern Cyprus `x-northern-cyprus`. That is GADM's view, and a party's
  point of view may read Aksai Chin otherwise.
- **A unit GADM files as a country with no state behind it has no country, for several holders**
  (`no_country_basis` `several_holders`): `XCA` the Caspian Sea, whose shores are five states' and
  which #2938 owns, `XPI` the Paracel Islands and `XSP` the Spratly Islands.
- **A leaf whose codes read two answers, or a code this table does not hold, reads none**, and the
  pass prints it. A database loaded by name had two: Oceania's Polynesia's France, a leaf over French Polynesia and Wallis and Futuna,
  and Micronesia's United States, over the Northern Mariana Islands and the United States Minor
  Outlying Islands. A leaf whose codes read one answer reads it: India's Arunachal Pradesh holds rows
  of `IND` and of `Z07`.

The pass prints every leaf that reads none, with its reason. Measured on 2026-12-10 on the development
database's base layer (GADM 4.1 loaded by name, 3,594 leaves), 3,592 leaves read an answer and the two above
read none. On GADM 4.1 loaded by its keys (2027-01-02), all 3,684 leaves read one.

The pass runs after the base-layer world view is built (the admin panel's base-layer import), since it
writes the view's leaves, and again after the view is rebuilt: an attribution goes with its region.
`npm run db:gadm-attributions` runs it on the active database, and reads no file. A database loaded by
name holds no code of GADM's, so the pass stops there and leaves the attributions it has.
The pass replaces every attribution GADM's point of view held on base-layer views in one transaction,
so a re-run over a view already answered writes the same rows.

## Geometry Strategy

### Stored forms

- raw `geom` (WGS84 / 4326)
- simplified versions for lower detail levels
- Web Mercator derivatives (`*_3857`) for tile generation

### Why this matters

- API responses can choose detail level without recomputing simplification
- tile rendering avoids on-the-fly reprojection/simplification
- shared borders stay consistent across neighboring divisions

## Where GADM alone falls short

The mirror world view makes GADM's units the base substrate everything else attaches to (ADR-0018), so each of its limits surfaces later as a puzzling defect somewhere else — a place that belongs to no region, a country with a hole in its middle. These are limits of the data, not of the code: no care in placement changes them. Measured on 2026-10-16 on the dev database, which holds GADM 4.1:

- **Missing coverage.** The Spire of Dublin (53.34972, −6.26028), on O'Connell Street in the centre of a capital, is contained by no division. Ireland (division 213033) is present and valid — 82 385 vertices across 1 011 polygons — and the point lies 1 035 m outside it; none of Ireland's children contains it either. The catalogue's place sits in no region of any world view. Nobody would predict that a capital's centre falls outside its country, which is what makes it the example to remember.
- **Coastline resolution.** The Island of Gorée is 14.0 m outside Senegal (division 325140) and the Sea Organ in Zadar 33.4 m outside Croatia (division 54664); neither is placed in any region either. The misses are metres, not kilometres, so widening a global tolerance is no answer: it would have to be wide enough for the worst coast and would then start placing points across narrow borders on land — which is why #469 proposes a snap a curator confirms, place by place, rather than a tolerance.
- **Land-border resolution.** Inland the same coarseness runs the other way: near an internal border a site is placed by GADM's long straight chords rather than by where the border actually runs (#1054). The border ask puts a point near such a line to a curator (ADR-0254), and a line drawn off farther from it is the extraction project's to redraw (#3045).
- **Boundaries GADM does not carry.** GADM draws one set of lines. Contested and de facto boundaries are a world view's concern, drawn as custom boundaries (`docs/tech/world-views.md` § 4. Custom Boundaries (Partial Regions) — Crimea is its example), never something the base layer answers.
- **Age.** A coastline is as old as the release that shipped it, and land reclaimed after it is outside every division until a re-import (§ Operational Notes). GADM 4.1 already holds the reclaimed land the catalogue was checked on: Saadiyat Island under the Louvre Abu Dhabi (division 368802), the Palm Jumeirah and Marina Bay in Singapore are all inside their divisions.

What follows is that the base layer is supplemented rather than replaced, at two scales. For a single place, a curator's manual assignment puts it in a region's list whatever its point says — today's route for a place just outside a boundary or offshore (`docs/tech/experiences.md` § Region assignment) — and #469 (a curator-confirmed snap for the places just outside, the Spire, Gorée and the Sea Organ among them) and #470 (places at sea) are the planned ones. For a whole region, the world view is the mechanism: a region can take its geometry from somewhere other than its division — a drawn boundary, or a member's `custom_geom` (`docs/tech/world-views.md` § 4). Fixing the shape of a coast is the last resort, not the first, for a miss of 14 m. This section exists so the next person meets these limits as documentation rather than as a bug report.

## Operational Notes

- First-time setup uses `db/init/01-schema.sql` + `db/init-db.py`
- A load goes into a database with no divisions (`docs/tech/hacking.md`); a new edition is loaded into a
  fresh one. Ids and parent links are made by the load, and `provider_key` is what two loads share
