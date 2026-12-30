# ADR-0241: The map reads a region's outlines and lines for its view, from the API

**Date:** 2026-12-03
**Status:** Accepted — decisions 2, 3 and 4 narrowed by [ADR-0330](0330-a-place-turns-into-its-outline-when-its-shape-is-as-long-as-its-dot.md): the map asks for the outlines one to two zooms past its view, and each is cut for the zoom asked
**Issue:** [#2786](https://github.com/uncovering-world/track-your-regions/issues/2786), queue #2458
**Narrows:** [ADR-0239](0239-a-place-holding-an-outline-of-a-hectare-or-more-is-an-area.md)
decision 4 (the ground a region's batch sends, and the cut it is sent at)

---

## Context

Since ADR-0239 about 1,135 more places are drawn as their outline above a zoom that depends on
their size, and the region's points read (`GET /api/experiences/by-region/:id/locations`) carried
every one of them: each place's ground, its outline or line included, whatever zoom the map was
at. Europe's read (region 6737) went from 348 kB to 576 kB on the wire, and its p50 from 249 ms to
438 ms on the dev stack's latency probe. The card page `/wv/5/r/6737/e/6185` then failed its
total-size budget by 8.7 % (1,831,741 B against 1,685,000). At Europe's frame most of the 407
grounds in that read are pins, and on the Museo del Prado's card, at zoom 8 over Madrid, none of
them is drawn. The street lines of #2778 will add to the sum.

The outline or line has to leave the points read and reach the map for what is in view, from the
zoom each is drawn at. Two transports were weighed: a Martin tile function, and a read of the API
by box and zoom.

ADR-0061 took the same choice for the catalogue's places on the world map, and it was not taken on
paper. A Martin source (`tile_experience_points`, PR #916) was built and measured first, and it was
rejected for two reasons:

- Martin keeps an in-process tile cache keyed on the URL and sends no cache headers. A place a
  curator marked lost was measured still served from the old tile for as long as Martin ran, and
  nothing in the product can invalidate that cache.
- The reader's guards had to be written again in PL/pgSQL, a second runtime for rules that live in
  `readerPredicates.ts` and `membership.ts`.

Both reasons hold for the grounds, and a third one is added: a tile is cached under its URL, so it
would have to carry the kind filter's and the folded groups' state, or every kind's grounds.

Measured on the dev catalogue on 2026-12-03, read-only, with the statements the code sends
(function-level, warm, nine runs, body as JSON; the HTTP probe adds its own overhead on top):

| Read | Before | After |
|---|---:|---:|
| Europe's points read, p50 | 345 ms | 140 ms |
| Europe's points read, gzip | 573 kB | 312 kB |
| Its grounds, raw JSON | 968 kB | 58 kB (407 grounds, no outline) |
| Grounds in view, Europe framed at zoom 3 | — | 3 outlines, 10 kB gzip, 56 ms |
| Grounds in view, Madrid at zoom 8 | — | none, 36 ms |
| Grounds in view, Potsdam at zoom 12 | — | 1 outline (the Palaces and Parks), 3.6 kB gzip, 18 ms |

## Decision

**1. A region's points read sends where each ground stands, not the ground itself.** Each place
drawn as its outline or line keeps its shape, its pin, its `extent` and its `shape_min_zoom` in the
points read (`groundsOf`). Framing, the selection's ring, the hover and the fly-to read those, and
nothing else of the ground. One place's own read (`GET /api/experiences/:id/locations`) still
carries its ground with the outline or line (`drawnGroundsOf`), cut for zoom 18 as before: it is
what brings the ground of a crowded-out place that the region's batch leaves out.

**2. The outlines and lines are read from the API for the view:
`GET /api/experiences/by-region/:regionId/grounds?bbox=w,s,e,n&zoom=z&includeChildren=`.** It is a
route declared like every other (`defineRoute`, ADR-0071) with a Zod schema that refuses a missing
or malformed box or zoom, so the read can never widen to the region's every ground. It has a rate
limit of its own (`groundsInViewLimiter`), as the hover picture has (#927): it is the one read in a
region view driven by moving the map, and a reader zooming and panning must not spend the reads
the region's list and cards share. It answers the
outline or line of each place that meets three conditions, keyed by the place's id
(`groundShapesInView`):

- the region's points read answers for the place: one `region_places` CTE and one point predicate,
  `regionPlaces.ts`, composed by both reads, so admission, the curation gate, rejection, a crowded
  city's tail and ADR-0235's waiting outlines hold exactly as they hold for the pins, and none of
  them is spelled again;
- the place is drawn at the zoom asked (`shape_min_zoom <= z`);
- its ground meets the box. The box test is `bboxIntersectsSql`, so a box across the antimeridian
  is two envelopes, as on the world map.

**3. A ground is cut by half a pixel at the next whole zoom as well.** The cut of ADR-0239 decision 4
(half a pixel at zoom 18 or of a 1,024-pixel frame, whichever is coarser, and 800 vertices at most)
gains a third term: half a pixel at `z + 1`, the finest zoom the map draws before it asks again.
From zoom 17 on, the read is cut as a card's is. A park seen whole from zoom 9 is not sent with the
vertices of its fence.

**4. The map asks as it comes to rest, and keeps what it holds while it asks.** Both experience maps
read through one hook (`useGroundsInView`): Map mode for the region alone, and Discover with its
descendants, each with the `includeChildren` of the points read it draws pins from. The question is
the whole zoom and the viewport snapped outward by a quarter of its span (`groundsView.ts`, the
world layer's `boxForViewport`). It is asked on `moveend` after 150 ms, and only when the question
held no longer covers the view: another whole zoom, or a viewport reaching past the box held
(`heldQuestionCovers`). The snap step follows the viewport's span, so a zoom-in from 11.2 to 11.7
snaps to another box for the same zoom-11 grounds, and asks nothing. The snapped question is the
React Query key. The key sits under the region's points read's key, so every write that
refetches the points refetches the grounds. The previous answer stays drawn while the next one is
in flight.

**5. A place is drawn as its ground only once its outline or line is in hand.** Until then it is its
pin at every zoom: its pin carries no `untilZoom` and its selection's dot stays. The hand-off between
pin and ground is never "neither", and the OpenStreetMap credit, which asks the map what it draws
(`GroundCredit`), shows only while an outline or a line is drawn. The kind filter, the folded groups
and the selection apply on the client, as they did, over the grounds the view holds
(`buildGroundedPlaces`).

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| **A Martin tile function** (`ST_AsMVT`, clipped and simplified per tile, filtered by `shape_min_zoom <= z`) | ADR-0061 measured it on the world map: Martin's in-process cache, keyed on the URL, served a lost place's tile until a restart, and nothing in the product can invalidate it. A curator's verdict would stay off the map for the cache's life. The reader's guards would be spelled again in SQL, and a tile carries both states of every client-side filter (kind, folded groups) or one tile set per state. Tiles would be smaller per request at low zoom, but at Europe's frame the read sends three outlines and 10 kB. |
| **Keep the outlines in the points read, cut harder** | It bounds the error, not the sum: the sum grows with the number of grounds, and the street lines of #2778 add to it. The page still loads outlines it does not draw. |
| **One read per tile of the viewport** | Up to nine requests per view, and a ground crossing a tile edge is sent once per tile. The snapped box is one request, and it is one cache entry for every pan inside it. |
| **Send ids of the grounds already held, so the server leaves them out** | The geometry is cut per zoom, so the answer is not the same across zooms, and a long id list in the query string costs what it saves. |
| **The kind filter and the folded groups as query parameters** | Every change of a filter becomes a new request for geometry already held, and the in-view list (#2782) wants the same grounds whatever groups are open. The filters are cheap on the client. |

## Consequences

**Positive:**

- Europe's points read is back under its size before ADR-0239: 312 kB gzip rather than 573 kB,
  140 ms rather than 345 ms at p50 on the same box.
- What a reader loads for grounds follows the screen: three outlines over Europe, none over Madrid,
  one over Potsdam at zoom 12, each in tens of milliseconds.
- A curator's verdict reaches the grounds on the next request, as it reaches the pins
  (`invalidateExperiences` refetches the region's points read, and the grounds sit under its key).
- The street lines of #2778 ride this read with nothing further to do: a line a place is drawn as
  (`ground_drawn()`), with its `shape_min_zoom`, is answered here.

**Negative / Trade-offs:**

- A second request per view, and one more per change of whole zoom: the cut follows the zoom, so an
  answer is not reused across zooms. A pan or a zoom inside the box held and its whole zoom asks
  nothing.
- An area is its pin for the length of a request after a zoom-in crosses its `shape_min_zoom`. It
  never shows as neither.
- No CDN story, as ADR-0061 says of the world map: the read answers from the database on every cold
  request. That is the price of freshness.

**Amended in its accepting pull request (#2788):** decision 2 gains the read's own rate limit and
decision 4 the rule that a view the held question covers asks nothing. The review found that a
zoom within a whole zoom snapped to a new box and asked again, each time from the 60-a-minute
public read budget the region's cards share.

## References

- Related ADRs: ADR-0061 (the world map is a read of the API, not a tile source), ADR-0239 decision 4
  (the cut), ADR-0235 (waiting outlines), ADR-0218 decision 5 (a ground and its pin), ADR-0071,
  ADR-0073, ADR-0064
- Related docs: `docs/tech/experience-map-ui.md` § An area or a line drawn as itself,
  `docs/tech/experiences.md`, `docs/tech/performance.md`
- Issue: #2786
