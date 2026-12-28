# ADR-0315: The traveller's map is a relief globe of our own, and streets come in near

**Date:** 2026-12-24
**Status:** Accepted — its last sentence, on the tools of a curator and an administrator, replaced by [0343](0343-every-other-map-lies-on-one-basemap-a-deployment-may-choose.md); decision 2 narrowed by [0346](0346-the-relief-is-drawn-a-zoom-nearer-and-the-waters-edges-are-lines.md)

---

## Context

ADR-0314 decision 5 keeps the map quiet by fading OpenStreetMap's tiles. It is quiet, and it looks like every other map with dots on it. A tile of Europe also carries its own country names, each in the local script, its own borders and its own roads, all under the regions and the pins. A traveller who opens *Europe* reads "Česko" and "България" on the map and "Czechia" and "Bulgaria" in the list beside it, and a raster tile's names cannot be moved, translated or taken out.

The maintainer chose the look from printed atlases: relief, seas coloured by their depth, brown lettering that lies inside its land, a city drawn as the mass of its buildings. Flat fills of one colour, the first form of this decision, were tried and turned down.

The first screen also waits on a server whose policy does not let an app depend on it (#651).

## Decision

1. **The traveller's map is a globe**, which flattens as it comes near.
2. **Its ground is drawn by us**: relief lit from the north-west, seas by depth, lakes and rivers, in a light and a dark set. `martin/ground/draw.py` draws it from ETOPO 2022 (NOAA, CC0) and Natural Earth (public domain). The two files, zooms 0 to 6, are drawn by a workflow when their recipe changes and published as a release of this repository. A stack fetches them once, checks them against the sums committed beside the script, and Martin serves them. The repository holds the recipe and not the files.
3. **From zoom 8 the streets, water, woods and buildings come in over it**, drawn in our own colours from OpenFreeMap's vector tiles of OpenStreetMap data. No server outside is asked for the map before that.
4. **The names are the regions' own**, as the list beside the map writes them, lettered as printed atlases letter a land. A name stands in capitals spread over its land, along the parallel, and lies on the globe, so it bends and narrows with the land under it. Where a land is long and slants or bends, the name runs along it on one gentle arc (Sweden, Italy, Argentina). These are Eduard Imhof's rules for map lettering. Seas and oceans are named in spaced italics the same way. A name with no room yet waits until the map comes nearer. No name has a plate.
5. **From afar the heat of ADR-0333 lies on the relief**, under the regions, in steps with an edge between them. A blurred heat lay over the relief like smoke.

The tools of a curator and an administrator keep the tiles they have.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| The faded OpenStreetMap tiles at every zoom | The names repeat the list's in another script, and a raster can hold neither our colours nor a globe's lettering |
| Names set level and tight, facing the reader, as large as the land allows | Tried first. They read as a set of tags laid over the globe, not as part of it |
| One flat colour of land on one of sea | Built first. It says nothing about the land, and the maintainer turned it down |
| Natural Earth's ready-made relief raster | Its colours are fixed, its sea has little depth, and there is no dark set |
| Relief worked out in the browser from height tiles (`hillshade`) | It shades and does not colour by height or depth in every browser we serve, and it costs a phone's battery on every frame |
| Mapbox, MapTiler, Stadia | A key, a price past a free tier, and one more account to hold |
| Protomaps, the planet as one file of our own | Over 100 GB of disk and a file to renew. It uses the same data, so it stays the way out if OpenFreeMap closes |
| Keeping the ground's files in the repository | Built first, at 18 MB. A zoom deeper they are 58 MB, and every redrawing would stay in the history for good. The maintainer turned it down: what a script makes is made by a job, not committed |
| Drawing the ground on every stack | 1.6 GB of sources and a quarter of an hour on six cores, for a picture that is the same everywhere |
| A zoom deeper still, 7 | Twice the files again (76 MB more), from heights that hold no more detail there |

## Consequences

**Positive:**
- The world, a continent and a city read as sheets of one atlas, in both themes, and name places as the list does.
- The first screen asks nobody outside for its map.
- OpenStreetMap's tile server is no longer used on a traveller's map (#651).

**Negative / Trade-offs:**
- A stack that has never fetched the ground, and cannot reach GitHub, has a map without relief: a plain ground under the regions.
- OpenFreeMap is free, asks for no key and promises no uptime. Without it the map keeps its ground, its regions and its places, and has no streets.
- Between zoom 6 and 8 the relief is drawn larger than it was made, so it is a little soft.
- A globe shows one side of the world at a time.
- Exact density is no longer read from colour: a dot's size says "many here", not how many.

## References

- Related ADRs: ADR-0006, ADR-0314
- Related docs: `docs/tech/experience-map-ui.md`, `docs/tech/external-services.md`, `martin/README.md`
- Issues: #878, #651, #2596
- Sources: [ETOPO 2022](https://www.ncei.noaa.gov/products/etopo-global-relief-model), NOAA National Centers for Environmental Information, DOI 10.25921/fd45-gt74; [Natural Earth, terms of use](https://www.naturalearthdata.com/about/terms-of-use/); [OpenFreeMap](https://openfreemap.org/)
