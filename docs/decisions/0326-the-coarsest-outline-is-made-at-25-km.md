# ADR-0326: The coarsest outline is made at 25 km

**Date:** 2026-12-25
**Status:** Accepted

---

## Context

ADR-0325 draws a region from an outline whose tolerance is within 2.05 pixels just before the map moves to the
next one. The 50 km outline is 2.6 pixels off just before zoom 2, so tile zoom 1 went to the next finer one,
10 km, which is 0.5 pixels off: four times finer than the screen can show.

Zoom 1 is where a world view opens, and its tiles are the heaviest part of that page. With the 10 km outline the
page downloads 1,094,701 bytes, over its budget of 1,015,000 (`frontend/perf/lighthouse-budgets.local.json`);
with the 50 km one it was 913,733.

## Decision

**The coarsest outline is made at 25 km in place of 50, and serves tile zoom 0 and 1.** It is 0.6 pixels off
just before zoom 1 and 1.3 just before zoom 2. A region's parts under 625 km² are left out of it, other than its
largest one (ADR-0031, decision 1). The columns stay `geom_overview` and `geom_overview_3857`.

This narrows ADR-0325 decision 2: the rule stands, and this outline's tolerance changes which one it picks for
zoom 1. It replaces the 50 km of ADR-0031 decision 2.

The weights that chose it, both layers of the page over the whole world on 2026-12-25, gzipped:

| Coarsest outline | Zoom 0 | Zoom 1 | Just before zoom 2 |
|---|---|---|---|
| 50 km | 140 kB | 158 kB | 2.6 px |
| 40 km | 143 kB | 168 kB | 2.0 px |
| 30 km | 161 kB | 187 kB | 1.5 px |
| **25 km** | 175 kB | **203 kB** | 1.3 px |
| 20 km | 194 kB | 224 kB | 1.0 px |
| 10 km, as zoom 1 had it | | 331 kB | 0.5 px |

## Consequences

- **The opening page is within its budget again**, with zoom 1 at 203 kB in place of 331.
- **Europe seen whole keeps its shape and its larger islands**, São Miguel in the Azores among them, which the
  50 km outline drops for being under 2,500 km².
- **Every row's coarsest outline is made again** by migration 367, which rewrites the same rows for the 250 m
  outline.
- **The world on one tile weighs 35 kB more.**

## Alternatives Considered

- **Zoom 1 back on the 50 km outline**, with the limit raised to 2.6 pixels there. Just before zoom 2 Spain is a
  box, Sardinia a blade, and the Azores are gone: the picture #3630 was filed for.
- **40 km, which the limit just allows.** It saves 35 kB more, and floors a region's parts at 1,600 km², so the
  Azores go.
- **One more stored outline between 50 and 10 km.** Zoom 0 would be its only reason to keep the 50 km one, for
  35 kB.
- **A higher budget.** The extra weight draws nothing a reader can see.

## References

- #3630; ADR-0031, ADR-0325
- `docs/tech/geometry-columns.md` § Which outline a zoom is drawn from
