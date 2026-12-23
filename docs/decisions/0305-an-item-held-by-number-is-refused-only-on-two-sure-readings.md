# ADR-0305: An item held by number is refused only on two sure readings

**Date:** 2026-12-23
**Status:** Accepted

---

## Context

The catalogue refuses an item that a part of a World Heritage site holds by its number, where Jev
reads it as another place at 0.9 or more (ADR-0301). The first run refused twelve on the development
catalogue on 2026-12-23. All twelve were read by eye, and four were wrong.

Three of the four have one cause: the part's own name is an alias of the item, and Jev was not told.
The Iwami Silver Mine Museum stands in the magistrate's office that line 1246bis-001b names, and its
Japanese alias is that office. The local copy of Wikidata keeps labels in eight languages and no
aliases (ADR-0105), since nothing asked for them. The item of the fourth, a segment of the Inca road,
has no name but an inventory code, `EC-PTA-02/CS-2011`, and Jev took the code for the name of
something else.

The question was asked again with every label and alias Wikidata has, on the 46 items Jev had been
sure, or nearly sure, were another place (jev-1.16.0).

| Of the 46 | Refused on one reading | Refused on two |
|---|---|---|
| The 26 wrong numbers of ADR-0298 | 26 | 26 |
| Other wrong items, eight known | 8 | 7 |
| Right or arguable items | 6 | 0 |

The wrong item that stays is the village of Agumbe on the Agumbe Reserved Forest, 1342rev-034, read
at 0.65 the second time.

## Decision

**1. An item Jev is sure is another place is asked about a second time, told every name it has.** It
is the same question with the item's labels and aliases in all languages, at most forty. An item
whose every name is an inventory code is said to have no name but that code.

**2. It is refused only where both answers say so at 0.9 or more.** The history gives the second
answer's confidence.

**3. The names are read from Wikidata's own API**, only for the items about to be refused: about
forty on a first pass and a few later, one request for fifty. The second answer is kept under the
first question and stands as long as it does, so an unchanged item is not read again. Where the names
cannot be read nothing is refused, and the next pass tries again.

**4. A part whose item is in doubt is joined with no other place by it.** Two places that claim one item
are one place (ADR-0046 decision 2), and the join runs right after this step. It leaves out an item
whose newest answer is a sure *other* that nobody has settled.

**5. The refusals written on one reading are lifted once** (migration 354), where the part has found
no other item since. The next World Heritage run gives the item by its number and asks both questions.

This narrows ADR-0301 decisions 2 (the names told) and 3 (one reading).

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep aliases in the local copy | It holds 24.6 million entities and would be built anew from the dump, for about forty items. |
| Tell every name in the first question | It needs the names of all 1,400 items, 28 requests. And on 117 items asked so, two more fell over the line, one of them right. |
| A rule that keeps an item whose alias equals the part's name | It would keep one of the three. The aliases of the other two are in Malayalam and in Japanese. |
| Let a curator take the wrong ones back | The maintainer decided that the process is corrected, not its results. |

## Consequences

**Positive:**
- The four parts get their item back in the next World Heritage run, with what it gives, and no right
  item of the 46 is refused.

**Negative / Trade-offs:**
- A wrong item stays where its other names make Jev less sure, as the village of Agumbe does.
- One request more is sent to Wikidata after a run, outside the run's own fifty (ADR-0303), as the
  search for items sends its own.
- The two questions were tuned on the same 46 items, so the refusals of the next run are read by eye.

## References

- Related ADRs: ADR-0105, ADR-0298, ADR-0301, ADR-0303
- Related docs: `docs/tech/experiences.md` § UNESCO
- Issues: #1944
