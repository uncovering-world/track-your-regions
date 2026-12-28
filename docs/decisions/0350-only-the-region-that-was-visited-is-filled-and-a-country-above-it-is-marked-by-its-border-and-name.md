# ADR-0350: Only the region that was visited is filled, and a country above it is marked by its border and name

**Date:** 2026-12-29
**Status:** Accepted
**Issue:** [#3695](https://github.com/uncovering-world/track-your-regions/issues/3695)
**Narrows:** [ADR-0219](0219-a-visit-is-one-row-on-what-the-traveller-met-and-a-tick-on-a-region-moves-or-asks-when-the-region-goes.md)
decision 3 (it says a region above a counted one is painted, and not how)

---

## Context

Visits are counted on the travel canon, and until it exists on the smallest regions of a world view (ADR-0219 decision 3, ADR-0292
decision 2). A country is counted among countries because it holds a counted region. The map painted both alike: on the map of Europe a
traveller who had been to Moscow saw the whole of Russia in the strong green of a visit. On the map of the world, which draws the
smallest regions, the same traveller saw Moscow alone.

The maintainer ruled on 2026-12-29 that the travel region is what is marked, and that a trip to Moscow must not answer for the whole of
Russia. A country that holds a visited region may be marked, but not in the same way.

## Decision

1. **The strong fill belongs to the counting layer.** A counted region is filled on every level of the map, also where the level draws
   larger regions: the map of Europe fills Moscow inside Russia.
2. **A region above a counted one is not filled.** Its border and its name are green. Over the whole world its name alone is.
3. **A country with no regions of its own is on the counting layer**, so it is filled: Malta.
4. **The lighter tick keeps its light fill** ("France, I am not sure where"), since no region under it is known.

What is counted does not change, nor what the lists say.

## Alternatives considered

- **Fill the country whole wherever one region of it was visited.** Rejected by the maintainer: it claims ground the traveller never saw.
- **Fill the country in a lighter green.** That is the look of the lighter tick, which says something else.
- **Draw the smallest regions on every level.** The map of Europe would lose its countries, which its list names.

## Consequences

- A traveller with a visited region under the open level's shapes asks for a second set of tiles on that level. Nobody else does.
- When the travel canon marks its own regions, the fill follows the counting layer and this decision stands.
