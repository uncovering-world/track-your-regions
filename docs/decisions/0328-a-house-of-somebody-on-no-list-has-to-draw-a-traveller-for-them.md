# ADR-0328: A house of somebody on no list has to draw a traveller for them

**Date:** 2026-12-26
**Status:** Accepted
**Narrows:** [ADR-0293](0293-a-famous-persons-place-is-found-by-their-life-or-by-the-house-that-keeps-it.md) decision 3

---

## Context

*Famous people's houses* would bring 2,268 houses. At 1,662 of them somebody of our two lists lived, and the lists say already
whom a traveller has heard of. The other 606 come in because three or more Wikipedias write about the house (ADR-0293
decision 3). That says how known the house is, and not the person: four write about Kelmscott Manor, the home of
William Morris, and 22 about Woburn Abbey, which is not visited for the present Duke of Bedford. Wyckoff House in New York
was a farmer's.

The product review asked for a filter before the houses are shown to anybody.

## Decision

1. **Of each person on no list, Jev is asked two closed questions more:** what they are known for, their own deeds or
   their station, wealth or family; and why a traveller would come to the place, for them or for something else.
2. **A house where nobody is on a list stays where one of its people has both answers at a probability of 0.5 or more.**
   It is then told of for everybody it was read for. Where nobody has, it is no place of the kind.
3. **The questions go in the call that asks what the person did there** (`homeActsQuestion`), and the bar is laid over the kept
   answers. An answer that did not come is no refusal: a new house waits, and a held one stands.
4. **A listed person's house is asked nothing of this.**

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| A higher number of Wikipedias | At ten, 121 of the 606 stay, Woburn Abbey among them, and Kelmscott Manor and Margaret Mitchell's house in Atlanta go. |
| One question, whether the place may interest anybody | Nearly every museum interests somebody, so it tells nothing apart. |
| Only why a traveller would come | It keeps 7 of the 28 houses judged not worth telling, such as a businessman's estate kept as his house, where both together keep 1. |
| Only what the person is known for | It keeps 10 of the 28: a painter who once stayed at a palace. |
| No house of anybody on no list | It loses 369 houses worth telling by this rule, among them Bulgakov's flat in Moscow, Kelmscott Manor and Anna Akhmatova's museum in Saint Petersburg. |
| Let all in and look at the map first | The wrong ones would be shown to visitors until then, and what tells them apart is known now. |

## Consequences

100 of the 606 houses, drawn at random, were judged by hand before Jev was asked. The two questions were then asked in a call
of their own over the article's opening, and again as built, in the call about the acts:

| Judged by hand | Houses | Stay, a call of its own | Stay, as built |
|---|---|---|---|
| Worth telling | 61 | 55 | 56 |
| Not worth telling | 28 | 1 | 5 |
| Could go either way | 11 | 3 | 3 |

The two agree within 0.2 on 95 of the 96 people whose text was the same. The rest were read as built from the longer text the acts
are read from where the opening admits nobody, and three of the four more that stay are among them.

**Positive:**
- 369 of the 606 houses stay and 237 go, so the first run brings some 2,031 houses and not 2,268. In London Ham House and
  Apsley House go, in Vienna the Winter Palace of Prince Eugene, and in Moscow and Saint Petersburg none. The bar matters little: in the call of its own 379 stay at 0.4, 365 at 0.5 and 352 at 0.6.

**Negative / Trade-offs:**
- Some houses worth telling go: the prison of Al Capone in Philadelphia, The Old Manse of Emerson and Hawthorne, the
  birthplace of Prince Albert. A curator can add one by hand, and somebody put on a list brings theirs.
- The people on no list are asked again, once, of what they did there, for about 0.08 US dollars.

## References

- Related ADRs: ADR-0293, ADR-0299, ADR-0317, ADR-0327
- PR / issue: #3349, Epic #3332
