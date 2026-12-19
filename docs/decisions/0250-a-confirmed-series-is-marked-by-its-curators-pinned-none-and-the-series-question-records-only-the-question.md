# ADR-0250: A confirmed series is marked by its curator's pinned none, and the series question records only the question

**Date:** 2026-12-09
**Status:** Accepted — decision 1 narrowed by [ADR-0260](0260-the-world-heritage-list-answers-a-series-question-whose-offered-places-are-its-components.md): a group the World Heritage list answered is a confirmed series by its answer, with no pin
**Built by:** #2126, #3157, #3165
**Narrows:** [ADR-0225](0225-the-catalogue-has-one-model-of-records-sources-time-relations-works-regions-and-visits.md)
decision 25 (what marks a confirmed series)

---

## Context

ADR-0225 decision 25 says: "A class object is told from a confirmed series by its own mark: a
confirmed series has an answered series proposal, and a class object has none. Its class item
makes its shape `none`, so it holds no pin: the khachkar." The model's table list adds that
`experience_series_proposals` holds "a series proposed as a whole, and the mark of a confirmed
one", and the model's schema gave the table a `found_by = 'curator'` for a series a curator makes
from a place's card, with a check that such a row is always answered `series`.

Building the series check (#2126) shows two writers of the same fact. A curator makes a place a
group of places from the series card, and also from the place's own card, where the shape menu
pins `none` (ADR-0218 decision 3, `PlaceShapeField.tsx`). The pin is already what every reader
reads: a place with a pinned `none` gives its pin up, stays in its kinds' lists and is drawn by
its parts once any is shown (`default_shape()`, `db/init/08-ground.sql`). An answered proposal
would be a second mark of the same thing, which the shape menu would have to keep in step, and
which a curator's later pin of another shape would contradict. No reader asks for the proposal:
the series check is the only reader of the table, and it reads the curator's pin to leave a
place alone.

A class object is told apart without the proposal: it holds a class item (`class_item`), and its
`none` is derived from that item, never pinned (ADR-0218 decision 12).

The Catacombs of Rome, answered *a group of places* on its card, and the Airlift Memorial, given
the shape *Shown by its parts* from its own card, are the same kind of record afterwards: a
place with its pin given up by a curator. Under decision 25 as written, the first would carry a
mark and the second none.

## Decision

1. **A confirmed series is a place whose shape a curator pinned `none` and which holds no class
   item**, whichever screen pinned it: the series card's *a group of places* or the shape menu on
   the place's own card. A class object holds its class item and no pin, as decision 25 says.
2. **The series question records the check's question and the curator's answer, and is no
   mark.** `experience_series_proposals` has no `found_by = 'curator'`: a curator who makes a place
   a group from its card writes the pin alone. The check asks no place a curator pinned the shape
   of, so a curator's pin is its own answer, and an answered question is never asked again.
3. **Taking an answer back undoes what the answer wrote and asks again.** *A group of places*
   pinned the shape and wrote a curator's part record for each place ticked; its take-back
   withdraws those records that still stand and the pin where it is still the answer's, so a pin a
   curator gave since stays. *One place* wrote the answer alone.
4. **The rest of decision 25 stands**: the khachkar is a class object, its class item makes its
   shape `none`, and it holds no pin.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep decision 25: the answered proposal marks a confirmed series | Two facts for one thing, written by two screens. The shape menu would write a `curator` proposal beside its pin and remove it on a later pin, and a reader that trusted one would miss the other. |
| Mark a series by a column of its own on the place | A third fact beside the pin and the parts, with no reader that the pin does not already serve. |
| Let the shape menu answer the open question | The pin already ends the question: the check reads it and asks no more. Writing an answer from the shape menu would add the writer this decision removes. |

## Consequences

**Positive:**
- One mark, one writer per screen, and every reader already reads it.
- A take-back is the inverse of the answer: the pin and the records it wrote, nothing else.

**Negative / Trade-offs:**
- The question row no longer tells a curator's series made from the card from one the check never
  saw. The place's history does: the shape pin and the parts added are each an act in it.
- A place unpinned later (the shape left to its sources) may be asked again by the check, which
  is what a curator who took the pin away asked for.

## References

- Related ADRs: ADR-0218 decisions 3, 9 and 12; ADR-0225 decision 25; ADR-0124 (the question row
  keeps what the check read, since a curator's route reads no workbench table)
- Related docs: `docs/tech/experiences.md` § Is it one place or a group?
- PR / issue: #2126
