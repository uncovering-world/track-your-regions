# ADR-0254: A place near a border is asked which side it is on, and its answer corrects ground, never stores a region

**Date:** 2026-12-13
**Status:** Accepted — by the maintainer's decision of 2026-12-13, recorded in queue #2458's journal
(the `add` entry of that day) and on [#2999](https://github.com/uncovering-world/track-your-regions/issues/2999)
**Issue:** [#2999](https://github.com/uncovering-world/track-your-regions/issues/2999), queue #2458
**Built by:** #2999
**Relates to:** [ADR-0252](0252-a-record-with-ground-is-placed-by-its-ground-alone.md) decisions 2
and 6, which removed the country questions and the model's `border` ask because they read a source's
country; and the reference model's `border` ask
(`docs/research/2026-11-28-catalogue-target-model/concepts.md`, `near_border_m()`)

---

## Context

ADR-0252 places a record with ground by its ground alone. A point within a few hundred metres of a
leaf's border can therefore land in the wrong leaf and say nothing, whether the point or the
provider's line is off. #2973 removed `placement_asks` with the country questions, so nothing asked
about these places any more.

Measured read-only on the development catalogue on 2026-12-13, over the 19,702 point places that
lie in one leaf of the counted world view: 189 lie within 400 m of a leaf of another country under
GADM's point of view, and 249 within 400 m of a leaf of the same country only. About 17 of the 189
are filed in the wrong country on the ground, in two groups:

- **The provider's line is off and the point is right.** The Darresham chapel stands on the Iranian
  bank of the Aras, and GADM files it 262 m inside Nakhchivan. The Cyprus Museum in Nicosia is filed
  in Northern Cyprus, 245 m off. Tel Dan is filed in Lebanon, 84 m off.
- **The point is approximate.** Drobeta's castrum is given the list's whole minute, shared with
  Trajan's Bridge, and lies 258 m inside Serbia.

The reference model asks these places with its `border` ask, within `near_border_m()`: 400 m for
the line's doubt, plus 1,000 m where the point is approximate. Its curator answer is a country
stored on the place. Since ADR-0252, a place stores no country and no region, so that answer cannot
be built.

## Decision

1. **A point place near another leaf is asked which side it is on.** The leaf may belong to
   another country or to the same one: the ask covers a border between any two leaves of the counted
   map, since the leaf is the region readers find the place in. The Marmore falls, between Terni
   and Rieti, are asked as the Darresham chapel is. The reach is the model's `near_border_m()`:
   400 m, and 1,400 m where the point is approximate (`pinRoughSql`). Castel Sant'Angelo, 657 m from
   the Vatican's wall, is not asked. On the development catalogue the rule asks 492 places, 445 of
   them within 400 m.
2. **The answers correct ground. They never store a region or a country.**
   - **"Where its point is"** (`stands`) closes the ask. It is asked again only when the point
     moves or a line near it is redrawn.
   - **"The point is off"** (`moved`) is the coordinate correction. The place is placed again by the
     new point.
   - **"The border is drawn off here"** (`line`) is a line report: the place, the leaf it is in on
     the ground, and the leaf whose line is off. The place stays where its point lies until a
     release redraws the line.
3. **This departs from the model's `border` ask.** The model closes the ask with a curator's
   country stored on the place. Here the answers are stands, moved and line, so a place keeps
   ADR-0252's rule of placement by ground alone. No step of the ask reads a source's country, the
   reason ADR-0252 decision 6 gave for dropping the model's ask.
4. **Two tables hold the ask, each for a reason of its own.**
   - **`experience_border_leaves`** is derived by placement (`refresh_place_border_leaves()`,
     `db/init/09-placement.sql`). It holds the leaf holding each point and every other leaf within
     1,400 m, with the distance. No reader takes a region from it. Reading the same distances live
     over the catalogue costs 590 ms, too slow for every read of the review queue, so placement
     writes them, changing only the rows that differ.
   - **`experience_border_answers`** holds a curator's answer, one row per place. It keeps the point
     the answer was given on and the nearby leaves as they were then, so that a moved point or a
     redrawn line opens the ask again. A `line` row is the line report. Its one writer is
     `db/borderAnswerWriter.ts`.
5. **The ask reads one view: the oldest base-layer view** (`border_ask_world_view()`). An admin may
   import the base layer again beside it, at another depth. Two views' leaves near one point would
   then make two answers to one question ("in Nakhchivan, or in Nakhchivan?"). The oldest stays the
   view asked until it is deleted.
6. **A line report is for the canon** (Epic #587). The canon's queue reads the `line` rows as
   reports of a provider's line drawn off, beside line reports from any other source. Line errors
   deeper than the reach (Tornio Church, 559 m; the Kostanjevica Monastery, 631 m) are not asked.
   They are the release's to fix.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| The model's `border` ask, closed by a curator's country stored on the place | A place stores no country and no region (ADR-0252). A stored assignment would be a second truth beside the ground, and it would hide a wrong point or a wrong line instead of fixing it. |
| Ask only near a border between two countries | The maintainer set the ask to cover any two leaves: a leaf of the same country is still the region readers find the place in, and 249 places lie near one. |
| Read the distances live in the review queue | 590 ms over the catalogue, on every read of the queue. Placement already reads the geometry, and it writes the leaves near a point once per placement. |
| Ask in every base-layer view | Two views' leaves near one point make one place two questions, and the reads that take one row per place fail. |
| No ask: leave border cases to the release | About 17 places stand in the wrong country on the ground today, and only a curator who looks at the point can tell a wrong point from a wrong line. |

## Consequences

**Positive:**
- A place filed on the wrong side of a line gets a fix that holds for every reader: a moved point
  places it again, and a line report reaches the canon.
- Placement stays by ground alone. No answer adds a region beside the one the ground gives.

**Negative / Trade-offs:**
- Until a release redraws a line, a place reported as `line` stays in the leaf its point lies in.
  The Darresham chapel reads Nakhchivan until then.
- Placement does more work: it measures the leaves within 1,400 m of every point place in the view
  asked. Placement runs are rare (monthly at most), and the queue's reads are not.
- `experience_border_leaves` is empty until placement runs in the view asked after the schema
  lands, so nothing is asked until then.

## References

- Related ADRs: ADR-0252 (a record with ground is placed by its ground alone), ADR-0207 (a place's
  regions come from its own geometry)
- Related docs: `docs/tech/experiences.md` § Review Queue, **Which side of a border?**
- PR / issue: #2999, queue #2458, Epic #587
