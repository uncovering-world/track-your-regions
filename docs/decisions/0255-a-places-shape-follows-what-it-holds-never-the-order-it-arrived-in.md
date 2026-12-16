# ADR-0255: A place's shape follows what it holds, never the order it arrived in

**Date:** 2026-12-13
**Status:** Accepted — decision 4 narrowed by [ADR-0260](0260-the-world-heritage-list-answers-a-series-question-whose-offered-places-are-its-components.md): the statements' parts of a group the World Heritage list answers make it a whole shown by its parts
**Built by:** #2458, #3034
**Narrows:** [ADR-0218](0218-a-record-states-its-shape-and-its-pin-is-derived-from-what-it-holds.md)
decision 3 (a place that gains parts); [ADR-0246](0246-a-no-to-lying-within-is-a-pair-answer-and-a-claimed-part-is-counted-by-no-list.md)
decision 3 (a whole already an area or none keeps that shape)

---

## Context

ADR-0218 decision 3 says: "A `point` that gains parts becomes `none` when they lie more than 1 km
apart and an `area` otherwise [...]. An `area` or a `line` that gains parts from any other source
keeps its shape." ADR-0246 decision 3 says the same of a part a Wikidata statement or a curator
claims: "a whole already an `area` or `none` keeps that shape". `default_shape()`
(`db/init/08-ground.sql`) built it as one arm, `WHEN made.of_parts AND stated IN ('area', 'none')
THEN stated`, read before the outline: a place with parts kept the shape it held.

That makes the shape a function of the order the place's data arrived in, and the spec of the
queue's *Done when* 7 (#2458), which stores a whole with an outline and no point and the Canal du
Midi as a line with its sections, shows it on two real places:

| Place | What it holds | Outline or line first | Parts first |
|-------|---------------|-----------------------|-------------|
| Museum Island, Berlin, read with no point of its own | its own outline, five museums | `area` | `none`, the shape a place with no point held when its museums came, kept after the outline came |
| Canal du Midi | its own line of 240 km, its sections | a `point` with its line as a drawing, a `line` only by a curator's pin | `area` or `none` by where its sections lie, kept after the line came |

A whole of points shows it too: one that took a part 44 km off was `none`, and stayed `none` once
the part went, so `settle_place_shapes()` took a second argument, the wholes a listed component
had just left, to ask their `none` again as a point (ADR-0246 decision 3, #2847). A memorial complex
whose far part a curator took away stayed `none` beside the one part left 40 m off.

The maintainer ruled on 2026-12-13 that if something depends on the order things arrive in, it is
plainly wrong.

## Decision

**1. A place's shape is a function of what it holds as it stands, and of nothing it held before.**
`default_shape()` reads, in this order: a World Heritage site with listed components is `none`; a
work cast more than once is `none`; a curator's pinned shape; what the kinds say of the type (a
street a `line`, a long bridge a `line`, a square an `area`); a place with parts and a line of its
own that reaches its point (within 5 km, or held where it has no point) is a `line`; a place with
an outline of its own of 1 ha or more is an `area`; a place with parts is `none` where they lie
more than 1 km apart and an `area` otherwise; every other place is a `point`. The shape it holds
is read only where a curator pinned it. Museum Island is an `area` and the Canal du Midi a `line`
in either order, with no pin; a whole of points that gains a part 44 km off is `none`, and an
`area` again once that part goes.

**2. The rule names what decided it** (`shape_rule()`, whose `default_shape()` is the shape): the
place's card reads it as `shape_by`, which gains `line`, "since it holds a line of its own beside
its parts", rather than comparing what the rule would answer for three stated shapes.

**3. The guards the stated shape needed go with it:**

- `settle_place_shapes()` takes the places alone. Its second argument, the wholes a listed
  component left, asked their `none` again as a point; every whole is now asked that way.
- The catalogue check `whole-shape-drift` loses its *spread* arm, which listed an area whose parts
  had spread past 1 km since the rule kept it an area. Such a place is `none` by the rule now, and
  the check compares the shape held with the rule's answer, as for every other place.
- The comment that an outlier part 44 km off does not take a valley's coordinate away
  (`default_shape()`) goes: it does, while the part is held, and gives it back when the part goes.

**4. A Wikidata statement's part never makes a whole shown by its parts on its own.** The sticky
rule kept a whole of a kind an area as statements added parts, so the near-places drain could not
turn a place a kind finds by its item into a serial object, nor one another place is merged into
(ADR-0203). The drain now asks after the write, as a curator's *Add a part* does
(`serialRefusal`): a statement's part that makes a whole standing in a kind, or one another place
is merged into, shown by its parts is rolled back to a savepoint taken before it, so the whole
keeps its shape, its point and its pairing mark, and the pair waits on the review queue for a
curator (`writeStatementPartRecords`). The drain asks the same before it answers a pair *part of*
(`partsMakingWholes`), so it never answers one it would refuse. Which of two parts 50 km apart the drain writes
depends on the order of the batch; the whole's shape does not.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep the stated shape, and settle it again when an outline or a line arrives after the parts | Removes the two cases of the table and keeps the third: a whole of points that gained a far part and lost it stays `none`, so the shape still depends on what the place held. |
| Keep the stated shape and pin the canal and Museum Island by hand | A curator's pin for every whole whose outline came late; nothing tells the curator which they are, and the next whole is wrong until one is found. |
| Let the drain write a statement's part whatever shape it gives | A place a kind finds by its item would become a serial object, which no item finds, without a curator's word, and a merge onto it would stand on a serial object (ADR-0203). |

## Consequences

**Positive:**

- The same data gives the same shape on a refill as on the catalogue it was read into, whatever
  order the runs, the drain and the curators wrote it in.
- A line or an outline of the place's own decides over where its parts lie: the Canal du Midi is
  drawn along its 240 km with its locks as parts, Museum Island as its island.

**Negative / Trade-offs:**

- A whole whose parts lie more than 1 km apart and that holds no outline or line of its own loses
  its pin, as ADR-0218 decision 3 said of a point, where it used to keep the area it held. On the
  development catalogue on 2026-12-13 no such place was offered: of 528 unpinned wholes, the rule
  changes one, the Old town of Regensburg with Stadtamhof, from `none` to an `area`, its parts now
  within a walk.
- A statement's part the drain takes back waits for a curator, where it used to stand.
- A series answer pins the group before it writes its parts (`makeGroup`): parts more than 1 km
  apart would make the place `none` before the pin and give up a point no record reports, which
  the pin keeps as the curator's for the take-back.
- A World Heritage site of listed components that comes to hold a line of its own stays `none`:
  the list's rule ranks above the line's. Hadrian's Wall, in the Frontiers of the Roman Empire, is
  shown by its forts whatever line it gains, as ADR-0218 decision 3 says.
- A historic line that is not a World Heritage site and holds a line of its own, such as the Via
  Salaria, is drawn as that line. #1723 decided that such a collection has no pin of its own, and a
  drawn line is not a pin. A visit to it still counts by its parts.

## References

- Related ADRs: ADR-0203, ADR-0210, ADR-0218, ADR-0232, ADR-0239, ADR-0246
- Related docs: `docs/tech/geometry-columns.md`, `docs/tech/experiences.md`, `docs/tech/data-assertions.md`
- Spec: `backend/src/db/modelHoldsBeyondAPoint.db.test.ts`
- Issue: #2458 (*Done when* 7)
