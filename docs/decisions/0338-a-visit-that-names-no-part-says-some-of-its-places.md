# ADR-0338: A visit that names no part says "Some of 182 places", and the way to name them stays

**Date:** 2026-12-27
**Status:** Accepted

---

## Context

A traveller may say they were at Hadrian's Wall without saying at which of its 182 places. ADR-0206 decision 3 gave that visit the count "?", and the screen read "? of 182". ADR-0218, ADR-0224, ADR-0225, ADR-0259 and ADR-0260 repeat the words. On the running app nobody could tell what the question mark asked, or whether the wall counted as visited.

The card asked "Which places were you at?" once, right after the tick. A traveller who closed the card without an answer never saw the question again. A region ticked whole asks "Where in Europe were you?" only on its row in the list a level up, so the open region, which has the tick's own button, asked nothing.

The maintainer said on 2026-12-27 that the uncertainty is to be shown, in words: the traveller was at some of these places, not at all of them.

## Decision

1. **A whole visited with no place named reads "Some of 182 places".** Of two places it reads "At least 1 of 2 places", since "some of 2" leaves out who saw one. A whole of one place, or none, shows no count, as before.
2. **While no place is named, the whole's card keeps a way to name them.** The question is asked once, after the tick. Later there is no question, only the button "Mark the places you saw", which leads to the same list.
3. **A region ticked whole asks where in it under its own name too**, while it is open, by the line its row has.

This replaces the words "? of N" in ADR-0206 decision 3, ADR-0218, ADR-0224, ADR-0225 decision 46, ADR-0259 and ADR-0260. What they mean stands: the traveller was there, we do not know at which places, and no place's pin turns green until one is named. The visit read still answers `null` for that count.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| "? of 182" | Reads as something broken, or as a question with no way to answer it |
| "182 places" beside the tick | Says the traveller was at all of them; the maintainer asked for the uncertainty to be seen |
| Ask the question again on every open | Nags a traveller who does not remember |

## Consequences

**Positive:**
- The tick and the count can both be read without a legend.
- An answer that comes to mind a month later has a place to go.

**Negative / Trade-offs:**
- The words are longer than "1 of 182" and take more of a small tile.
