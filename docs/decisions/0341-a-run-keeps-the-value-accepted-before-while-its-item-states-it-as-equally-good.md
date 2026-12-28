# ADR-0341: A run keeps the value accepted before while its item states it as equally good

**Date:** 2026-12-28
**Status:** Accepted
**Issue:** [#1799](https://github.com/uncovering-world/track-your-regions/issues/1799)
**Extends:** [ADR-0130](0130-a-place-keeps-a-picture-its-item-still-carries.md) from a place's picture to every fact an item states several times
**Narrows:** [ADR-0085](0085-one-wikidata-item-is-one-reading-whichever-source-reads-it.md) decision 1, [ADR-0313](0313-a-famous-persons-portrait-is-their-picture-in-wikidata-held-once-for-all-their-places.md) decision 2

---

## Context

A Wikidata item often states several values of one property with nothing to say which is the main one. A reader has to take one, and once its
rules by meaning are spent it takes one arbitrarily: the first picture by its URL, the first website or date in the statements' order. A catalogue that holds
another of them, taken before a statement was added or under an earlier rule, is then asked to swap one valid value for another, or is
swapped with nobody asked.

ADR-0130 ended this for a place's picture. The other facts kept the arbitrary choice. Read on 2026-12-28 from the development catalogue
and its Wikidata copy of 2026-12-21, by each reader's own rule. For a
picture and a website that is the best rank.

| Fact | Held | The item states several | A run would swap today |
|---|---:|---:|---:|
| picture of a place or a part (P18) | 17,941 | 1,057 | 0, by ADR-0130 |
| official website of a place or a part (P856) | 6,484 | 441 | 0 |
| picture of a work (P18) | 1,701 | 72 | 1, *Réunion de famille* (Q325981) |
| date a work was made (P571) | 1,632 | 70 | 0 |
| portrait of a person (P18) | 1,693 | 65 | 0 |
| street address (P6375, P669) | 3,772 | 283 | 0 |

Few swaps are waiting because the catalogue was filled lately by the rules that read it. Each of the other values can turn into one with an
edit that corrects nothing: a second photograph whose name sorts first, a website stated once more in another language.

## Decision

**1. A run reports the value accepted before while the item states it as equally good.** A reader names every value it finds equally good for a
fact, not only the one it picks. Where the value held is among them, the run reports that one and nothing is proposed. Otherwise it reports
its pick.

**2. "Equally good" is what the reader's rule by meaning leaves.** Only the last, arbitrary tie-break gives way:

| Fact | What still decides | What gives way |
|---|---|---|
| picture | the best rank | the first by URL |
| website | the best rank, an ended statement, a page of the World Heritage Centre | the statements' order |
| date a work was made | the best rank, a date that can be read | the statements' order |
| portrait | a file named for a grave or a signature, a face before a likeness, the rank | the statements' order |
| street address | a stated line before a street with a number, an ended statement, the rank, the town's language and letters, English last | the statement's id |

A value that left the item, or that another now outranks, is a change somebody made on Wikidata, and is proposed as before.

**3. One module holds the rule, and a fact joins by an entry in its registry** (`FACTS`, `backend/src/services/sync/heldValues.ts`) and by its
reader naming the values. The entry says how two values are compared and what goes with one: a picture brings the credit it was accepted
under. A made date is compared whole, its precision and its last date with it. A reader that names no values keeps its own pick.

**4. Two sources of one item still report one value** (ADR-0085 decision 2). It was the fixed pick that made this true. Now it is that an accepted
reading is written on every record of the item, and what is held is read from any of them (ADR-0287). A source that joins a place through an item
it already has reports what is accepted of that item. A work and a person are one row each, whoever reads them.

**5. What is not a choice among equals stays out:**
- a value a curator wrote, which is no reading of the item, and one a curator refused, which was never accepted. Beside a claimed
  picture or website of a place or a part, its record goes on reporting the value accepted of the item, so an equal one added there does
  not read as news;
- the coordinate, which a run chooses by the place's outline and other views (ADR-0204);
- a place's beginning and periods, worked out of all the statements together;
- makers, subjects and list memberships, of which every one is kept;
- the type and the admission, which the kind's rule reads off all the classes;
- the name, the description and the article, of which there is one a language or a wiki.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| A rule beside each fact, as ADR-0130 has one for the picture | Each new fact forgets it until its first swap is asked about, and two copies come to differ |
| Offer the new value on a card and let a curator pick | Asks a person to choose between two valid values, on up to 283 addresses and 441 websites, with nothing wrong in any |
| A better fixed order, as a website in the reader's language | Still swaps what is held once when the order changes. The website in the reader's language is a separate choice made on screen, over all the item's addresses |
| Include the coordinate | ADR-0204 decides it by evidence of where the place stands, which outweighs what was held |

## Consequences

**Positive:**
- A statement added to an item asks nobody anything and swaps nothing, for any fact in the registry.
- The next fact that is a choice among equals costs one entry and one list.

**Negative / Trade-offs:**
- Which of the equal values is shown depends on the catalogue's history. A catalogue filled anew may show others.
- A better value added at the same rank is not offered. A curator writes it by hand, or an editor on Wikidata prefers it.
- A kept picture goes on under the credit it was accepted with.
- A place or a work read through the live query service, and not from the local copy, names no list where that reader
  keeps one value, so its pick stands there.

## References

- Related ADRs: ADR-0130, ADR-0085, ADR-0204 (the coordinate), ADR-0287 (accepted and reported readings), ADR-0312 (the address), ADR-0313 (the portrait)
- Related docs: `docs/tech/experiences.md` § The place and its memberships
- PR / issue: #1799
