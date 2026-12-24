# ADR-0320: A maker held by attribution is marked, and the mark asks no curator

**Date:** 2026-12-24
**Status:** Accepted
**Issue:** [#3377](https://github.com/uncovering-world/track-your-regions/issues/3377)
**Narrows:** [ADR-0040](0040-a-work-names-every-one-of-its-makers.md) decision 1

---

## Context

ADR-0040 has a work name every maker its source names. Wikidata says of some of them that it is not
sure: a creator statement (`P170`) carries *nature of statement* (`P5102`) or *sourcing circumstances*
(`P1480`) with a value such as *attribution* or *presumably*. The catalogue read the name and left the
qualifier behind. So The Colossus in the Prado read "Francisco Goya", though its statement says
*attribution*, and the Ghent Altarpiece named Hubert van Eyck as surely as his brother Jan.

Read in the local copy of Wikidata on 2026-12-24, over all creator statements:

| Value | `P5102` | `P1480` |
|---|---|---|
| attribution (Q230768) | 4,613 | 1,161 |
| presumably (Q18122778) | 29 | 615 |
| possibly (Q30230067) | 94 | 388 |
| former attribution (Q70918737) | 280 | 4 |
| probably (Q56644435) | 20 | 72 |
| disputed (Q18912752) | 13 | 42 |

Twenty more values are used, each fewer than 120 times. Of the best-ranked statements, 88 take the
attribution back: 86 *former attribution*, one *misattribution* and one *implausibility*. An
architect statement (`P84`) carries the same qualifiers.

Seventeen works of the catalogue are concerned, and four places: the temple Shōren-in in Kyoto, whose
Sōami and Kobori Enshū are "allegedly" there, and St. Anne's Church in Warsaw, Orford Castle and
Halifax Town Clock, each with an architect who is "probably" or "possibly" theirs. No statement of a
work or a place in the catalogue takes a maker back.

## Decision

**1. A maker is certain, held by attribution, or not named.** The two qualifiers decide it, by one
table of values in `@tyr/shared/makers` (`makerStanding`), the same for works and for places and
through both doors:

- *Held by attribution*: attribution, presumably, possibly, probably, disputed, allegedly, uncertainty,
  dubious, hypothetically, hypothesis, according to some sources, doubt, inference, conjecture,
  speculation, uncertain knowledge, unsubstantiated.
- *Not named*: former attribution, misattribution, debunked, implausibility. The source has taken the
  name back, so the catalogue does not read it. This wins over a doubt on the same statement.
- *Certain*: everything else. *Circa*, *mainly*, *originally* or *forgery* say nothing about who the
  maker is.

A person one statement names for certain and another by attribution is certain.

**2. The mark is stored beside the name, and its absence is certainty.** A place's maker has
`experience_makers.attributed`. A work has `treasures.attributed_artists`, those of `artists` held by
attribution, which the table holds to be among them. So every record and view written before reads as
it did.

**3. How sure a name is, is not who it is.** The comparisons of makers ignore the mark. Where the
makers are the same, a run writes the mark without a curator, on a place or a work readers see too, and
files it as passed (`maker-attribution`). Where they differ, the held change carries the marks, and
publishing it writes them with the names.

**4. The mark is part of a curator's claim on the makers.** A curator sets and clears it on each maker.
A run leaves the marks of a claimed list as they are.

**5. The card says it in words.** "Attributed to Francisco Goya" where every maker is in doubt, "Jan
van Eyck and Hubert van Eyck (attributed)" where some are. A reader and a curator read the same.

**6. An unknown maker with a known circle stays unnamed.** Fourteen works have no creator and a
qualifier from `P1774` to `P1780`: *workshop of*, *follower of* and their neighbours. The Mona Lisa of
the Prado is of Leonardo's workshop. That is not Leonardo by attribution, and the catalogue holds no
word for the relation, so such a work names nobody, as before.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Leave a maker in doubt out | The Colossus would name nobody. "Attributed to Francisco Goya" is true, and tells a traveller more |
| Keep the qualifier's own word: "presumably", "allegedly", "possibly" | Seventeen words for one thing a traveller needs to know. The words are the editors' habits, and no scale of doubt |
| Ask a curator about each mark | Twenty-one questions, all with the same answer, and the card stays wrong meanwhile. The source's word is what the card repeats for every other maker |
| A work's makers as rows with a mark, as a place has them | A new table and a new shape of `artists` in every reader and in every stored change, for one bit. The array beside the names leaves all of them as they are |
| Marks inside the values of a held change | An answer is matched by the value it was given to. Another shape would open every answered question again |

## Consequences

**Positive:**
- A traveller reads who made a thing as surely as the source knows it, and no surer.
- The marks arrive with the next run, and add nothing to the review queue.

**Negative / Trade-offs:**
- A wrong qualifier on Wikidata reaches the card unasked, until it is corrected there or a curator claims
  the list.
- A mark that changes while a list of other makers waits for an answer asks nothing again. A curator who
  said no to the list is not asked because of a mark.
- A new value of the qualifiers reads as certain until it is put in the table.
- The live service is asked for each creator's statement rather than its value alone, a longer question.
