# ADR-0287: A place's shown value follows the field's order of sources, over views that are accepted

**Date:** 2026-12-22
**Status:** Accepted — decision 3 is read with [ADR-0037](0037-a-part-field-readers-see-is-held-like-the-objects.md) decision 1: on a place no reader is shown yet, a record that waits for a curator counts. Extended with a sixth field, the address, by [ADR-0312](0312-a-places-address-is-one-line-shown-as-the-order-of-its-sources-gives-it.md), and with the website and the makers by [ADR-0329](0329-the-website-and-the-makers-follow-the-order-of-the-sources-and-ask-nobody-which-is-right.md)
**Issue:** [#3350](https://github.com/uncovering-world/track-your-regions/issues/3350)
**Built on:** [ADR-0283](0283-the-target-models-ideas-are-taken-where-one-thing-has-several-writers-and-its-storage-is-not.md) decision 2.2
**Narrows:** [ADR-0084](0084-a-place-belongs-to-no-source-and-no-kind.md) decision 4

---

## Context

A place's name, subtitle, picture, coordinate and Wikipedia article may be reported by several sources. Each source's record keeps what
it last reported (`reported_*`). Where two sources differ, the place keeps the value it held first, so a traveller sees a name or a point
because of the order the runs went in.

ADR-0283 asked for an order of the sources, one per field, set by a measurement. The development catalogue on 2026-12-22 gives them.
Only the World Heritage list and Wikidata differ there: kinds that read one Wikidata item agree on every field of all 708 pairs.

- **Names:** 562 of the 737 places both report. 542 show the list's. On a site it is the official name a traveller meets on the ground. On
  a part of a site it is a line of a register: "Théâtre antique" for the Roman Theatre of Orange, "Rotunda" for the Arch of Galerius and
  Rotunda, "Pashupati" for the Pashupatinath Temple. Of 48 such pairs read, Wikidata's name is the better one in about 20 and the list's
  in about 3; the rest serve equally.
- **Pictures:** 2. **Subtitles and articles:** none.
- **Coordinates:** 384 lie more than 50 m apart. The witness for which is right is an OpenStreetMap outline found by UNESCO's own number,
  so that it does not lean towards Wikidata. A point within 50 m of the outline is on the site:

| The two points are | places | the list's on the site | Wikidata's on the site |
|---|---|---|---|
| under 250 m apart | 332 | 305 | 322 |
| 250 m to 1 km | 69 | 34 | 61 |
| 1 to 3 km | 42 | 13 | 37 |
| 3 to 10 km | 9 | 6 | 5 |
| over 10 km | 3 | 2 | 2 |

An order alone is not enough. Nine sources are gated: on a place readers see, a changed value waits for a curator, and `reported_*`
already holds it. A value derived from `reported_*` would show what nobody accepted. A run that applied the order as it writes would
still depend on arrival, because a gated source's better value is held or not by whether the place was published when it came.

## Decision

1. **A record keeps two readings of each of the five fields:** what its source last reported, and what of that is accepted. A
   picture's credit goes with the picture. A serial site's component gives its place a subtitle, a picture and an article from its own
   Wikidata item, and no record kept them: the component's record keeps them the same way.
2. **A reading is accepted** when the run that brings it is not held at the gate, or when a curator accepts it. A held one leaves the
   accepted reading as it was. Records of one place under one Wikidata item read one thing (ADR-0085), so an accepted reading is
   accepted on all of them.
3. **The shown value is derived from the accepted readings**, by the first of these that gives one:
   1. the curator's own value, where the field is claimed;
   2. the source a curator chose for the field;
   3. the field's order of sources;
   4. the older record.

   Only sources that still list the place, in a kind that admits it and shows it to readers, count: an arrival nobody has read does not. An empty reading gives way to one with a value. A place no
   source stands behind any more keeps what it shows.
4. **The orders:**

   | Field | First | Then |
   |---|---|---|
   | name of a part of a World Heritage site | the kinds that hold the part, by their display order | the list's line |
   | any other name; subtitle; article | the World Heritage list | the other sources, by their display order |
   | picture | the other sources, by their display order | the World Heritage list |
   | coordinate | Wikidata, up to 3 km from the list's point | the World Heritage list |

   Beyond 3 km the two are likely to mean different things, and neither is right more often. The list's stays: Trelleborg in Denmark
   carries the item of the Trelleborg in Sweden, 119 km away.
   Which picture of an item's several a source reports is still ADR-0130's rule: the one accepted before, while the item carries it.
5. **A curator is asked as before** where sources differ, and an answer stands as before. The order decides only what is shown until then.
   Once the shown value is derived (decision 7), a gated source's new reading waits only where accepting it would change what the place
   shows. One that would not is accepted at once.
6. **What holds no coordinate of its own is untouched:** an anchor (ADR-0095), a place shown by its parts or by its own outline or line
   (ADR-0218), a part standing on its outline (ADR-0244), and a part in no kind, which is named and placed by its site's line (ADR-0198).
7. **The derivation has one owner, in the database,** as the shown outline has (`shown_view()`, ADR-0232). No run, merge or curator's
   act writes a shown value of these fields beside it, except a claimed one.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Apply the order in the run, with no accepted reading stored | The result still depends on arrival under the gate. The list first and Archaeology's better point second: the point is held and the list's stays. The other way round, Archaeology's stays |
| Derive from what each source last reported | Shows a held value before anyone accepted it |
| One order for every field | The list is the better source of a name and the worse source of a point |
| Wikidata's coordinate at any distance | Beyond 3 km it is right no more often than the list's, and its errors put a place in another country |
| Compute the shown value on every read | The five fields are read by lists, search and the tiles; the outline already keeps a derived copy |

## Consequences

**Positive:**
- The same sources give the same place, whatever day each was loaded.
- A new regional source changes what is shown by its place in the order.
- A run no longer writes a record altered to look like what the place holds.

**Negative / Trade-offs:**
- Five fields and a credit are stored twice on each record, and a run writes the second copy.
- About 400 parts of World Heritage sites that are also in a kind change their name to the kind's, which a curator can turn back.
- About 80 places without an outline take Wikidata's point, 15 of them by 1 to 3 km. 21 keep a point of the list's more than 3 km from Wikidata's, and some of those are
  wrong: the Mogao Caves stand 10.7 km off. The question to the curator is what corrects them.
- The coordinate beyond 3 km rests on 12 places.

## References

- Related ADRs: ADR-0084 (a place belongs to no source), ADR-0085 (one item, one reading), ADR-0130 and ADR-0204 (which of an item's pictures and coordinates a run reads), ADR-0140 (short moves), ADR-0232 (the shown outline)
- Issues: #3350, #1730
