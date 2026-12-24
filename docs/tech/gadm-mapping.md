# GADM Mapping

This document describes how GADM data is imported and mapped into the current schema.

## Source Format

The import pipeline expects GADM GeoPackage input (for example `gadm_410.gpkg`), loaded by:

- `db/init-db.py`

The script reads hierarchical columns (`GID_0..GID_n`, `NAME_0..NAME_n`) and materializes explicit parent-child rows.

**Where the GADM commands find the file** (`extract_gadm_gpkg` in `scripts/db-cli.sh`, #2961).
`npm run db:load-gadm` and `npm run db:gadm-attributions` look, in this order:

1. at the file `GADM_GPKG` names (`GADM_GPKG=/path/to/gadm_410.gpkg npm run db:gadm-attributions`);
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
- `gadm_uid`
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

### What one row names

Which of a row's levels are divisions is decided in `db/gadm_levels.py`, by
`row_levels()` — one row in, the divisions it names out, outermost first, the
last of them being the leaf its polygon belongs to. It reads a row and nothing
else, which is why it sits apart from the cursors and has tests of its own
(`db/tests/`, run by `npm run test:py` and by CI's Python job).

Three things it settles, and the first two used to be settled wrongly (#665):

- **An unnamed level is still a division.** GADM 4.1 leaves the deepest `NAME_n`
  empty on 2831 of its 356 508 rows while giving them a valid `GID_n` and a
  polygon — 2435 in Russia, 197 in Thailand, 183 in the United Arab Emirates, 16
  in Uruguay. Reading the names alone ended such a row one level early and handed
  its polygon to the division above it. What the row holds is the part of its
  parent the source's *named* units leave over, and that is a different thing per
  country — see **What an unnamed row is** below. An unnamed level takes its
  parent's name, which is what the parent already surfaces as wherever that row
  is its only row, and is what lets `merge_single_children` collapse the
  redundant pair afterwards so those rows land exactly where they always did.
- **A remainder that survives the merge is labelled as one.** Where the parent
  has other children the pair is not collapsed, and the tree would otherwise
  offer the same name twice, one inside the other — and in 23 Thai districts
  three times, since a tambon GADM *does* name carries it too. So after the
  merge, when it is known which survived, each one takes
  `remainder_label(parent)`: the parent's name with `" (rest)"` on the end. A
  suffix rather than a prefix, so a list sorted by name keeps it beside the
  sibling it would be confused with. It applies to 89 divisions of 2833 across
  the file, and takes the sibling groups that share one name from 23 to nought:

  ```text
  Han Kaeo             10.6 km²      Artigas (rest)     9909 km²
  Hang Dong             7.3 km²      Baltasar Brum       773 km²
  Hang Dong (rest)     71.2 km²      Bella Unión         564 km²
  Khun Khong            9.0 km²      Tomás Gomensoro     773 km²
  ```

  The name is borrowed either way — GADM offers none — so this is a label, not a
  claim about what anyone calls the place.
- **What identifies a division is its name, except where it has none**, and then
  it is the GID. 23 Thai districts hold both an unnamed tambon and a real one
  named after the district — Hang Dong in Chiang Mai, Ban Phai in Khon Kaen — so
  keying the unnamed one by the name it is displayed under would fold the two
  into one division and drop a polygon.
- **`COUNTRY` and `NAME_0` are one division** wherever they agree, which is all
  but 63 rows (Aksai Chin, filed under China, is one of the 63). A row naming
  nothing below the country therefore ends at `COUNTRY`, and that is the division
  its outline hangs on.

Keying *every* level by its GID would retire the whole class rather than this
case, and is deliberately not done: GADM also carries 95 name paths that resolve
to more than one GID — 88 of them in the United Kingdom, both of Belarus's
"Minsk" — and re-keying folds those differently. That is a second defect with its
own repair.

#### What an unnamed row is

Measured against `gadm_410.gpkg`, the 2831 rows are four unrelated things. The
count is per **row**, taken at the deepest level its GID reaches — a row that
leaves two levels unnamed (Sharjah does) is one row, not two — and the five lines
below sum to 2831:

| Where | Rows | What the row is |
|---|---|---|
| Russia | 2435 | A level the country does not populate. The row carries **no type either**, and its polygon is the whole of its parent — which is why merging it back under the parent's name loses nothing. |
| United Arab Emirates | 183 | 181 of them the same, at level 3; the other two are typed `Municipality`. Four made holes: the Abu Dhabi and Al Gharbia municipalities inside Abu Dhabi, and the nameless districts of Ras Al-Khaimah and Sharjah, where *both* levels below the emirate are unnamed. |
| Uruguay | 16 | The rest of a department. GADM's level 2 there is the *municipio*, and Uruguay's municipios cover the populated localities only, so the countryside belongs to none of them. Artigas is Baltasar Brum, Bella Unión, Tomás Gomensoro — and this. |
| Thailand | 195 `Tambon` | The part of a district its named tambon do not cover. 126 of those districts carry no other row at all, Bangkok's 50 *khet* among them, since GADM holds no *khwaeng* names. |
| Thailand | 2 `Lake` | The two halves of **Songkhla Lake**, on the Phatthalung and Songkhla sides, each filed as a `Water body` district holding one nameless `Lake`. |

It is *not* a town centre, which is what the shape of the data says plainly: the
unnamed row is the **largest** child of its parent in every one of the 86 cases
that reached the database, averaging 180 km² in Thailand against named siblings
of 7–17 km², and only one of the 195 Thai districts also holds a tambon called
*Nai Mueang*. A remainder, not a core.

That is also why the repair is worth the trouble in Uruguay: before it, a
department drew only its non-municipal countryside, and the map carried a hole
over every municipio — over the towns.

Not every GADM polygon reaches the database even so. Where two rows resolve to
the same name path, the second one's polygon is dropped: 21 of GADM 4.1's
356 508, in Cambodia (8), Spain (6), South Korea (4), Mexico (2) and Côte
d'Ivoire (1) — mostly names the source truncates to a common prefix, which is
[#540](https://github.com/uncovering-world/track-your-regions/issues/540)'s
subject seen from the other side. Before #665 it was 24: the three extra were
districts whose unnamed remainder was folded in and whose single named child then
triggered `merge_single_children`, which deleted the district and its polygon
together. Those three come back on the next load; the 21 need the second repair, tracked as
[#681](https://github.com/uncovering-world/track-your-regions/issues/681).

`has_children` is reconciled against the tree in one statement at the end of the
load, after `merge_single_children` has done its reparenting. The flag is
otherwise set from the row that first created a division and no later row
revisits it, so a division created by a row that named nothing below it would
stay a leaf however many children arrived afterwards — the shape a catalogue
check now asserts against (`docs/tech/data-assertions.md`, boundaries).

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
(`write_attributions` in `db/init-db.py`, `codes_under` and `leaf_readings` in `db/gadm_countries.py`).
A leaf reads the `GID_0` of every GADM row under the divisions it holds, so neither a name in the tree
nor a division above the leaf is read; each code is then read as a registry key:

- **An ISO code reads as its alpha-2 entry.** `GID_0` is the ISO 3166-1 alpha-3 code of every
  country ISO lists, read through the ISO table: Jersey's `JEY` is `JE`, never the United Kingdom
  GADM files it under; Greenland's `GRL` is `GL`; the Sydney Tower's New South Wales, under the root
  where the load merged GADM's continent and country Australia, `AU`; a town of Victoria named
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
  pass prints it: Oceania's Polynesia's France, a leaf over French Polynesia and Wallis and Futuna,
  and Micronesia's United States, over the Northern Mariana Islands and the United States Minor
  Outlying Islands. A leaf whose codes read one answer reads it: India's Arunachal Pradesh holds rows
  of `IND` and of `Z07`.

The pass prints every leaf that reads none, with its reason. Measured on 2026-12-10 on the development
database's base layer (GADM 4.1, 3,594 leaves), 3,592 leaves read an answer and the two above read none.

The pass runs after the base-layer world view is built (the admin panel's base-layer import), since it
writes the view's leaves, and again after the view is rebuilt: an attribution goes with its region.
`npm run db:gadm-attributions` runs it on the active database. It reads the GeoPackage the load
reads (§ Source Format: a release already on the machine first, else the copy fetched into the dumps
directory where it is missing, then held there), since the database
holds each leaf's GADM row id (`gadm_uid`) but not its code, and no migration can derive it: a
reading by name fails on Georgia, which GADM holds as a country and as a state of the United States.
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
- Re-importing GADM should be done on a fresh/test DB, then promoted if needed
- Upstream GADM updates require re-import; IDs and parent links are recreated by the import process
