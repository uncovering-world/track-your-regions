# ADR-0327: A house tells of a life, and not of a post

**Date:** 2026-12-26
**Status:** Accepted
**Narrows:** [ADR-0293](0293-a-famous-persons-place-is-found-by-their-life-or-by-the-house-that-keeps-it.md) decision 3

---

## Context

The second preview of *Famous people's houses*, on 2026-12-25, brought 2,279 houses. Read by hand, three things were wrong:

- **A house was given to whoever has a post there.** At a house three or more Wikipedias write about, anybody its article
  links may be the person (ADR-0293 decision 3). A museum's article links its director, so the Haus der Geschichte Österreich
  was its director's place, and the mansion of Alabama's governor the governor's.
- **248 houses said nothing of what happened there.** All their people came from an article read as part of their life.
  Jev was then asked of five acts, and none reached the bar of 0.6. "The former residence of" is often a likely *lived* and
  not a sure one.
- **Five houses were lost to the limit of fifteen people an article.** It was laid before those nobody asks about were
  left out, and a listed person whom the article only links stood behind them. The new Wikidata copy knows more people, so
  Catherine Parr fell out at Sizergh Castle and Joseph Bonaparte at the Royal Palace of Naples.

## Decision

1. **Somebody on no list is left out where only a post brings them:** where Wikidata's words say they hold an office
   now ("since 2017"), or where all they did there was work and the words do not say that they have died. A house that bears
   their name stays theirs, and so does one their own statement names. The house goes to the others it was read for.
2. **Where no act is sure, the likeliest counts from a probability of 0.4 on.** It is laid over the kept answers. Where every
   act is less likely, the card says that they spent time there, as before. An act that is only likely brings nobody
   under decision 1.
3. **An article is asked about forty people at most,** those nobody may ask about left out first, and every listed person
   first, also one whom the text names only by its link.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Leave out everybody on no list who only worked there | It loses Tiepolo in Würzburg and the inventors of Blaenavon Ironworks. Where somebody did what made them famous matters more than where they were born. |
| Leave out everybody on no list who is alive | It loses the childhood homes of Paul McCartney and Leo XIV, and the copy does not say of most people whether they live. |
| Leave out a house where no act was said | Read by hand, most are right: John Ruskin's Brantwood, Slabsides, the Conciergerie of Marie Antoinette. |
| An act from 0.5 on | Of the 29 people from 0.4 to 0.5, about 27 are right by what is known of them: Rousseau at Les Charmettes, Mendeleev's flat. |

## Consequences

Measured on 2026-12-26 by running the rule over the kept answers of the preview, with a "no" for every question not asked yet:

| | Before | After |
|---|---|---|
| Houses | 2,280 | 2,268 |
| Houses that say nothing of what happened there | 248 | 102 |
| Times somebody was left out as there for a post | 0 | 22 |

**Positive:**
- 17 houses go, all of them for a post, and the five lost ones are back.

**Negative / Trade-offs:**
- Some 610 calls more, once, for about 0.03 US dollars.
- A present baron stays where Wikidata's words do not say he is alive, as at Hagley Hall. His dates are not in the local copy.
- An act that is only likely can be wrong. A curator corrects it in the same dialog as any other.
- The museums of Erasmus Darwin in Lichfield and of Copernicus in Frombork stay out. The first preview had them for a namesake.
  Two Wikipedias write about the first, and the article of the second does not say that he lived there.

## References

- Related ADRs: ADR-0293, ADR-0299, ADR-0317
- PR / issue: #3349, Epic #3332
