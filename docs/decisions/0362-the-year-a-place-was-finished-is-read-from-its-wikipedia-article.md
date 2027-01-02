# ADR-0362: The year a place was finished is read from its Wikipedia article, where its source's year is missing or a little earlier

**Date:** 2027-01-02
**Status:** Accepted
**Issue:** [#3477](https://github.com/uncovering-world/track-your-regions/issues/3477)
**Narrows:** [ADR-0217](0217-time-in-the-catalogue-is-held-as-periods-and-the-catalogue-is-read-as-of-a-date.md)
decision 3 (what of a source's view is asked); [ADR-0303](0303-a-run-asks-an-outside-service-only-what-was-not-read-before.md)
decision 2 (what a run may ask Wikipedia)

---

## Context

A card says when a place was built. The date is the place's inception in Wikidata, and many items give none or
give the year the works began. The Blue Mosque in Istanbul reads 1609 on its card. It was finished in 1617, as
the first lines of its Wikipedia article say, in the table of facts and in the text.

The articles were measured on 2027-01-02 against the gold standard of the reference cities. 2,243 places of it
have an English article. Code takes the years out of the article, and Jev says in which of them the place that
stands today was finished. The cities were split in two halves, and the question was not changed after the
first. On the second half, where Jev is sure to 0.9 and the article's own categories name no other year
(decision 1):

| Against the gold | Places | Same year, or within 2 | Another building stage the gold knows | Neither |
|---|---:|---:|---:|---:|
| All the gold's places it answers | 508 | 419 (82 %) | 57 (11 %) | 32 (6 %) |
| The source gives no year | 45 | 34 | 7 | 4 |
| The source's year is 1 to 25 years earlier | 35 | 29 | 2 | 4 |

In the last row the source's own year is right on 10 of the 35. Without the look at the categories the first row
is 536 places, 80 % right and 7 % wrong. That look was added after both halves had been read, so its gain is not
judged on places it was never chosen on. Where the article's year is more than 25 years
later than the source's, it is often a rebuilding.

## Decision

1. **A run reads the English Wikipedia article of every built place it reads an item of, and Jev says in which
   of the article's years the place was finished.** One closed question an article, with an option for each year
   the text names and one for a text that does not say. An answer counts where Jev is sure of it to 0.9. The
   article is read before the run writes its first place, and by the step that fills the places a curator added
   with a group.
   **An article that contradicts itself dates nothing.** Many are filed in a category such as *Buildings and
   structures completed in 1833*. Where such a category names a year and none within one of the answer, the
   answer does not count: the text of Marble Arch in London ends its rebuilding on a new spot in 1851. On both
   halves together 996 answers are sure. Of the 48 a category contradicts 25 are right, and of the 412 it bears
   out 363.
2. **Its year starts the standing that is open today, in two cases only.** The source gives that standing no
   start, or gives one that is 1 to 25 years earlier. In every other case the source's date stays. Nothing else
   moves: no standing that ended, no use, no founding, no past position, no kind's own standing. An
   institution keeps its founding, and its building's start follows the same rule.
3. **Only what was built is read.** The item names a class under built structure and is no designation's, by the
   tests the run already applies (`places/lifetime.ts`). A lake, a park and an archaeological site were not
   finished in a year.
4. **Such a start is written with no curator asked**, on a gated source's place readers see too, and is filed as
   passed under a name of its own (`article-date`). So is its return to the source's date where the article no
   longer says the year. With any other difference beside it the whole list is asked, as before. A curator's
   dates are kept. Every kind that follows the place's dates follows it to the new one.
5. **The start says that it came from the article.** The place and the record hold the article's address and the
   revision read, in place of a Wikidata statement. The Dates section of a curator's screen names Wikipedia and
   links the article. A visitor's card changes only its year.
6. **What could not be read changes nothing.** With no key for Jev, no answer, or an article that was not
   fetched, a start written from an article before stays. The run goes on, and its closing line says how many
   were left.
7. **An answer is kept by all that was sent**, with the question's version and the model. An article that did not
   change is not asked about again.
8. **This reading has an allotment of its own, 160 requests to Wikipedia a run, 50 articles each**, beside the
   run's share under ADR-0303. About 13,400 built places have an English article, so reading them all once takes
   some 270 requests. The World Heritage run reads other articles after this step, and keeps its share for them.
9. **A change of the question, the text sent, the model or a line is measured first**
   (`npm run article-years:measure`).

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| The article's year wherever it differs | More than 25 years later it is often a rebuilding: *completed: 1917 (Reconstruction)* at Tōfuku-ji. |
| The article's table of facts alone, read by code | It has no finishing year for many places, and its fields mix the first building, a rebuilding and a restoration. |
| A question for each year of the article | Tried on 300 places of the first half. It costs twice as much, and at 0.9 it is right or near in 72 % of the answers. |
| A curator asked each time | Thousands of questions, each answered from the same article. |
| The Wikipedia article as a source of its own, with a record of each place | The places, their kinds and their items come from Wikidata. A second record would hold one year and be merged into the first. |
| The run's common share of 50 requests | Places of worship alone have some 7,600 articles. The first reading would take a run a month for three months and leave the World Heritage parts unread meanwhile. |

## Consequences

**Positive:**
- The Blue Mosque reads 1617, and places with no date get one.
- A better article or question improves the years, and the gold standard says by how much.

**Negative / Trade-offs:**
- A year is as right as the article. Of the 35 places measured whose source's year was replaced, 10 were right
  before and 29 after.
- Anybody can edit an article. The most a false one does is start its own place's standing in a year the article
  names, at most 25 years after its source's or where its source has none.
- A place without an English article keeps its source's date.
- An item Wikidata files under no built structure is not read: many statues are works of art alone.
- A kind whose run finds its places without their items reads no article.

## References

- Related ADRs: ADR-0087, ADR-0217, ADR-0277, ADR-0303, ADR-0322
- PR / issue: #3477
