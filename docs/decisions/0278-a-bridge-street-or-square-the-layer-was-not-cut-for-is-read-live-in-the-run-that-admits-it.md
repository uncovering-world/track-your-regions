# ADR-0278: A bridge, street or square the layer was not cut for is read live in the run that admits it

**Date:** 2026-12-22
**Status:** Accepted
**Issue:** [#3293](https://github.com/uncovering-world/track-your-regions/issues/3293)
**Narrows:** [ADR-0212](0212-the-openstreetmap-layer-keeps-whole-the-objects-of-a-bridges-item-and-its-line-places-it.md)
decision 1 and [ADR-0194](0194-the-openstreetmap-layer-keeps-whole-the-lines-of-the-streets-squares-and-streets-reads.md)
(an arrival's line comes with the next build)

---

## Context

The OpenStreetMap layer keeps every object that carries a Wikidata item, with all its tags. It keeps
an object's shape only where a kind draws it or the layer was cut for its item (`drawnItems`). A
bridge, a street or a square that a run admits after the cut stands in the layer as a point, so its
line or outline waits for the next build, up to a week, and longer when a build fails.

On the development catalogue on 2026-12-21, six days after the cut, three bridges and streets had
been admitted since. All three had an object held as a point:

| Place | What the layer holds |
|---|---|
| Million Dollar Bridge, Alaska (Q4348958) | its road as a point, its deck's area whole |
| Benjamin Sheares Bridge, Singapore (Q817687) | its relation 15699602 as a point |
| South East Busway, Brisbane (Q93786) | its route relation 17998130 as a point |

ADR-0212 rejected a live read per bridge: the layer held every object already, and Overpass was at
capacity that day. The maintainer decided on 2026-12-21 that a new bridge or street gets its line at
once, in the run that admits it, and that the build and the admin's *Read the outlines again* are the
fallback. A square's outline waits for the same reason and is read the same way.

## Decision

1. **The layer says what it lacks.** A way or a relation that carries the item of an admitted bridge,
   street or square, that the reader's own rule would draw, and that the layer holds as a point, is
   an object the layer was not cut for. Nothing else is asked live.
2. **Only the shape is asked, by the object's own address.** The run asks the QLever mirror for the
   shapes of those objects, up to a hundred at a time with a second between batches, at the step that
   reads the layer after a run, and after a curator moves a point. The tags stay the layer's. Asking
   by object rather than by item keeps every other object that names the item, a river or a city,
   from crossing the wire.
3. **The rules stay one.** The shape read live stands in for the layer's point, and the statement
   that reads the layer draws the line or the outline: what counts as a bridge, a street or a
   square's ground, and how far from the place, is decided once.
4. **A place is written whole or not at all.** Where one of its objects was not answered, the place
   waits for the next build. So do the places left when the mirror stops answering: it is not asked
   again in that read, no run fails for it, and the closing line says how many wait.
5. **A view read live names its door** (`qlever`) and the time it was read. A read of the layer leaves
   it as it stands while the layer still holds one of its objects as a point and the kind still
   admits the place. The first build that cuts the item takes it over.

A part of a serial World Heritage site is not read live: its outline turns on its siblings' and on
five tiers of tags (ADR-0242), and it waits for the next build.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Wait for the weekly build, as before | The maintainer's decision. A failed build makes it two weeks, as on 2026-12-21 (#3285). |
| Queue a layer build when a run admits such a place | A build takes the worker over an hour, for three places in six days. |
| Ask Overpass | `docs/sources/site-access.md` refuses `overpass-api.de`, whose `robots.txt` closes `/api/`. QLever allows small batches. |
| Ask by the item, as the per-item read does | The answer holds every object naming the item. Its shapes would have to be fetched to be thrown away, or its tags judged by a second copy of the rules in SPARQL. |
| Keep the shapes in the day's cache | A shape becomes the record's view at once, and the next read of the place finds it there. |

## Consequences

- On the development catalogue the three places take their lines from three shapes, answered in
  0.3 s: 1.5 km of the Million Dollar Bridge's road and deck, 6.4 km around the Benjamin Sheares
  Bridge's deck, and the busway's two directions, 26 km. No square was held as a point that day.
- A run that admits no bridge, street or square asks the mirror nothing.
- A line's tags may be up to a week older than its shape. The next build reads both together.
- A street whose ways only its name reaches, with no item on them, is still found by the build alone
  (ADR-0194).
- The mirror gains one small use, recorded in `docs/tech/external-services.md` and in its source
  record.

## References

- [ADR-0134](0134-openstreetmap-is-read-from-a-layer-cut-from-the-planet-and-a-miss-the-layer-cannot-vouch-for-is-asked-live.md):
  what the layer cannot vouch for is asked live, and every fact names its door
- [ADR-0235](0235-a-place-waiting-for-a-curator-takes-its-outline-and-line-from-the-layer.md): a place
  waiting for a curator takes its line too
- `docs/tech/dumps.md` § The OpenStreetMap layer, step 9
