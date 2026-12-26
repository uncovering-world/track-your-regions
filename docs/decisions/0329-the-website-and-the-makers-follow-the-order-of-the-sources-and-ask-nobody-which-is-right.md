# ADR-0329: The website and the makers follow the order of the sources, and nobody is asked which source is right

**Date:** 2026-12-26
**Status:** Accepted
**Issue:** [#3549](https://github.com/uncovering-world/track-your-regions/issues/3549)
**Extends:** [ADR-0287](0287-a-places-shown-value-follows-the-fields-order-of-sources-over-accepted-views.md) with the website and the makers
**Built on:** [ADR-0085](0085-one-wikidata-item-is-one-reading-whichever-source-reads-it.md), [ADR-0283](0283-the-target-models-ideas-are-taken-where-one-thing-has-several-writers-and-its-storage-is-not.md) decisions 2 and 6, [ADR-0320](0320-a-maker-held-by-attribution-is-marked-and-the-mark-asks-no-curator.md)

---

## Context

ADR-0287 derives a place's name, subtitle, picture, coordinate and article from what is accepted of each of its sources, by an order of the
sources. Two values stayed outside it. A run wrote the website over the last one, so the run that came last decided. It wrote the makers
only where no other source had read them otherwise, so the run that came first decided.

No place shows the difference yet: every website and every maker comes from Wikidata, and two records of one item read one thing. The first
source that is not Wikidata would show it, and the regional sources of #3023 are such sources.

The gate already asks a curator before a run changes a website or a list of makers that readers see. Whether two sources that differ
should be a question of their own, as for the five fields, was open.

## Decision

1. **Each record keeps what its source reports of the website and of the makers, and what of that is accepted**, beside the five fields. What
   the place shows is derived from the accepted ones, and no run, merge or separation writes it, but for the articles a run brings to the
   makers of a list a curator claimed.
2. **The order is the one of a field that has none of its own**: a curator's word, one they emptied included, then the World Heritage list,
   then the sources by their priority, then the older record. It is not measured, since there is nothing to compare: only Wikidata gives
   either. The first other source that gives one is measured before its values are shown by this order (ADR-0283 decision 6, #3023).
3. **The makers are one source's list whole**, with its roles, its articles and its marks of attribution (ADR-0320). A list that names nobody
   gives way to the next source's. The same makers in another order, or under a re-worded name, are the same list.
4. **Two sources that differ ask nobody.** The order decides, and the sources card has no line for either value. What is asked stays as it was: a
   gated run whose reading would change the website or the makers a reader sees is held until a curator answers. The changes of makers that
   passed before still pass: a first list, a creator whose part Wikidata does not state, a mark of attribution.
5. **Where a part of a World Heritage site and a record in a kind read one Wikidata item, the record in a kind decides the website** once it is
   published, and what is accepted there is written on the part's record too. Until then the part's record gives the website it holds of that
   item. The Solomon R. Guggenheim Museum is a part of Frank Lloyd Wright's site, and its Art Museums record waits for a curator: it keeps its
   website, as it keeps the picture and the article of the item. No World Heritage run reads the website of a part's item yet, and #3650 is to
   add it. Until then the part's record gives a website only while a record in a kind of the place reads that item. It gives no makers.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Ask a curator which of two sources is right, as for the five fields | Two sources often name the same thing otherwise, `http` against `https` or an architect against the workshop. It would be a new class of question before anybody has measured how often the answer matters |
| Merge the makers of two sources into one list | One person under two spellings, or an architect beside the engineer another source credits instead, would read as two makers. Nobody has said that list |
| Leave the last run to write the website | The value would depend on the order of the runs, which no reader and no curator can see |
| Let a pending record give its website to a place readers see | It would show what no curator has read, against ADR-0287 decision 3, for one place on 2026-12-26 |

## Consequences

**Positive:**
- The same accepted readings show the same website and makers, whatever order the runs went in.
- A record that is withdrawn, refused, merged or separated takes its website and makers with it, as it does the other fields.

**Negative / Trade-offs:**
- Two sources that disagree are not pointed out to anybody. A curator who sees the wrong one corrects it on the place.
- A website held on a part's record is refreshed only through the record in a kind, so it grows old while that record waits, until
  #3650.
- A place whose only record with makers waits for a curator shows none until it is published.

## References

- Related ADRs: ADR-0085 (one item is one reading), ADR-0283 (an order is measured per field), ADR-0287 (shown values), ADR-0312 (the
  address), ADR-0320 (makers held by attribution)
- Issues: #3023, #3549, #3650
