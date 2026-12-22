# ADR-0290: A famous person's place says who they were, in Wikidata's words

**Date:** 2026-12-22
**Status:** Accepted
**Narrows:** [ADR-0280](0280-a-famous-persons-marker-says-when-they-were-there-in-a-list-too.md) decision 4

---

## Context

A place in Famous people's places is titled by the person and what they did there (ADR-0289), and the line
under the title says when (ADR-0280). A traveller who does not know the name learns nothing from either:
"Franz Grillparzer: lived here", "1812–1813". The card links the name to nothing.

Measured on the dev catalogue on 2026-12-22, over the 459 people of the 612 places held:

- The kept copy of Wikidata's labels has an English description of 457 of them, 45 characters on average and
  145 at most: "Austrian dramatist and poet (1791-1872)".
- The kept structure of English Wikipedia ties an article to all 459. Wikidata's kept sitelinks name an
  English article of 311, since that copy keeps few people whole.
- 418 of the 457 descriptions end in the years of the life, in brackets.

## Decision

1. **Who somebody was is Wikidata's short English description, stored on the place's subject** beside the
   article their name links to. Nothing is said where Wikidata has none. The run of Famous people's markers
   writes both from the kept copies and asks no outside service.
2. **The article is the English one, else one in another language,** chosen as a work's is
   (`articleChoice.ts`).
3. **The card shows the description whole, under the person's line.** The row in a list shows it on the line
   under the title, before the years they were there and without the years in brackets at its end: "Austrian
   dramatist and poet, here 1812–1813". Of several people it says each.
4. **A changed description or article is no change of the place.** It opens no review card and is no line
   of the run's changes, as a re-worded label is none. A copy that is not held takes nothing off a card.
5. **A curator corrects whom the place names, and not these words.** They are Wikidata's about the person,
   and are corrected there. A person a curator adds brings both from the search that found them.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Join the kept copies when a place is read | They are rebuilt in the background and may be empty after a crash, and a reader's answer would wait on tables of millions of rows. |
| The description and the article kept in the list of people | The houses of #3349 and a curator name people no list holds. |
| Words of our own, from the article's first sentence | A model would write them of 459 people and more, and each would have to be checked. |
| The whole description on the row | Two pairs of years on one line read as one another: "(1791–1872), here 1812–1813". |
| The description as the place's subtitle | It would be the place's own, and stay when a curator names another person. |

## Consequences

**Positive:**
- A row says why somebody might care for the place.

**Negative / Trade-offs:**
- The words are as good as Wikidata's. Some are long, and one carries a typing slip: "(born1886–1973)".
- A description says a person's office with its years where Wikidata does: "Prime Minister of India from 1947
  to 1964, here from 1921".
- A place with a subtitle of its own shows that on its row, and who the person was on the card alone.

## References

- Related ADRs: ADR-0225, ADR-0277, ADR-0279, ADR-0280, ADR-0289
- Related docs: `docs/tech/experiences.md` § Famous people's places
- PR / issue: #3363, #3349
