# ADR-0346: The relief is drawn a zoom nearer from finer heights, and the water's edges are lines

**Date:** 2026-12-28
**Status:** Accepted

---

## Context

The relief under the traveller's map ends at zoom 6, and the streets take over from zoom 8 (ADR-0315). In between the picture is drawn up to four times larger than it was made, and twice that on a phone's dense screen. The maintainer met it three times in a week, over Lake Ladoga, the Alps and the Western Sayan: "soap" where hills, rivers and coasts should be.

ADR-0315 turned zoom 7 down because its heights, ETOPO 2022 at 30 arc-seconds, hold no more detail there. The same dataset is published at 15 arc-seconds, under the same licence.

Four ways were drawn side by side for the Alps at zoom 7.8 and for the Western Sayan at zoom 7.4 on a dense screen. Finer hills alone left the rivers fat and soft. Lines alone left the hills soft. Both together were sharp.

## Decision

1. **The relief is drawn for zooms 0 to 7**, from ETOPO 2022 at 15 arc-seconds. This replaces "zooms 0 to 6" in ADR-0315 decision 2.
2. **From zoom 6 its picture holds no line.** The coasts, the lakes' edges and the rivers are lines of the map's own, drawn from vector tiles, so they are sharp at every step and on every screen. The picture keeps the land, the sea and the lakes as areas. Nearer than zoom 8 the lines give way to the streets' own water.
3. **The lines are Natural Earth's**, as the picture's areas are, and lie in the file of names, `/ground-names`, which the map reads at each of those zooms already. So they ask for no new request.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Zoom 7 and nothing else | The rivers and coasts are still enlarged, and on a dense screen it shows |
| Lines and nothing else | The hills are the larger part of what is soft |
| The streets' tiles from zoom 6 or 7 | A tile weighs 100 to 270 kB there, and a country framed at that zoom needs six to nine of them |
| Heights from GEBCO at 15 arc-seconds | Public domain and as fine, but a second source beside the one the picture is drawn from |
| Zoom 8 too | The streets are there, and the heights hold nothing for it |
| Coasts from OpenStreetMap's simplified outlines | Closer to the coast the streets bring, but remade every day under one address, so a build could not check what it drew from |
| A file of the lines' own | One more request at every step, for the same bytes |

## Consequences

**Positive:**
- Hills, rivers and coasts are sharp from the world to the streets.

**Negative / Trade-offs:**
- The two files of the relief grow from 58 to 164 MB, and the file of names from 1.4 to 7.5 MB. They are fetched once by a stack.
- Drawing the picture anew takes 5 GB of sources from a slow server and some hours, where it took 1.6 GB and a quarter of an hour. It is done only when the recipe changes.
- At zoom 8 the coast changes from Natural Earth's to OpenStreetMap's, as it did before.

## References

- Related ADRs: ADR-0315 (decision 2 narrowed)
- Related docs: `docs/tech/experience-map-ui.md`, `docs/tech/external-services.md`, `martin/README.md`
- Issues: #3743, #875
- Sources: [ETOPO 2022, 15 arc-seconds](https://www.ncei.noaa.gov/products/etopo-global-relief-model); [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/)
