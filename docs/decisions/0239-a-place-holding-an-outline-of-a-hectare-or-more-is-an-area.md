# ADR-0239: A place holding an outline of a hectare or more is an area, drawn from the zoom its first piece reads at

**Date:** 2026-12-03
**Status:** Accepted — decision 4 narrowed by [ADR-0241](0241-the-map-reads-a-regions-outlines-and-lines-for-its-view.md); decision 3 narrowed by [ADR-0242](0242-each-part-of-a-serial-site-holds-its-own-outline-and-the-site-holds-none.md): a serial site holds no outline, each part holds its own; decision 1 narrowed by [ADR-0354](0354-a-curators-outline-is-a-view-of-the-place-no-source-holds-kept-by-a-claim.md): a curator's outline is the place's own at any distance; decision 2 narrowed by [ADR-0330](0330-a-place-turns-into-its-outline-when-its-shape-is-as-long-as-its-dot.md): the first piece reads at 14 px, at an exact zoom
**Issue:** [#2652](https://github.com/uncovering-world/track-your-regions/issues/2652), queue #2458
**Narrows:** [ADR-0232](0232-a-place-holds-its-ground-each-sources-geometry-is-its-records-and-the-point-tables-go.md)
decision 1 (the default rule's table, `shape_min_zoom` read off the box of the whole outline, and
`extent` and `shape_min_zoom` set only where the coordinate was traded)

---

## Context

On 2026-12-03 the maintainer asked for two things. The Palaces and Parks of Potsdam and Berlin
(559) holds a 644 ha outline and is still a pin at every zoom until it is selected, and the Berlin
Modernism Housing Estates (552) are the same. A place that holds an outline should be drawn as its
outline once the outline is big enough on screen, and that zoom should depend on the size: Potsdam
early, a small square only close in. This confirms ADR-0218 decision 11's "below the zoom where an
outline reads, an area is its pin", which that ADR held as the session's until the maintainer
confirmed it.

ADR-0232 decision 1 makes a place an area only by its kind's type (a square) or by its parts. A
World Heritage site, a dig or a cathedral that holds its own outline stays a `point`, and a point
draws its outline only when it is hovered or selected (ADR-0218 decision 11). On the development
catalogue on 2026-12-03, read only:

| Points holding an outline | Places |
|---|---:|
| Holding one (2,167 kind records) | 1,814 |
| Its outline lies over 1 km from its point (`outline-away-from-its-place`) | 101 |
| Its outline covers over three times the inscribed property (Lumbini, Anticosti, Nahanni, Mount Athos, Copán) | 17 |
| Its outline is under 1 ha | 561 |
| Its outline is 1 ha or more: an area by this ADR | 1,135 |

By kind, the 1,135 are Archaeology 835, World Heritage 399, Places of worship 88, Towers 2 and
Monuments 2 (a place in two kinds is counted in each). One hectare is where a cathedral splits:
Cologne Cathedral's outline is 0.80 ha and stays a pin; Amiens is 1.37 ha, Reims 4.15 ha,
Stonehenge 1.26 ha, the Colosseum 1.93 ha and Museum Island 8.7 ha become areas. A parish
church's footprint or Skara Brae's 0.2 ha is a drawing on a pin, not a place a traveller reads as
an extent.

The zoom from which an outline reads is the first at which its box's longer side reaches 16 px
(ADR-0232 decision 1). For an outline of several pieces the box spans the gaps between them:
Potsdam's six parks span 8 km, and that box reads from zoom 7, when each park is 3 to 13 pixels
across. Its largest park, Sanssouci, reads from zoom 9. Over the 1,135 the zoom by the first piece
is a median 11: 105 places from zoom 5 or less, 158 from 6 to 9, 707 from 10 to 12, 165 from 13 to
14.

A serial World Heritage site is `none` and drawn by its parts with the outline it holds (ADR-0218
decision 11), but the map has drawn that outline only for the open card. Of the 151 serial sites
holding an outline, every piece of the outline holds a part's pin or lies within 1 km of one in
110; in 34 a piece lies near no part, and 7 cover over three times the property. The Housing
Estates pass: eight areas cover six of the seven estates, and the Hufeisensiedlung in Britz, which
OpenStreetMap draws no area for, keeps its pin at 13.45, 52.448. Their box reads from zoom 6, their
largest piece from zoom 10.

Drawing the 1,135 sends their outlines in each region's batch. Today 719 grounds send 51,000
vertices; the 1,135 add 843,000, and 28 hold over 5,000. Cut by half a pixel at zoom 18, as every
ground is now (#2762), they send 7.26 MB over the catalogue and 647 kB for the heaviest; cut by
half a pixel of a 1,024-pixel frame where that is coarser, 3.0 MB and 197 kB (the Okavango Delta,
8,884 points left). That one outline takes Botswana's points read from 0.8 kB to 203 kB, and the
review of this decision asked that no place's ground pass about 20 kB: nobody reads a delta's
channels off a region's outline, which the basemap's water draws, and the outline only has to say
the traveller is inside the site. Capped at 800 vertices, the 2,291 grounds drawn on the restored
catalogue send 3.98 MB rather than 5.01 MB; 41 are cut coarser, the heaviest sends 18.8 kB (Los
Glaciares), the Okavango Delta 9.7 kB rather than 212 kB, and Toronto's PATH 16.2 kB rather than
96 kB. (The frame's cut here is in degrees of latitude, as decision 4 states, which is finer than the
197 kB measure above away from the equator.)

## Decision

**1. A place holding an outline of its own of a hectare or more is an area.** The default rule of
ADR-0232 decision 1 gains one row, after the parts and before `point`:

| The record | Its default shape |
|---|---|
| a record holding an outline of its own of 1 ha or more | `area` |

The outline is its own where it holds the place's point or lies within 1 km of it
(`outline_reaches_place()`, the test of `outline-away-from-its-place`), and it is no buffer zone:
it does not cover more than three times the area a World Heritage record of the place was
inscribed with. That test is one SQL function, `outline_over_the_property()`, which the check
`outline-over-the-inscribed-area` and the rule (`outline_makes_an_area()`) both call. The point is
the place's coordinate, else its reference point, so a place that traded its coordinate keeps the
shape. A curator's pinned shape stands over it, as over every other row, and a change of the
inscribed area settles the place again. The coordinate is traded for the outline as every area's
is, so the 1,135 hold no coordinate and are pinned on their outline: the pin moves a median 142 m,
3.0 km at the 90th percentile and 136 km at most (the Great Barrier Reef, whose point is on the
coast).

**2. An outline is drawn from the zoom its first piece reads at.** `shape_min_zoom` of an area is
the least zoom over the outline's pieces at which the piece's own box reaches 16 px
(`outline_min_zoom()`). A line keeps the zoom of its box. The frame a fly-to fits stays `extent`,
the box of the whole outline. Potsdam is drawn from zoom 9 and framed by all six parks.

**3. A serial object's outline is drawn under its parts' pins.** A record of shape `none` whose
outline holds or lies within 1 km of a pin of one of its parts in every piece, and covers no more
than three times its property, holds `shape_min_zoom`, the zoom of decision 2 (`whole_outline_zoom()`),
and no `extent` and no pin: it is framed and marked by its parts (ADR-0218 decision 11). The map
draws that outline from that zoom with its parts' pins over it at every zoom, and without a name
of its own. This narrows ADR-0232 decision 1, which sets `extent` and `shape_min_zoom` only where
the coordinate was traded. A whole whose outline holds a stray piece, as the Erzgebirge's one
0.2 ha area near none of its 22 parts, stays drawn for the open card only.

**4. A ground is cut by its size, and sent with 800 vertices at most.** The ground a region's
batch sends drops a vertex within half a pixel of the line its neighbours draw at zoom 18, or where
the place's frame spans 1,024 pixels, whichever is coarser, both in degrees of latitude
(`groundsOf`, `placeGrounds.ts`). A national park is seen whole, never along its fence; a square
200 m across is still cut at zoom 18. Where that leaves more than 800 vertices, about 18 kB, the
cut doubles until it fits (`ground_within()`, `GROUND_VERTEX_BUDGET`); a ground whose pieces hold
the vertices, which no cut thins, is snapped to a grid of the cut. A stretch shorter than a cell
goes, and the stretches it ran between stay: Toronto's PATH keeps 334 of its 1,684 stretches of
tunnel, and every metre of the network lies within 60 m of them.

**5. What the rule gets wrong is a curator's to pin.** A few single structures hold an outline of
a hectare or more drawn round the ground they stand on: the Warsaw radio mast, Pompey's Pillar and
the Mound of Glory. They become areas, and a curator who judges one a point pins it so.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Every outline of its own makes an area, whatever its size | 561 outlines under a hectare are a building's or a monument's footprint: Cologne Cathedral, Skara Brae. Drawn, they are a dot of a few pixels at the zoom a street reads, and the pin they replace says more |
| A threshold per kind | One hectare already splits the cathedrals where a traveller would, and a threshold per kind is a number to calibrate per kind with no case that needs it |
| The zoom of the box of the whole outline | Potsdam's 8 km box reads from zoom 7, when each park is a few pixels: the outline would replace the pin with specks |
| Drawing a serial object's outline without the piece test | 34 outlines hold a piece near none of the parts, a namesake area or a town; drawn under the parts they would draw the site where it is not |
| An `extent` for a serial object too | Its frame is its parts' (`focus`, ADR-0218 decision 11); a second frame would be a second answer to where it is |
| One cut for every ground, 0.0002° past 5,000 vertices as before | 7.26 MB over the catalogue and 647 kB for one place, against 3.0 MB and 197 kB cut by the frame, with nothing a screen shows lost |
| The cut by the frame alone | The Okavango Delta's 197 kB in one region's read, for channels the basemap draws |
| A cut by the zoom an outline is first drawn at, plus a few zooms | It bounds the error, not the bytes: a coast as long as the Delta's still sends its thousands of vertices |

## Consequences

**Positive:**

- The Palaces and Parks of Potsdam are drawn as their parks from zoom 9, Museum Island from zoom 11,
  Amiens Cathedral from zoom 13; the Housing Estates as their estates from zoom 10.
- The check and the rule read one test of a buffer zone, so an outline the check names never makes
  its site an area.

**Negative / Trade-offs:**

- The 1,135 lose their coordinate to their outline, and their pin moves. Their regions do not:
  placement reads the outline already (ADR-0218 decision 11).
- No data migration (`docs/tech/model-transition.md`): a place settles on its next write. The
  keeper settles the catalogue once after the merge, by writing the shape of every place that
  holds an outline or a line back to itself through `place_ground()`.
- A part moved by a run does not settle its whole's zoom; the whole's next write, or a part gained
  or lost, does.
- The region batch sends the new outlines: 3.98 MB over the 2,291 grounds drawn, 18.8 kB for the
  heaviest. A capped outline is coarser than a pixel close in: the Okavango Delta's edge lies up to
  1.9 km off its own, a straight edge across the channels at zoom 12, where the basemap's water
  shows them.

## References

- Related ADRs: ADR-0218 decisions 3, 6 and 11, ADR-0232 decision 1, ADR-0233, ADR-0235
- Related docs: `docs/tech/experiences.md` § A record's shape and its ground,
  `docs/tech/experience-map-ui.md`, `docs/tech/data-assertions.md`
- Issue: #2652 (the maintainer's request of 2026-12-03)
