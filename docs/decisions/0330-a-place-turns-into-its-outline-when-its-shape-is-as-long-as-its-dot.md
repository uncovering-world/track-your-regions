# ADR-0330: A place turns into its outline when its shape is as long as its dot

**Date:** 2026-12-30
**Status:** Accepted
**Issue:** [#3639](https://github.com/uncovering-world/track-your-regions/issues/3639)
**Narrows:** [ADR-0239](0239-a-place-holding-an-outline-of-a-hectare-or-more-is-an-area.md) decision 2
(from which zoom an outline is drawn) and
[ADR-0241](0241-the-map-reads-a-regions-outlines-and-lines-for-its-view.md) decisions 2, 3 and 4 (what
the map asks for a view, and the cut)

---

## Context

A place that stands on its own outline is a dot from afar and its outline from near. Three things made the moment wrong to the eye:

1. The database held the first whole zoom at which the largest piece is 16 pixels long, and a place doubles in length within one zoom.
   Siemensstadt in Berlin was 28 pixels long and still a dot, Gartenstadt Falkenberg 31.
2. The map asked for the outlines once it had come to rest. On the way in a dot stayed at any size; on the way out the last answer was
   still held. The same view looked different by how it was reached.
3. The list beside the map asked the same whole-zoom question on its own, so it has to follow whatever the map does.

Tried in pictures on Britz, Siemensstadt, Potsdam and Museum Island at zooms 9 to 11.5.

## Decision

1. **The moment is a size.** A place is its outline once its largest piece is 14 pixels long, the size of the dot it replaces. The
   database derives that zoom and holds it to its fraction (`shape_min_zoom`). A line is measured by its whole length.
2. **The change is clean**, with no half-tones.
3. **It is looked at every quarter of a zoom, during the movement.** The map holds one number, its zoom down to a quarter, as MapLibre's
   `global-state`, and the filters of the dots and of the outlines both compare with it. One view is the same from either side, and no place
   is a dot and an outline at once, or neither. The rule has one owner, `@tyr/shared/drawnZoom`.
   MapLibre lays a whole source out again when that number changes, so the dots of places that stand on an outline or a line are a source
   of their own, and the thousands of other dots do not read the number.
4. **What is sent is the quarter, not the fraction.** The server rounds the exact zoom up to the quarter the map draws from. Sixteen
   digits a place would be noise in the read of a continent.
5. **The outlines are asked for ahead**, one to two zooms past the view, each cut for the zoom asked. The view a map opens on asks only
   for what is drawn in it; the first zoom asks ahead as it starts. A reader who opens Europe and reads its list downloads no outline that is not drawn.
6. **The list and the counts of the folded places read the same number** through the same function.
7. **The largest piece decides**, not the span of all. By the span the Palaces and Parks of Potsdam would change while each park is a speck.
8. **An outline answers a pointer up to 5 pixels beyond its edge**, where nothing else is under it, so the smallest is a target of 24
   pixels, as a dot is (ADR-0353 decision 3). A dot and a town's circle answer before it.
9. **A reader taken to a place meets its shape**: it is framed at least one zoom past the moment of the change, where room allows.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Always the outline | Best for Britz; in the middle of Berlin the squares are specks of 2 to 5 pixels nobody can read or press |
| A cross-fade by the zoom | MapLibre works out a value of zoom and feature at two whole zooms and draws a line between them, so a fade takes a whole zoom. A dot at half strength reads as another kind of dot or as visited, and twenty of them are mud |
| The whole zoom kept, from 8 pixels | Still up to twice too late, and specks at the early end |
| Quarter zooms in the stored number alone | A filter's own zoom is the tile's whole zoom, so it would still round |
| Radius and opacity by `global-state` in place of the filters | A value that reads the feature too is worked out with the tile as a filter is, so MapLibre lays the source out again just the same |
| One source for all the dots | At each quarter of a zoom MapLibre lays out every one again: 20 ms over Germany's 1,634 and 132 ms over Europe's 13,658 at zoom 5, in the worker that also reads the map's tiles |
| Outlines ahead for the opening view as well | Europe opened at zoom 3 would send 33 kB of outlines in place of 8, to a reader who may only read its list |

## Consequences

**Positive:**
- A place is 14 to 17 pixels long when it changes, in place of 16 to 32.
- Of the 3,993 places standing on an outline or a line, 3,795 become it earlier, by up to a whole zoom. No place becomes it later.
- The outlines Europe opens with at zoom 3 weigh 8 kB in place of 11, though eight are drawn in place of six: each is cut for its zoom.

**Negative / Trade-offs:**
- At each quarter of a zoom the turning dots and the outlines are laid out again, off the main thread: 4 ms over Germany at zoom 5 and
  2 ms over Berlin, but 25 ms over Europe at zoom 5, where 1,940 places have an outline.
- The first zoom into a region reads outlines two zooms ahead at once: 33 kB over Europe from zoom 3.
- A flight that ends more than two zooms further in, or beyond the box read, lands before its outlines: they are dots for the length of one read.
- The dots and the outlines are two sources, laid out by MapLibre one after the other, so a frame between the two may still show the one or the other.
