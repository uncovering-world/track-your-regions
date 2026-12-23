# ADR-0302: A curator's correction of a dated fact goes by one path

**Date:** 2026-12-23
**Status:** Accepted
**Issue:** [#3353](https://github.com/uncovering-world/track-your-regions/issues/3353)
**Built on:** [ADR-0283](0283-the-target-models-ideas-are-taken-where-one-thing-has-several-writers-and-its-storage-is-not.md) decision 2.5

---

## Context

A curator corrects the dates of a place in the curate dialog's Dates section. Each fact got its endpoint, its body, its screen rows
and its form when it was added: the ruins (ADR-0267), the spans not in worship (ADR-0274), the uses, the founding, the start of a
kind (ADR-0273), the end of the place's standing. All of them do the same: check the caller, lock the place, read the list, compare
it with what the curator saw, write the list as the curator's, log the act.

The copies had drifted:

- **What the curator saw** was a row's id for a ruin, a key of the period for a use, the whole old value for a founding, and nothing
  for the World Heritage dates, where the last writer won in silence.
- **An end the curator left as it was** kept a source's "about 1700" by four functions of one meaning.
- **The words** of one refusal, one question and one button differed between forms on one screen.

A new dated fact cost a controller, a schema, two routes, an API module, rows, a form and their tests.

## Decision

1. **One endpoint and one form correct a dated fact of a place.** `GET` and `POST /api/experiences/:id/dated-facts`, one controller
   that holds the steps, `DatedFactRows` and `PeriodDialog`. An act is an add, a change or a removal of one period of one fact.
2. **A fact is a declaration, not a path.** What both sides know of it is its entry in `DATED_FACTS`, what the server does its entry
   in `DATED_FACT_RULES`, what the screen says its entry in `DATED_FACT_WORDS`. The first three are the ruins, the spans not in
   worship and the uses. A place's standing, its founding, the start of a kind and the stays on the List of World Heritage in
   Danger follow (#3353).
3. **An act names the period as the curator's form showed it.** `seen` is the period as the read gave it, and the one held is found
   by all it says: each day to its precision, circa and span with it, a day not known, whether it ended, and its name. Where none is
   found the act is refused (409), the form closes and the list is read again. The provenance of a day is not compared, since the
   same date from another statement is still the date the curator saw.
4. **An end the curator left as it was keeps its precision and its citation**, by one function for every fact.
5. **A change of nothing is refused on a curator's own list.** On a run's list it is taken: it makes the dates the curator's.
6. **A new route or form for one dated fact fails a test** unless it is named with a reason that cites an ADR or an issue
   (`routeBodies.test.ts`, `DayChoice.test.ts`).
7. **What is not a dated fact of this form keeps its own path**: an answer on a review card, a closure, which may end ahead and
   whose row a reader's notice holds, a season, which is months of every year, a past position, which is a point on the map, a
   life at a place, which is saved with its marker's list, and the day a part of a serial site joined the World Heritage List,
   which is a line between two places, asked, locked and logged on both.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| One controller behind the old routes | The bodies, the screens and the four ways to say what the curator saw would stay, and a new fact would still add a route |
| Name the period by its row id | The rows are replaced on every write, so another curator's change of a different period refused the act |
| Compare the whole list, not one period | The same refusal of a change that touches nothing the curator saw |
| A version number on the place | Any run or any other correction of the place would refuse the act, whatever it changed |
| A table of dated facts of every sort | The storage ADR-0283 decision 1 declined |

## Consequences

**Positive:**
- A new dated fact is three entries and one element on the screen, with the lock, the check, the log and the form already there.
- Two curators who change two different ruins of one place no longer stop each other.
- One set of words for the question, the refusal and the button.

**Negative / Trade-offs:**
- The body's schema holds what any fact may say. What a fact may not say is refused by a check beside it, not by the type.
- The old addresses are gone. A page left open over the change fails on its next save, and a reload mends it.
- The two tests see a body with a year or a month in it, and a component that draws `DayChoice`. A form with day fields of its own
  is not seen by the second.

## References

- Related ADRs: ADR-0217 (time as periods), ADR-0267, ADR-0273, ADR-0274 (the facts), ADR-0065 (a rule both sides apply), ADR-0071 (a route is a declaration)
- Related docs: `docs/tech/experiences.md` § A place's periods, `docs/tech/shared-frontend-patterns.md`, `docs/security/SECURITY.md`
- Issues: #3353, #3135, #3254, #3133
