# ADR-0321: A closure or a season may be of a named part of a place

**Date:** 2026-12-24
**Status:** Accepted
**Issue:** [#3378](https://github.com/uncovering-world/track-your-regions/issues/3378)
**Narrows:** [ADR-0217](0217-time-in-the-catalogue-is-held-as-periods-and-the-catalogue-is-read-as-of-a-date.md)
decision 2 (a `closed` period closes the place), decision 9 (a season is of the place) and decision 13
(what is built for a curator to enter)

---

## Context

The Pyramid of Menkaure can be visited, and its inside is shut. Peacock Island in Berlin is open all year, and
its palace from April to October. The model held a closure and a season for the whole place only, so the card
could say that the pyramid is open, which sends a traveller to a shut door, or that it is closed, which is false.

The reference descriptions of eight cities (#3373) met 71 such facts in seven of them. 44 are a part shut now, 9
a part open in some months or on some days, 12 a part never shown, and 6 a part for worshippers or priests only.

A closure of the place has consequences that a closure of a part must not have. The place is greyed in every
list, and a dated trip that lies wholly inside the closure is refused (ADR-0225 decision 43).

OpenStreetMap's `opening_hours`, the one source that proposes closures and seasons, is of the object that is the
place. None of the three shapes read from it names a part. The facts above stand on the places' own websites.

## Decision

1. **A closure and a season may name the part of the place they hold for**, in words of at most 100 characters:
   "the inside of the pyramid". The part is a field of its own (`place_periods.part`, `place_seasons.part`),
   empty for the whole place, and no text in the reason. Only a closure of the place takes one, never a
   closure of one kind's membership, a standing, a use or a condition.
2. **One of a part never speaks of the place.** The place's marks on a list and on its card, today and as of a
   past date, a dated trip, what replaces the place's season and the comparison with the reference cities all
   read the whole place's rows alone. The rule is one function, `of_the_whole_place()`, which the schema's own
   functions and the backend's statements (`wholePlaceSql()`) both ask.
3. **The place's card says it in a plain line of its own**: "Closed: the inside of the pyramid", "Closed until
   March 2027: the south wing", "Open from April to October: the palace". It is no mark and takes no warning
   colour, since the place is open. No list says it. A closure of a part is read on today alone, so a card read
   as of a past year says none.
4. **A curator enters a closure or a season by hand**, of the whole place or of a part, in the curate dialog's
   *Closures and seasons*, and corrects or ends it there as one confirmed from a proposal. The entry says how
   the curator knows. A place holds one season as a whole and one for each part it names.
5. **What `opening_hours` proposes is of the whole place.** A proposal names no part, an entry of a part neither
   answers nor hides one, and no run writes, changes or takes off a closure or a season of a part.

**Why entry by hand is built.** ADR-0217 decision 13 has the model hold no kind of fact that no source can
propose, and read that as building no form for a fact entered from nothing. The first half stands: a closure and
a season are kinds of fact OpenStreetMap proposes. The second is narrowed by the maintainer's ruling of
2026-11-19: a curator knows the region and may set any value by hand, whether or not a source has proposed it
for this place. A closure of a part is such a value.

## Alternatives Considered

| Alternative | Why not |
|---|---|
| Make the part a place of its own | Right only where it has a door and a ticket of its own, as the palace on Peacock Island may. The inside of a pyramid would be a pin, a row and a tick for something nobody visits apart from the pyramid |
| Keep a list of each place's parts, and pick from it | A list to write and keep for every place before one closure can be said, for a word that is read in one line of one card |
| Write the part into the closure's reason | Every reader of "closed" would have to read words to learn that the place is open, and the reason is a closed list |
| Say it as a mark, in a list too | A mark on a list's row reads as the place's, which is the false statement this record removes |

## Consequences

- A closed part refuses no trip: a traveller who dates a visit to the pyramid in a year its inside was shut was
  still there.
- The words are free, so "the inside" and "the interior" are two parts to the catalogue. The letters' case alone
  is not told apart.
- The access state of #2134 ("worshippers only: the inner court") takes the same field. Nothing here builds it,
  nor what is never shown.
- The Catalogue Check on closures with no end asks about a part's as it does about a place's, since nothing else
  ends either.
- Merging two places moves neither one's closures and seasons, as before this record. They stay with the folded
  place, their parts with them, and are read again when the merge is undone.

## References

- [ADR-0217](0217-time-in-the-catalogue-is-held-as-periods-and-the-catalogue-is-read-as-of-a-date.md) decisions
  2, 9 and 13: closures, seasons and what a curator sets
- [ADR-0225](0225-the-catalogue-has-one-model-of-records-sources-time-relations-works-regions-and-visits.md)
  decision 43: a trip inside a closure
- [ADR-0302](0302-a-curators-correction-of-a-dated-fact-goes-by-one-path.md) decision 7: a closure and a season
  keep their own path
