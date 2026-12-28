# ADR-0345: A famous work no source places is asked about on a card of its own

**Date:** 2026-12-28
**Status:** Accepted — decision 2 narrowed by [ADR-0347](0347-a-famous-series-that-stands-nowhere-brings-its-versions-to-their-museums.md)
**Issue:** [#1751](https://github.com/uncovering-world/track-your-regions/issues/1751)

---

## Context

A work reaches a museum's page only where a source says who shows it. The Khufu ship has stood at the Grand Egyptian Museum since 2021, and
its Wikidata item names no collection and no location. The museums' run knows such works as a number in its log, and nobody is asked.

[ADR-0166](0166-a-work-wikipedia-files-in-a-museums-collection-is-the-museums-where-wikidata-says-nothing.md) reads some of them
from Wikipedia's shelves, and holds that a curator is not asked to find an object for a concept such as *caryatid*. It counted the Khufu ship
among such entries.

Every question of the review queue is about a place: its key, the curator's scope and the card's head start from the place's id
([ADR-0051](0051-the-review-queue-is-one-list-of-dated-questions.md)). A work nobody places has no place.

Measured on 2026-12-28 on the development catalogue, with Wikidata of 2026-12-21: the museums' run collects 468 works at its fame line and
places 161 of them nowhere. Of those, 12 can be seen by nobody, 86 are places of the catalogue themselves (the Statue of Liberty), and 33
hang where another kind's run put them (Michelangelo's *Pietà* in St. Peter's Basilica). Of the 30 left, 8 have a coordinate of their own,
seven parks and museums and *Fallen Astronaut* on the Moon, and one is a person's item. The other 21 are the questions: the Book of Kells
and five more manuscripts in libraries, a Pollock in a private collection, *caganer*, *totem pole*.

## Decision

Decided by the maintainer on 2026-12-28: the card, whose it is, and what its answers do. Decisions 3 and 5 are how it is built.

**1. The question is about the work, and needs no candidate venue.** "Where is Khufu ship shown?" The card shows the work with its picture and
credit, what its item says of its place, how many Wikipedias write about it, and the venue a survey's list names, where one does.

**2. A famous work is asked about while nothing says where it stands.** That is a work at the museums' fame line that no run links to a
place, that is no place of the catalogue, that somebody can see, and whose item has no coordinate of its own. A work whose item leads to a
museum we refuse as no art museum is not asked about: a museum shows it. A library is no museum, so the Book of Kells is asked about. This narrows ADR-0166: what a
run cannot tell from a real object, a curator settles once with "It is not one object", and the entry is never asked about again.

**3. The question is kept by the work's Wikidata item, in a table of its own.** It holds what the run read, when it asked and the answer. A
work becomes a row of `treasures` only when it is placed. Whether a question is open is read, not stored: it closes by itself once any run
places the work.

**4. The answer names the venue by its Wikidata item.** Where the catalogue holds the venue, the work is linked to it. Where it does not, the
venue is created from the card and filled in as every other of its kind is, and the work is linked to it.

**5. A curator's placement is evidence of its own, and no run takes it away.** `experience_treasure_placements` gains the evidence `curator`.
The run that withdraws the links it no longer offers leaves such a one alone, and a source that later places the work at the same venue
does not write over it.

**6. The other answers write no work.** "Nowhere a visitor can go" and "It is not one object" close the question and are kept. "Not sure"
writes nothing.

**7. Only a curator of every region is asked.** A work with no place lies in no region, so no region's curator can be the one to answer.

## Alternatives Considered

| Alternative | Why not |
|---|---|
| Only an *Add a work* action on a museum | It serves whoever already knows what is missing, and asks nobody. It is built as well (#3741), on the same write |
| A card on each candidate venue | Most of these works have no candidate, and the Khufu ship is one of them |
| A row of `treasures` with no link, as the question | Every reader of works would have to know that some are only asked about |

## Consequences

- The queue holds a question with no place, so what reads a row's place has to allow for none.
- A curator's placement is readable by itself, which #1402 needs to send it to Wikidata.
