# ADR-0322: When a part of an extended World Heritage site joined is worked out by the run

**Date:** 2026-12-24
**Status:** Accepted
**Issue:** [#3562](https://github.com/uncovering-world/track-your-regions/issues/3562)

---

## Context

A World Heritage site can be extended: Gaudí's works were three buildings in 1984 and seven since 2005. A
traveller who reads a list as of 1990 should find Park Güell on it and not Casa Batlló, so each part holds the
year it joined (ADR-0217 decision 4). UNESCO's dataset gives the years a site was decided on and never which
part came with which.

Until now the years came from a file compiled once (#2662). A file fills the catalogue it was made for and
no other: a site extended next year is not in it, and nobody can tell from the file how a new one would be
made. The catalogue is filled by its runs, and a database built anew has to get these years from them.

What was measured on 2026-12-24, on the 996 parts of the 67 extended serial sites, against that file:

- **The parts' numbers decide some.** `598-007` stands beside `598bis-008` on the Churches of Moldavia, so
  the eighth church came with the extension. 61 parts on 10 sites are dated so, all 61 as the file has them.
  On most sites one suffix stands for every part and says nothing.
- **Wikipedia tells of most of the others, and Jev reads it.** Asked of each part which decision brought it,
  over the passages of the site's articles, Jev is right on most and wrong on some, and a single answer does
  not show which.
- **The numbers follow the order the parts came in, mostly.** So a part the articles say little of is told by
  its neighbours. Andrefana's one part of 1990 is numbered fourth, so mostly is not always.
- **A suffix higher than UNESCO's years allow is a boundary change more often than a missing extension.**
  Leaving out every such site would leave out parts the articles date rightly.

## Decision

1. **The World Heritage run dates the parts of an extended site itself, and reads no file.** In this order:
   1. what a curator set stands, and tells of its neighbours;
   2. a part the run saw arrive in a list it already held came with the decision just taken;
   3. a part's number decides, where the parts of the site carry different suffixes and the highest one
      counts as many decisions as UNESCO's years do. The one part under the lowest suffix is the inscription's
      where no part of the site has left the list. What a run settled so stands when UNESCO decides on the site
      again, though the new list be numbered anew and say nothing;
   4. the site's Wikipedia articles decide, read by Jev, one closed question a part: which of the decisions
      brought it, or not said.

   A site UNESCO decided on once is not asked about: its parts joined with it, whatever their suffix.
2. **The answers of a site are weighed together with the order of its numbers.** Every way to cut the list into
   its decisions counts by how well it fits all the answers. Each part may stand out of the order at a chance
   of 5 %. A part takes its likeliest year where that year holds 0.9 of the weight or more, and is not known below
   it. A site was inscribed with something, so where no part of it has left the list, at least one of those on it is
   of the inscription. This may make surer the year a part is read to have, and never gives it another: where the
   articles say of every part that it came later, they are wrong of one, and nothing shows of which.
3. **A part the articles say nothing of takes its year from the order only between two parts dated the same.**
4. **Where the numbers speak of more decisions than UNESCO's years, "a decision of another year" is an answer
   too.** A part read so is not known.
5. **A year is written with no curator asked**, as ADR-0277 and ADR-0293 have it for a famous person's place,
   and the record keeps what says so: the arrival, the number or the articles. A curator's screen names it, and
   never shows a year Jev read as UNESCO's own. A curator's correction is never written over. It is a run's value
   and no answer to the queue, so ADR-0087 decision 1 stands.
6. **An answer is kept by all that was sent**: the parts, the years, the passages, the question's version and the
   model. A run asks again only where one of these changed. A run without a key, over its spending limit, refused
   an answer or stopped by a Cancel leaves the parts as they are, says so in its closing line and does not fail.
7. **The file stays as the reference** the reading is measured against (`npm run part-years:measure`). A
   change of the question, the passages, the model, the line or the chance is measured first.

The line and the chance were read off this table of the 935 parts only the articles can date:

| Line | Chance | Right | Wrong | Not known |
|---|---|---|---|---|
| 0.8 | 2 % | 862 | 6 | 66 |
| 0.8 | 5 % | 863 | 2 | 69 |
| 0.8 | 10 % | 863 | 1 | 70 |
| 0.9 | 2 % | 858 | 2 | 74 |
| **0.9** | **5 %** | **858** | **1** | **75** |
| 0.9 | 10 % | 857 | 1 | 76 |
| 0.95 | 2 % | 857 | 1 | 76 |
| 0.95 | 5 % | 855 | 1 | 78 |
| 0.95 | 10 % | 850 | 1 | 83 |

One part more is dated that the file leaves open. The result does not hang on one value. Chosen for each site by
the other 66, a wrong year costing as much as ten not known, the settings give 862 right, 2 wrong and 70 not
known. The other sites choose 0.8 almost always; 0.9 is taken because a reader takes a year at its word
and sees that one is missing.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| The compiled file | It answers for the sites it was compiled for, on the day it was. A database built anew holds what was typed and not what a run can find. The case for it is accuracy: it dates 993 of the 996 parts, and the run 921. |
| The suffix of the numbers alone | Right wherever it speaks, and it speaks on 61 of the 996 parts. |
| The older reference numbers on Wikidata's items | 176 of 211 right, and 211 is all it reaches. |
| Wikidata's start time (`P580`) of a World Heritage designation | 40 of 990 parts hold one, and it repeats the site's year: all ten parts of the Mudejar Architecture of Aragon say 1986, while six joined in 2001. |
| The order of the numbers alone | It says that there is a cut and not where. |
| UNESCO's own pages on each decision | `whc.unesco.org` is closed to our reading (`docs/sources/site-access.md`). |
| Each part's answer alone, over a line of its own | It loses the parts the articles tell of as a group ("the first three houses"). |
| Leaving out a site whose suffix is higher than UNESCO's years allow | Mostly these are changes of a boundary, and the parts of such sites are read rightly. Decision 4 holds the few that are not. |
| Asking a curator | Some 900 questions, each answered from the same articles. |

## Consequences

**Positive:**
- A site extended after today is dated by the run that finds it extended.
- A better article, model or question improves the years, and the reference says by how much.

**Negative / Trade-offs:**
- 73 parts are not known that the file dates. The Wadden Sea has no article that could be read, and the
  Hyrcanian Forests' articles do not tell their parts apart. Where every part of a site is unknown, a list as of a past year keeps the site
  in every region it stands in today.
- A year is as right as the articles. The one wrong year is Wikipedia's: its articles on Kerkouane say that
  the necropolis was listed with the town in 1985, and UNESCO added it in 1986.
- The reference was compiled from Wikipedia as well, so agreement shows a careful reading and not that
  Wikipedia is right.
- Anybody can edit an article. The most a false one does is give a part another of UNESCO's own years for its site.
- A first run sends some 770,000 tokens to Jev and about 45 requests to Wikipedia, beside about 75 to Commons for
  the credits of the catalogue's pictures, so the source states a share of requests larger than the fifty of
  ADR-0303. A later run asks only of what changed.
- Lima's first part is not known: the articles say it came in 1991, and that the other two parts came later
  still does not make it the inscription's.

## References

- Related ADRs: ADR-0087, ADR-0198, ADR-0216, ADR-0217, ADR-0277, ADR-0293, ADR-0303
- PR / issue: #3562, #2662
