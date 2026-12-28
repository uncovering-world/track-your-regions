# ADR-0343: Every other map lies on one basemap, OpenFreeMap's unless a deployment chooses its own

**Date:** 2026-12-28
**Status:** Accepted

---

## Context

ADR-0315 gave the traveller's map a ground of its own and left the other maps the tiles they had. Those are Discover's map and some twenty maps of the curators' and administrators' tools, on two servers a product should not lean on:

- **OpenStreetMap's own tile server** drew thirteen of them. It is paid for by donations for the project's own mappers. Its usage policy promises nothing, lets heavy use be blocked without notice, and asks an application to be able to change its tiles without an update.
- **CARTO's Positron** drew seven dialogs. Its terms since 2026-09-29 make free use depend on a key we do not have, and let CARTO watermark tiles asked for without one.

A block would reach every curator at once, as a map with nothing under the pins.

Anyone may run this product (#1177), so the repository can pick a default and not the operator's provider.

## Decision

1. **One basemap lies under every map but the traveller's and the satellite view**, defined in `frontend/src/constants/mapStyles.ts`. No map names a tile host itself.
2. **The default is OpenFreeMap's Positron**, a pale vector style of OpenStreetMap data. The pins and shapes on these maps are the point, and a pale ground leaves them the strongest marks. Positron names no building, and a curator who places a point asks which building it stands on, so on those two maps (the picker and the point dialog) we add the names from the same tiles.
3. **A deployment may name another**: `BASEMAP_STYLE_URL`, the address of a MapLibre style, and `BASEMAP_ATTRIBUTION`, its credit. They are read when the frontend is built. The privacy page adds the host of that address to the servers it names.
4. **A map never waits on that server to draw what is ours.** The style is fetched in one place (`frontend/src/utils/basemap.ts`). When it fails, or says nothing for five seconds, every map gets a plain ground, and its pins, shapes and labels are drawn on it. MapLibre alone would draw none of them, since without a style it has nowhere to put a layer. A style that answers while its tiles hang is not covered: a map that waits for its first full picture, as Discover does before it adds its pins, then waits for the tiles to fail.

The traveller's map keeps asking OpenFreeMap for its streets by itself (ADR-0315): its colours are ours, and another provider's style would bring its own.

## Alternatives Considered

Each provider's own page was read on 2026-12-28.

| Option | Why rejected |
|--------|-------------|
| Stay on OpenStreetMap's tiles | The policy above: every visitor to Discover adds load to a server meant for mappers, and it may stop answering us at any time |
| A key for CARTO | Free for up to 5 million tile requests a month without commercial use, but revocable at any time and for any reason, and each operator would need a key before a map draws |
| MapTiler | The free plan is for testing, personal or non-commercial use, with 5,000 sessions a month |
| Stadia Maps | The free plan does not allow commercial use and stops at 200,000 credits a month; paid plans start at $20 a month |
| Mapbox | Up to 50,000 map loads a month are free, then $5 for each thousand. They are counted by its own library, which is not the one we draw with |
| The planet as one file of ours (Protomaps) | No outside server would see a visitor. The file is about 120 GB, to be stored, served and renewed. That is the first host's answer (#2596), and the setting lets it be given without a change to the code. It is no default for somebody who starts the product on a laptop |
| The traveller's own relief and streets under these maps too | Its ground is drawn to be looked at, in brown and blue, and a curator's colours for two regions or a proposed point would compete with it |
| Give each map the style's address and handle the failure there | Twenty copies of one rule, and the next map would forget it |

## Consequences

**Positive:**
- No map depends on a server that may turn us away for our use of it, and none needs a key.
- Changing the provider is one setting. If OpenFreeMap closes, an operator is not left waiting for a release.
- One outside operator sees who opens a map, where there were three beside it: OpenStreetMap, CARTO and the server of the maps' letters.

**Negative / Trade-offs:**
- OpenFreeMap is run by one small company with no promise of uptime. When it is down, a curator places a point without streets, on coordinates and the satellite view.
- It sees the address of everybody who opens Discover, as OpenStreetMap's server did. Its policy keeps no address in the access log.
- The pale style draws fewer things than OpenStreetMap's own: no shop, café or church by name, save on the two maps of decision 2. A curator who needs them elsewhere follows the links to OpenStreetMap under the map.
- A style whose tiles or letters stand on further hosts makes the privacy page incomplete until the operator adds them.
- Vector tiles cost the browser more to draw than pictures did.

## References

- Related ADRs: ADR-0315 (its last sentence replaced here), ADR-0186 (the satellite view), ADR-0118 (the budgets leave out the basemap's host, now `openfreemap.org`)
- Related docs: `docs/tech/external-services.md`, `docs/tech/maplibre-patterns.md` § The basemap and our own layers over it
- Issues: #651, #2596, #1177
- Sources, read 2026-12-28: [OpenFreeMap](https://openfreemap.org/), its [terms](https://openfreemap.org/tos/) and [privacy policy](https://openfreemap.org/privacy/); [OSMF tile usage policy](https://operations.osmfoundation.org/policies/tiles/); [CARTO basemap terms](https://carto.com/legal/basemap-terms/); [MapTiler pricing](https://www.maptiler.com/cloud/pricing/); [Stadia Maps pricing](https://stadiamaps.com/pricing/); [Mapbox pricing](https://www.mapbox.com/pricing); [Protomaps basemap downloads](https://docs.protomaps.com/basemaps/downloads)
