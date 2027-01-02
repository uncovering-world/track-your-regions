# ADR-0232: A place holds its ground, each source's geometry is its record's, and the point tables go

**Date:** 2026-12-02
**Status:** Accepted — decision 2 narrowed by [ADR-0233](0233-an-outline-from-the-layer-is-read-only-from-an-area-object.md); decision 1 narrowed by [ADR-0239](0239-a-place-holding-an-outline-of-a-hectare-or-more-is-an-area.md): an outline of a hectare or more makes an area, drawn from its first piece's zoom, and a serial object's outline is drawn under its parts; decision 2 narrowed by [ADR-0242](0242-each-part-of-a-serial-site-holds-its-own-outline-and-the-site-holds-none.md): a serial site holds no outline, each of its parts holds its own on its record in the site; decision 6 narrowed by [ADR-0246](0246-a-no-to-lying-within-is-a-pair-answer-and-a-claimed-part-is-counted-by-no-list.md): a curator's no is the pair's answer *two places* found by `within`, and the area types are named; decision 5 narrowed by [ADR-0251](0251-a-point-only-place-is-in-every-country-its-sources-agree-on-and-a-minority-share-is-held-to-its-sources.md): the countries a place's sources agree on are an input to the placement its country is read from; decision 5 narrowed by [ADR-0252](0252-a-record-with-ground-is-placed-by-its-ground-alone.md), which supersedes ADR-0251: no source's country list is kept on the record of a place with ground, and a place's country is read from its leaves alone; decision 2 narrowed by [ADR-0354](0354-a-curators-outline-is-a-view-of-the-place-no-source-holds-kept-by-a-claim.md): a curator's outline is a view of the place that no record holds; decision 5 narrowed by [ADR-0361](0361-countries-and-counted-regions-are-read-from-one-release-assembled-of-both-sets.md): a place's country is read from the political territories its ground lies in
**Issue:** [#2652](https://github.com/uncovering-world/track-your-regions/issues/2652), queue #2458
**Narrows:** [ADR-0025](0025-per-source-curation-gate.md) decision 5 (no point is written
invisible: a source's coordinate is its record's, and a change to the coordinate a reader sees is
held as one of the place's fields, decision 3);
[ADR-0027](0027-a-point-rewritten-more-precisely-is-the-same-point.md) decisions 1 to 6 (no point
is stored, so none is identified, paired, deduplicated or repaired, decision 3);
[ADR-0046](0046-a-place-is-ours-to-identify-and-a-merge-is-confirmed-by-a-curator.md) decision 6
(geometry alone derives "lies within", which is not "part of" and needs no curator's answer,
decision 6);
[ADR-0117](0117-the-location-pairing-is-made-complete-before-any-arm-reads-it.md) (no run pairs a
point, decision 3);
[ADR-0137](0137-a-point-a-reader-sees-is-another-sources-point-within-ten-metres.md) decisions 1
to 3 (no point is adopted, decision 3);
[ADR-0140](0140-a-short-move-passes-the-gate.md) decision 1 (the other places it compares with are
read by their pins) and decision 3 (a point's short move goes with the points, decision 3);
[ADR-0143](0143-a-place-is-found-by-its-identifiers-before-a-run-creates-one.md) decision 3 (a
joining run's coordinate is its record's view, and no place has several points, decision 3);
[ADR-0145](0145-an-edition-is-one-place-with-a-point-at-every-cast.md) decisions 1, 3 and 4 (a
cast group is a whole whose casts are places of the role `copy`, decision 4);
[ADR-0146](0146-a-places-outline-belongs-to-the-source-that-drew-it.md) decision 3 (the outline
shown is a curator's choice, else the first source's, and no question is raised, decision 2);
[ADR-0197](0197-a-places-regions-are-one-row-per-region-written-by-one-function-from-the-points-it-shows.md)
decisions 2 and 3 (a place's rows come from its ground and its parts' ground, written into one
table, decision 5);
[ADR-0207](0207-a-places-regions-come-from-its-own-geometry-and-a-point-no-region-holds-takes-its-nearest.md)
decisions 1 and 3 (a place's coordinate is a basis of `experience_shape_regions`, and the refresh
reads that table alone, decision 5);
[ADR-0218](0218-a-record-states-its-shape-and-its-pin-is-derived-from-what-it-holds.md) decision 3
(the long structures are the Bridges kind's `bridge`, `tunnel`, `dam` and `aqueduct` types,
decision 1)

---

## Context

ADR-0218 decided that a record states its shape and that its pin is derived from what it holds.
ADR-0225 placed that in one model of the catalogue: the point tables retire (decision 8), each
source's outline and line is a view on that source's record (decision 29), a cast group is a
whole whose casts are parts of the role `copy` (decision 24), "lies within" is derived from
geometry (decision 22), and a record is placed by its own ground (decision 38). ADR-0219
decisions 6 and 7 decided that a placement made by a person moves or asks when its region
changes. ADR-0226 made that model a reference map, adopted area by area, and #2652 is the slice
that moves regions and shape onto it.

None of it is built. Migrations 264 and 265 added `experiences.pin`, `extent`,
`shape_min_zoom`, `record_geometries` and `experience_lies_within`, and no line of the backend or
the web reads or writes them outside the generated types. Every reader reads `location`, and
`hasPinSql` is `location IS NOT NULL`. Measured read-only on the development catalogue on
2026-12-02:

- **Shape.** 486 records are `none`, every one a serial site, and 23,962 are `point`. No record
  is an `area` or a `line`, though 853 places are typed `square` and 905 `street` or `promenade`.
- **Lines.** Bridges holds 196 lines. 55 of them span 1 km or more from end to end: the Øresund
  Bridge spans 8,335 m, while Charles Bridge spans 503 m and is a point a traveller goes to.
- **Outlines.** One column holds each place's one outline (Archaeology, 1,759) and one its line
  (Bridges, 196), with the drawing source in a column beside each. Of 94 World Heritage sites
  that hold an outline, 3 hold one more than three times their inscribed area: Mount Carmel
  36.6 times, Bet She'arim 6.2 times, Copán 4.1 times, which is a buffer zone, not the property.
  The OpenStreetMap layer keeps only points for Museum Island (relation 7392626), Naqsh-e Jahan
  Square (relation 15540548), Bremen's Marketplace (relation 16138006) and the Qutb complex
  (way 818709474).
- **Points.** `experience_locations` holds 24,915 rows. 23,814 of the 24,297 standing places
  hold exactly one point; 151 hold two to four. Of those, 4 are cast groups (*Maman*'s four casts
  in Bilbao, Ottawa, Minato and London), 34 are parts holding a list line's point, and about 113
  hold two sources' coordinates of one place: Virunga's lie 114 km apart, the Ustyurt Plateau's
  188 km, the Cave of Altamira's 752 m. 305 places hold a coordinate more than 250 m from one of
  their source records' reported coordinates.
- **Placement.** `experience_location_regions` holds 71,234 per-point rows, and
  `experience_shape_regions` 8,289 geometry rows (area 4,970, line 602, nearest 1,301, record
  1,416). `refresh_place_regions()` reads both.
- **Lies within.** A pin inside another place's outline would make 300 pairs over 177 outer
  places. Most read true on the ground: the Curia Julia in the Roman Forum, the Propylaea on the
  Acropolis, Wat Phra Kaew in the Grand Palace. Some are upside down or one place twice: Deir
  el-Bahari "in" Hatshepsut's temple, Vijayanagara "in" the Group of Monuments at Hampi, the
  Chinese pyramids "in" Maoling.
- **Hand placements.** `experience_regions` holds no manual row today, and a manual row is
  deleted with its region. Only 251 of the Wikivoyage view's 4,301 regions hold members.

Five ADRs were written for the point tables alone, and others carry a half about points:
ADR-0027 (a point's identity), ADR-0117 (the pairing's completeness), ADR-0137 (the ten-metre
adoption), ADR-0140 decision 3 (a point's short move), ADR-0145 (an edition's points), the point
half of ADR-0025 decision 5, and the point rows ADR-0197 and ADR-0207 place a record by. ADR-0225
narrowed several of them in the model; this ADR states what each keeps once the slice is built.

## Decision

**1. The place holds its ground.** Built in the pull request that accepts this ADR.

- `experiences.location` is the place's one coordinate: a claim, held by the gate and by a
  curator's claim as any field is.
- `shape` is stated. `default_shape()` gives it unless a curator pinned it (`shape_pinned_by`,
  `shape_pinned_at`), and a World Heritage site the list gives components to is always `none`,
  pinned or not (ADR-0218 decision 3).
- `pin`, `extent` and `shape_min_zoom` are derived by one BEFORE trigger, `place_ground()`, on
  every insert and every write of the coordinate, the outline, the line or the shape, and
  nothing else writes them. A part gained or lost and a kind record that joins or leaves the
  place write the shape again where its default changed (`settle_place_shapes()`), so the same
  trigger settles the row.

The default rule as built, the first that applies:

| The record | Its default shape |
|---|---|
| a World Heritage site the list gives components to | `none` |
| a record of the type `street` or `promenade` | `line` |
| a `bridge`, `tunnel`, `dam` or `aqueduct` whose own line spans 1 km or more end to end | `line` |
| a `square` | `area` |
| a record with parts | `none` where its parts' pins lie more than 1 km apart, else `area` |
| anything else | `point` |

Every type of each of a record's kind records counts, and a line stands over an area and an area
over a point. The parts' spread is measured when a point first gains parts; an area or a `none`
whose parts later move keeps its shape, as ADR-0218 decision 3 has it. The long structures are
the Bridges kind's types: the type vocabulary has no causeway, and an aqueduct is the same long
structure as a bridge (the Pont du Gard is typed an aqueduct). This narrows ADR-0218 decision 3's
list of a bridge, a tunnel, a causeway or a dam. A series a curator confirms is `none` at once
(the same decision), and that is #2126's to build.

The coordinate is emptied where an `area` holds its own outline or a `line` its own line: an
outline within 1 km of the place's point (`outline_reaches_place()`), a line within 5 km of it
(`line_reaches_place()`), one a curator claimed, or one on a place with no point to test it by
(ADR-0218 decision 6). A coordinate a curator claimed and the trigger empties moves to a new
column, `claimed_location`, and is the first point taken back when that geometry goes. Otherwise the place takes back its reference point: the
claimed coordinate, else its kind records' reported point, an admitted record's before a refused
one's, the lowest kind first.

`pin` is the coordinate where the place holds one, else a point on the surface of its own outline
or the point of its own line nearest the line's middle, and empty on `none`. `extent` is the box
of the own outline or line, set exactly where the coordinate was traded for it.
`shape_min_zoom` is the first zoom at which that box's longer side reaches 16 px.

Readers of where a place is read `pin`: the markers' predicates (`hasPinSql`,
`placeStandsAtSql`), the reader's position, crowding and distances. The run's comparison, a
curator's edit and the coordinate checks read `location`.

On the development catalogue the trigger gives:

| What changes | Places |
|---|---:|
| Bridges that become lines and lose their coordinate (the pin moves 289 m on average, at most 2,084 m) | 55 |
| Squares that hold their own outline and become areas without a coordinate | 2 |
| Squares that become areas and keep their coordinate | about 850 |
| Streets and promenades that become lines and keep their coordinate | about 900 |

Nothing a visitor sees moves yet: the map draws the point tables' points until decision 3 is
built.

**2. Each source's outline and line is its record's.** Built by a later pull request of #2652.

- Each source's outline and line is a row of `record_geometries` on that source's record (roles
  `outline` and `line`). It names the OpenStreetMap objects it was read from in the
  `node/…`, `way/…`, `relation/…` form, which `@tyr/shared/identifiers` owns.
- `experiences.boundary` and `path` hold a copy of the view the place shows, written by one
  function. That view is a curator's choice where one was made (`experience_view_choices`, field
  `outline` or `line`), else the view of the source with the lowest `display_priority`.
- The source columns beside them go: `boundary_source_id`, `path_source_id`, `path_source_ref`,
  `path_updated_at`.
- A World Heritage site's own outline is read from the OpenStreetMap layer by its `ref:whc` tag,
  and a square's surface by its item. The layer keeps those polygons: Museum Island, Naqsh-e
  Jahan Square, Bremen's Marketplace and the Qutb complex each hold an outline.
- Decision 1's trigger decides whether the shown outline or line is the place's own.

Two sources' outlines that differ raise no question. The check `outlines-disagree` lists a pair
whose intersection is under half their union (Copán: Archaeology's dig against the inscribed
property, once both are held). The check `outline-over-the-inscribed-area` names an outline more
than three times the inscribed area. A queue question waits until the first refill measures how
often outlines disagree.

This narrows ADR-0146 decision 3: the place no longer keeps the outline it holds while a card
asks; the source order shows one until a curator chooses on the view card. Its owner rule stands
on the record: a run replaces or clears only its own source's view (decisions 1 and 2), a
curator's claim refuses every run (decision 4), and a view moves with its record (decision 5).

**3. The point tables go.** Built by later pull requests of #2652.

- A place has one coordinate, decision 1's. Each source's coordinate is its record's
  `reported_location`, with `reported_location_rough` where the source gives it roughly.
- `experience_locations`, `experience_location_placements`, `experience_location_regions`, their
  triggers and functions, and `experiences.source_id` and `external_id` (ADR-0225 decision 6) are
  dropped, and the fresh database holds no point table.
- A run finds its place by its record's id through the resolver (ADR-0143 decision 3). Another
  kind's place is the same place by its item (ADR-0218 decision 13), or two places a curator is
  asked about by the near-places pass.
- A merge, a separation and an undo move records. The folded row keeps its coordinate and stays
  whole, so an undo restores it. ADR-0086 decision 3's folding of points went with ADR-0225. The
  separation refusals that exist only because points exist (`standsAtItsLine`,
  `leaveThePartStanding` in `membershipSeparation.ts`) go.
- The curator's point questions are keyed again. A question about where a list's line is (a
  rough point, a component's item) is keyed by the part's record in its whole (ADR-0225
  decision 8). A point correction is the place's coordinate edit. The tables are recreated empty
  and the runs propose again: no answer given on the development catalogue is carried (#2586).
- A visit keyed by a point goes with its routes (`/me/visited-locations/*`). A tick is on the
  place (ADR-0199).
- The World Heritage run pairs a component's record with its place over records. It tries the
  reference first, then the reported coordinate within 10 m, then the bare reference, then a
  name within the site, as Alta's 352 renumbered 352bis, Champagne and Getbol require. A site
  another property absorbed is tied to that whole as its part, and its own listing closes as
  `dropped`: Château de Chambord in the Loire Valley (933), the Burgess Shale in the Canadian
  Rocky Mountain Parks.

What each ADR written for the points keeps:

| ADR | What goes | What stands |
|---|---|---|
| ADR-0025 decision 5 | A point row written invisible, placed and published by a predicate | Contents other than points, a museum's works, are still written invisible and published by a predicate. A change to the coordinate a reader sees is held as one of the place's fields, which the gate holds per field (#519) |
| ADR-0027 decisions 1 to 6 | A stored point's identity by reference and ten metres, the pairing, the deduplication and the repair | Nothing. The ten metres within which the place's own coordinate is unchanged (`LOCATION_UNCHANGED_METERS`) was the place's before this ADR borrowed it, and stays |
| ADR-0117 | The completion of the location writer's pairing | Nothing of the writer. The pairing of records is ADR-0225's narrowing |
| ADR-0137 decisions 1 to 3 | The adoption of another source's point within ten metres, `adopted_ref`, and what the run read | Decision 4: a proposed change of the place's coordinate within ten metres is never worded as a move |
| ADR-0140 | Decision 3, a point's short move. Decision 1's "point a reader sees of another place" is that place's pin | Decisions 1, 2 and 4: a short move of the place's coordinate passes the gate as a field. Two sources' views closer than 250 m are no disagreement, and the check `coordinate-disagrees-with-a-source` lists one farther (305 places today) |
| ADR-0143 decision 3 | "The run places its membership on the place's point", and ADR-0137's ten metres on a place of several points | The resolver. A joining run's coordinate is its record's view, compared as ADR-0140 decision 4 says |

The rule #2124 proposed for the cutover, that a place's shown coordinate becomes its coordinate,
is not carried: the area is refilled by its runs (#2652).

**4. A cast group is a whole whose casts are parts of the role `copy`** (ADR-0225 decision 24).
Built by a later pull request of #2652.

- Each cast is a place of its own, named by where it stands, with its coordinate. It is a part
  of the work with the role `copy` (`source_records.part_role`), through Public art's record of it
  in the whole, keyed by the id of the Wikidata statement the cast is read from
  (`wikidata-statement`).
- The work is `none` and holds no coordinate. `cast_points` is dropped.
- *Maman* is a whole of its casts in Bilbao, Ottawa, Minato and London. A tick on the cast in
  Bilbao is a visit to the work, and no "k of N" is shown, as ADR-0145 decision 5 and ADR-0206
  have it.

This narrows ADR-0145:

- decision 1: an edition is no longer one place with a point at every cast, but a whole of places;
- decision 3: no anchor is written, since the whole holds no coordinate;
- decision 4: a cast is told apart by its record's key, not by the work's reference together with
  its coordinate, and a cast that leaves Wikidata ends its record's listing (ADR-0217).

How a cast is recognised (decision 2, as ADR-0155 narrows it) stands. A cast group a curator
confirms from any other source is #2126's.

**5. Placement has one owner, and reads the place's ground.** Built by a later pull request of
#2652.

- `experience_shape_regions` gains the basis `point`: the leaves that hold the place's
  coordinate. Every basis of ADR-0207 that read a place's points reads its coordinate. The
  nearest rule takes the leaf nearest the coordinate, or nearest the reference point on a place
  that holds none.
- The `line` basis reads the view decision 2 shows. A whole takes its parts' rows of every
  geometry basis, as ADR-0207 and ADR-0211 have it.
- `experience_location_regions` is dropped. `refresh_place_regions()` reads
  `experience_shape_regions` alone and still reads no geometry.
- Placement (`services/sync/regionAssignmentService.ts`, `services/sync/placement.ts`) places the places whose coordinate,
  outline or line changed, and never a point.

This narrows ADR-0207 decision 1 (a place's points' regions become its coordinate's, a basis of
the one table) and decision 3 (the refresh reads one table, and a row's listing comes from the
place's and its parts' gate, not from points). It narrows ADR-0197 decision 2 (the points a
place shows become its own ground and its direct parts' ground) and decision 3 (the expected rows
come from `experience_shape_regions`).

The Øresund Bridge is in Hovedstaden and Skåne by its line, and Museum Island is placed by its
outline once it holds one. Haghpat–Sanahin reads the same rows in Map mode and in Discover.

A place's country is not stored. It is read from where the place is placed: the country region
its placement falls in, per point of view (the ruling of 2026-11-17 on #2579; decided for S5 on
#2652 on 2026-12-02). Until the canon brings points of view, the base-layer view (GADM) is the
one reading. A source's own country list stays on that source's record, as its view of the place.
`country_codes` and `country_names` go as stored fields of the place, and with them the review
card's question about a source changing a place's country. A screen shows a country only where a
use case needs one: the curator's place line and the search hint show the place's region from
placement instead. The later pull request of #2652 that builds this decision's placement builds
it; the one that accepts this ADR builds none of it. On the Aras, a chapel on the Iranian bank reads Iran because the
base-layer view places it there, whatever a source's list says.

**6. What lies within what is derived.** Built by a later pull request of #2652.

`experience_lies_within` (inner, outer, basis `point` or `outline`) is written by one function,
`refresh_lies_within()`, when a coordinate, an outline or a part relation changes. A place lies
within another when its pin is inside the other's own outline, or its own outline lies 99.5 %
within it. Guards:

- no pair a part relation links: "part of" stays derived from part records (ADR-0225
  decision 20);
- only an offered place's own outline counts as an outer, and a buffer zone is never one;
- the inner place is never larger than the outer;
- a place of an area type, a whole or a component is never the inner place by its point alone;
- a pair whose names match by the near-places rule, and two outlines that hold each other, are
  an identity question for a curator on the near-places card, not a pair;
- a curator's no to a pair is remembered (`refused_at`), and the pair is not derived again.

The area-type, whole and component guard is the queue owner's decision of 2026-12-02 on #2652.
It keeps the Curia Julia in the Roman Forum and Wat Phra Kaew in the Grand Palace. It removes
Deir el-Bahari in Hatshepsut's temple, Vijayanagara in Hampi and the Chinese pyramids in Maoling.
The pull request that builds it names the area types.

On the card, the Alexander Column "stands on Palace Square", and the square lists what stands on
it. A visit to the inner place counts the outer as visited, read and never stored (ADR-0219
decision 9). "k of N" counts no place that only lies within. Proximity without an area is
neither: the Children's Peace Monument stands 175 m from the Genbaku Dome.

This narrows ADR-0046 decision 6. Geometry alone no longer "only ever produces a proposal for a
curator": it derives "lies within", which the card shows and a visit reads without a curator's
answer. Geometry still never makes a part: "part of" is a source's claim or a curator's answer.

A World Heritage component seen only inside a larger place (the Praetorium of Cologne in the
Archäologische Zone Köln) is not built here, and is #2060's, an issue of its own that waits on #2059,
#2134 and #2652. "Seen only inside" says what a visitor finds at a part, so it extends the part's mark of
what a visitor finds there (ADR-0218 decision 2, built by #2059) rather than "lies within", which
geometry derives. Its container is not in the catalogue, the class is 2 of 120 components, and no
source proposes it. The maintainer moved it out of #2652 on 2026-12-02.

**7. A placement made by a person moves with its region** (ADR-0219 decisions 6 and 7). Built
by a later pull request of #2652.

- A manual row of `experience_regions` lists the record in every other world view in the region
  that covers its region there (ADR-0219 decision 4, as ADR-0224 decision 5 narrows it: the
  smallest region whose bricks hold all of the region's). It is written as a row of basis `named`
  in `experience_shape_regions`.
- Where no region of a view holds all of the region's bricks, that view does not list it. A
  region drawn by hand that holds no division lists it in its own view only (ADR-0225
  decision 34).
- When the region is deleted, merged, flattened or pruned, `db/regionWriter.ts` moves the row to
  the region that takes its place, in the same transaction, and records the change
  (`region_changes`).
- The move is plain where that region holds the same bricks. Otherwise the row keeps
  `former_region_name` and `offered_region_ids`, and the curator is asked in the review queue,
  with the new regions offered.

A region replaced as an entity (Artsakh) is not built here: no act of the admin panel closes a
region yet, and the rule for a tick on it belongs to the slice of visits.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Take the point tables out only, and leave the shape defaults, the record outlines, "lies within" and the hand placements to later issues | It costs less now (about +4,500 / −11,000 lines against +9,500 / −14,000), but it leaves #2125's and #2580's requirements open in a slice the regime marks moved (`docs/tech/model-transition.md`). |
| Build the model's region side: bricks, releases, points of view, placement onto bricks | It waits for a canon release that does not exist (#587). It would replace ADR-0219 decision 4's "the divisions are the bricks", and the model's own estimate is 24,000 to 31,000 lines before its code. |
| Keep the points and make each place's shown point its coordinate at the cutover (#2124's rule) | It is a data migration, which the transition regime forbids. The area is refilled by its runs. |
| A curator chooses between two sources' outlines in the queue at once (ADR-0146 decision 3 as written) | How often two outlines disagree is not measured, and a question per pair could flood the queue on the first refill. The check lists them, and the choice stays on the view card. |
| Derive "lies within" from any pin inside any outline | Of the 300 pairs today's outlines give, the wrong ones read upside down on the ground (Deir el-Bahari "in" Hatshepsut's temple). |
| Build #2060's "seen only inside" relation and the model's `within` statement | It is a mark on the part of what a visitor finds there (ADR-0218 decision 2), not a relation geometry derives. Its one named case needs a container the catalogue does not hold, and no source proposes it. #2060 builds it. |
| Keep a place's countries as stored fields beside its placement | Two answers to one question drift apart, and a stored list names one point of view where the regions hold several (#2579). A source's list stays on its record. |

## Consequences

**Positive:**

- A place has one coordinate and one pin. A reader asks where a place is in one way, and the
  location writer, the curator's point writer, the point triggers and the point checks go with
  the tables.
- A long bridge is framed by its line, and an area that holds its own outline asks no curator
  which source's point is the square.
- Each source's outline is kept beside the others, so a second source's outline no longer
  overwrites or waits behind the first.
- Placement has one table and one owner, and Map mode and Discover read the same rows.
- A traveller who saw the Alexander Column has been on Palace Square, and the card says so.
- A placement made by hand survives a flatten or a merge of its region.

**Negative / Trade-offs:**

- About 113 places that hold two sources' coordinates today show one pin. The other source's
  coordinate lives on its record, and the 250 m check lists the place (Virunga, Ustyurt), where
  before both points were on the map.
- Until decision 3 is built, the map draws the points while crowding and distances read the
  pin. The two differ on the 55 bridges and 2 squares whose coordinate the trigger emptied, so for
  that time a distance to the Øresund Bridge is measured from its deck and its marker stands where
  its point stood.
- The point side tables are recreated empty: 652 hints, 291 hint suggestions and 736
  component-item proposals on the development catalogue are proposed again by the runs.
- An outline shown by the source order may be the less fitting one (a dig's outline where the
  inscribed property is the place) until a curator chooses. The check names those pairs.
- A temple that truly stands inside a sanctuary is missed by "lies within" until it holds an
  outline of its own, because its point alone does not count.
- A hand placement on a Wikivoyage region that holds no members (4,050 of 4,301) is listed in
  that view only.
- ADR-0027, ADR-0117 and ADR-0137 stay in force for the code until the pull request that drops
  the point tables lands.

## References

- Related ADRs: ADR-0218 (shape and pin; decisions 1 to 6 and 11 are built here), ADR-0219
  (decisions 4, 6 and 7), ADR-0224 (decision 5), ADR-0225 (decisions 6, 8, 20, 22, 24, 29, 32, 34
  and 38), ADR-0226 (the reference map), ADR-0207 and ADR-0197 (placement), ADR-0146 (an
  outline's owner), ADR-0145 (editions), ADR-0143 (the resolver), ADR-0140, ADR-0137, ADR-0117,
  ADR-0027 and ADR-0025 (the points)
- Related docs: `docs/tech/model-transition.md`, `docs/tech/experiences.md` § Location model and
  § Region assignment, `docs/tech/geometry-columns.md`
- PR / issue: #2652 (absorbing #2124, #2125, #2577, #2580 and #2583), queue #2458, #2126, #2060

**Amended while Draft (2026-12-02, #2652):** decision 5 left open where a place's countries are
read from, as a question for the maintainer. The maintainer decided it on #2652 the same day,
before the pull request that accepts this ADR landed: a place's country is read from its
placement and is no longer stored. Decision 5 now says so, and the alternative of keeping the
countries as stored fields is recorded as rejected. The same day the maintainer moved #2060 out of #2652 into an issue of its own, and decision 6
now names it and says why it is the part's mark and not "lies within".
