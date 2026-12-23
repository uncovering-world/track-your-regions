# ADR-0299: An article about a house is read once for everybody it names

**Date:** 2026-12-23
**Status:** Accepted
**Narrows:** [ADR-0293](0293-a-famous-persons-place-is-found-by-their-life-or-by-the-house-that-keeps-it.md) decisions 3 and 6

---

## Context

*Famous people's places* finds Finca Vigía near Havana because its Wikipedia article says that Ernest Hemingway
lived there. ADR-0293 decision 3 has Jev asked one question for each person an article names, each time with the
whole text. Finca Vigía's article links a dozen of Hemingway's relatives, so its text was to be sent more than ten
times. For the whole list that was estimated at 36,000 questions and 1.5 US dollars. The product review found that
too much. No house has been read yet.

TypeSafe's guide advises putting all questions about one text into one call. This was tried on 2026-12-23 on 162
places: the 120 read by hand for ADR-0293, and the houses the surveys name. The rule on who counts stayed the same.

| | A call for each person, at 0.6 | One call an article, at 0.5 |
|---|---:|---:|
| Homes let in, of the 42 among the 120 | 28 | 28 |
| Others of the 120 let in | 13 | 11 |
| Surveyed places let in | 28 | 28 |
| The whole list, estimated | 36,000 calls, 1.5 USD | 8,400 calls, 0.33 USD |

Of the 14 homes left out, 13 are known to one or two Wikipedias and belong to people on neither list, whom
ADR-0293 decision 3 leaves out on purpose.

ADR-0293 decision 6 also makes one place of a marker and the house it stands at. As built, it did so even where a
curator had said that they are two.

## Decision

1. **One call an article.** It holds the text once and a yes/no question for each person: were they born here, or did
   they live, study, work or die in this very building? The names go in as data beside the text. This replaces the
   four options and the question a person of ADR-0293 decision 3.
2. **A yes at 0.5 or more admits.** The bar belongs to this question and was measured with it. At 0.6 a surveyed
   place is lost, and at 0.7 a home is. An inscription keeps its 0.6 (ADR-0277).
3. **A relative is not asked about:** somebody the text holds by a surname alone, where it names another person of
   that surname. A relative whom the text names in full is asked about.
4. **An answer is kept by person and text,** as before. A person whose answer did not come leaves the place unread.
5. **A curator's *two places* stands against the joining** of ADR-0293 decision 6: a pair answered so, one place
   separated from the other, or a merge of the two undone. The marker then stays a place of its own beside the house.
   An answer that only the catalogue gave does not.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Ask only about listed people and those in the house's own name | It costs less still, and loses 4 of the 28 homes, William Morris's Kelmscott Manor among them. |
| Ask only about those named in the first lines | It loses homes whose person comes second, and saves little once the text is sent once. |
| Let words such as "lived" decide with no model | In the English openings it takes 49 wrong pairs of a person and a house beside 34 right ones, relatives included, and it would need a list of words for every language. |
| Keep the four options in one call | The answers *made* and *about* were never used apart from *none*, and they cost tokens for every person. |

## Consequences

**Positive:**
- A run over the whole list costs about a fifth of what it was to cost.
- A curator's word on two places holds from the first run of the houses.

**Negative / Trade-offs:**
- Aram Khachaturian's museum in Yerevan is no longer found: its article says that he stayed there on his visits.
- A call that fails leaves everybody in that article unread until the next run.
- The bar was set on the same 162 places it was measured on, and the price is scaled from them. The first whole run
  shows both.

## References

- Related ADRs: ADR-0293, ADR-0277, ADR-0086, ADR-0144
- PR / issue: #3427, Epic #3332
