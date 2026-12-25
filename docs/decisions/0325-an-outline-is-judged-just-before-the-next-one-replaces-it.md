# ADR-0325: An outline is judged just before the next one replaces it

**Date:** 2026-12-25
**Status:** Accepted — decision 2 narrowed by [ADR-0326](0326-the-coarsest-outline-is-made-at-25-km.md)

---

## Context

Opened on England and zoomed out to just below map zoom 3, the whole of Europe turned angular at once:
Spain was nearly a square, Iceland a star (#3630). One small step closer the coasts were right again.

The map draws a region from one of several stored outlines, each for a range of tile zooms. A tile of zoom z
is drawn until the map reaches zoom z + 1, stretched to twice its size, so an outline is furthest from the
real coast at the end of its last zoom. ADR-0031 judged it at the start: 50 km "is 2.5 pixels at zoom 2" is
right when a tile of zoom 2 first appears, and 5.1 pixels just before it goes. In 512-pixel tiles:

| Outline | Tile zooms | Start of the last zoom | Just before the switch |
|---|---|---|---|
| 50 km | 0-2 | 2.6 px | 5.1 px |
| 10 km | 3-4 | 2.0 px | 4.1 px |
| 1 km | 5-8 | 3.3 px | 6.5 px |

On the screen the first two rows are corners anybody sees, and the third turns the inner coast of Mykonos
into a polygon.

ADR-0031 accepted the first row for the cost of the world tile on the administrative mirror, 898 ms against
626 ms. The maintainer decided on 2026-12-25 that every outline is brought under a limit on the screen, with
the cost measured beside it.

## Decision

**1. An outline is served only while it is at most two pixels off just before the next tile zoom replaces it.**
The number in force is 2.05: 10 km at zoom 3 and 5 km at zoom 4 come to 2.04 each, and a strict 2 would draw
both zooms from the next finer outline. For a tile of the continents over Norway that is 69 ms for 5 at zoom 3
and 198 ms for 73 at zoom 4, for four hundredths of a pixel.

What is counted is the outline's tolerance, not the furthest point of a coast: `ST_CoverageSimplify` takes out
what is small in area, and the 10 km outline is made from the 5 km one, so a narrow inlet can go whole. Over the
mainlands of France, Iceland, Ireland, Italy, Poland and Spain, 95 % of the coast lies within 2.5 pixels of the
10 km outline just before zoom 4 and within 2.1 of the 5 km one just before zoom 5; the tips of the longest
inlets are 3 to 8 pixels off.

**2. The rule is one function, and every tile function asks it.** `tile_outline_tolerance(z)` answers the
largest tolerance a tile of that zoom may be drawn from, and an outline is served where its own is no larger.
No function holds a zoom number for it, but for the 1 km outline of decision 3, so a new outline is served
where its tolerance fits. With today's
stored outlines that gives:

| Outline | Tile zooms | Just before the switch |
|---|---|---|
| 50 km | 0 | 1.3 px |
| 10 km | 1-3 | 2.0 px |
| 5 km | 4 | 2.0 px |
| 1 km | 5-6, and 7-8 until decision 3 is built | 1.6 px, then 3.3 and 6.5 |
| the real one | 9 and on | none |

No stored outline changes, and nothing is computed again.

**3. Zoom 7 and 8, and a region over the display budget, wait for one more stored outline.** Between the 1 km
outline and the real one nothing is stored, and the real one at zoom 7 costs 170 ms for England and 2 s for
Aysén in Chile, whose fjords have 638,830 points. A row whose real outline weighs more than 10 MB is drawn
from the 1 km one from zoom 9 on as well (ADR-0031, decision 5): the continents, the United Kingdom, Canada,
Chile and others, 42 rows with their divisions. An outline of 250 m, 1.6 pixels just before zoom 9, answers
the first and brings the second four times nearer. Made with `ST_CoverageSimplify` it is 9.6 MB for Europe
instead of 74 and takes 18 s. Until #3630 brings it, zoom 7 and 8 are named as over the limit in the test,
which fails when they no longer are.

This replaces ADR-0031 decision 2's sizing of the 50 km outline and the zooms of its decision 4. The floor
under an outline's parts, the shared borders and the display budget stand as they were.

## Consequences

- **A coast looks like itself at every zoom up to 7**, and from 9 for every region under the budget.
- **More small islands are drawn from afar.** The 10 km outline keeps parts from 100 km², so Bornholm and
  the larger Cyclades are on the map at zoom 1 and 2, where the 50 km one dropped anything under 2,500 km²
  other than a region's largest part. The 5 km one keeps every part, so Gozo is back at zoom 4.
- **Tiles cost more at the zooms that change.** Measured on 2026-12-25 on the development database, one tile
  at a time, the median of three, sizes gzipped:

  | Tile | Before | After |
  |---|---|---|
  | every region without children, zoom 1, Europe | 13 ms, 71 kB | 45 ms, 129 kB |
  | the same, zoom 2 | 9 ms, 57 kB | 27 ms, 98 kB |
  | the continents, zoom 4, Norway | 3 ms, 3 kB | 74 ms, 28 kB |
  | the countries of Europe, zoom 4, Norway | 2 ms, 3 kB | 41 ms, 29 kB |

  Zoom 0, 3 and every zoom from 5 on answer the same bytes in the same time. Martin keeps a tile once it is made.
- **The limit is tested on what is drawn.** `backend/src/db/tileOutline.db.test.ts` asks each tile function
  which outline it serves at each zoom, reads that outline's tolerance out of the trigger that makes it, and
  fails above 2.05 pixels. On the functions before this decision it fails for all six layers.
- **The tile functions have a file of their own**, `db/init/23-tiles.sql`, which `npm run db:migrate` applies
  again, so a change of them needs no migration.
- **#2986 has the same rule to keep** when `shapes` replaces these columns.

## Alternatives Considered

- **A smaller tolerance for the stored outlines.** Every row would be computed again, and it buys nothing the
  next outline does not already give: the zooms were wrong, not the outlines.
- **A strict two pixels.** See decision 1.
- **The real outline at zoom 7 and 8, thinned as the tile is made.** With `ST_SimplifyPreserveTopology` it takes
  0.5 to 2.6 s. With plain `ST_Simplify`, at one unit of the tile's grid, it takes 0.1 s for Aysén. ADR-0036
  permits no such call, for a reason that does not reach this one: it was about stored outlines, whose
  crossings `ST_MakeValid` turned into holes. Over ten real coasts the thinned tiles hold fewer false holes
  than the whole ones (382 for 2,199 in Aysén), and the area moves by 0.04 % at most. It is left out because
  it cannot help the 42 rows, which are too heavy to read, and one stored outline serves both.

## References

- #3630; ADR-0031, ADR-0036
- `docs/tech/geometry-columns.md` § Which outline a zoom is drawn from
