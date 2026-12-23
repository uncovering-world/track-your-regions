# ADR-0298: A part's number is not believed where the site's own list contradicts it

**Date:** 2026-12-23
**Status:** Accepted — decisions 4 (the kind's record) and 5 narrowed by [ADR-0301](0301-an-item-held-by-number-that-is-another-place-is-refused-on-jevs-reading.md)

---

## Context

A part of a serial World Heritage site takes the Wikidata item that states the part's number
(P757), and with it a picture, a subtitle and an article (#1269, #1270). ADR-0088 decision 1 takes
such a number as identity at every rank but deprecated.

On Wikidata some sites are numbered after another list than UNESCO's. In the Cornwall and West
Devon Mining Landscape every number from 1215-004 on is shifted: Trewavas is 1215-004 on the List,
and the item that states 1215-004 is the Wendron Mining District, which is 1215-005. A traveller who
opened Trewavas read about another district, and Portreath Harbour showed a photograph of the River
Tamar, some 80 km away.

The site's own list shows the mistake: another of its lines is named like the item and stands
nearer to it. Measured on 2026-12-23 on the development catalogue and its Wikidata subset: 6,612
lines, 4,028 of them holding an item that states the line's own number.

## Decision

**1. A number is contradicted where one other line of the same site both answers clearly better to
the item's name and stands nearer to the item's point.** *Clearly better* is a share of common
words higher by at least 0.25, and at least 0.3 in all, compared as the run compares a site's name
with an item's label (`nameMatch`).

**2. One contradicted number puts the site's other numbers in doubt.** In such a site an item is
not believed where any other line stands nearer to its point, or answers better to its name. An
item that states no point, or no label, is not judged by it.

**3. The answer is per line of the list, not per number.** The List gives eight numbers to two lines
or more. 1448rev-002 is both Mongol Daguur and the Daursky reserve, and its item is right for the
second only. Two such lines are told apart by their position in the list, which their records hold.

**4. A number that is not believed gives no item, and what it gave before is taken back:** the
item, where the part's record holds exactly that one, and the picture with its credit, the subtitle,
the article and the record's readings that came with it (ADR-0287). An item or a field a curator or
the catalogue claimed stays. A part that holds a kind keeps what its kind brought, and the kind's
record itself: a record that joined the part by the wrong item is not settled here.

**5. The component finder never offers a part the one item that states its number.** That item is the
run's to give, and a part the run left without it does not believe the number. Where several items
state the number the run chooses none, and they stay candidates. A curator can still name any item
by hand.

This narrows ADR-0088 decision 1 and the rule of #1269 for a site's parts. A site's own number is
read as before. The run's log names each number that was not believed. Nothing is remembered against
an item: once Wikidata corrects a number, the next run gives the part its item.

Over the 6,612 lines the rule releases 26 parts in 7 sites. Each was read by eye, and each held
another object's item:

| Site | Contradicted or in doubt |
|---|---|
| Cornwall and West Devon Mining Landscape | 1215-004 to 1215-010 |
| Western Tien-Shan | 1490-003 to 1490-007, 1490-011 |
| Historic Monuments and Sites in Kaesong | 1278rev-002, -005, -006, -007, -008 |
| Landscapes of Dauria | 1448rev-002 (Mongol Daguur), -003, -004 |
| Domus de Janas | 1730-004, -007, -014 |
| Khajuraho Group of Monuments | 240-009 |
| Dutch Water Defence Lines | 759bis-006 |

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Refuse an item that stands far from its line | About 580 parts stand over 1 km from their item, and most are the right object with a rough point: a nature reserve, or Khor Rori, whose line the List places a degree of longitude away. |
| Ask the second test of every site | It would release 450 of the 4,028 items, most of them right. |
| Hold back every number of a site with one contradicted | Nothing speaks against 24 of the 50 numbered parts of the 7 sites, and they would lose their picture. |
| Leave it to curators, on the part's own card | It works for one part. A reader meets the wrong picture until somebody notices, and the run would give the same wrong item to the next site numbered so. |
| Correct the numbers on Wikidata and wait | Worth doing, and it repairs the part by itself. The catalogue still needs to be right meanwhile. |
| Give the part the item another line's number names | A guess from the same shifted numbering. The finder and a curator look for the item instead. |

## Consequences

**Positive:**
- No part shows another part's picture, subtitle or article where the site's list tells the two apart.
- The released parts are searched by the finder as any part without an item is.

**Negative / Trade-offs:**
- Two wrong numbers are not caught, since nothing in their sites contradicts them: 1660-004
  Trelleborg and 535-002 St. Wiperti. Their items are no part of the site, and telling that takes
  evidence from outside its list (#1944).
- A released part shows its site's picture until a right item is found.
- A site stays in doubt while one of its numbers is wrong on Wikidata, so a right number there needs
  its line to be the nearest and the best named.
- Two of the 26 hold a kind's record that joined them by the wrong item: Archaeology's Su Crucifissu
  Mannu on Roccia dell'Elefante, and its Tomb of King Wanggon on the Mausoleum of King Kongmin. Both
  parts lose the item and still show what Archaeology's record brought (#1944).

## References

- Related ADRs: ADR-0088 (decision 1 narrowed), ADR-0141 and ADR-0264 (what the catalogue accepts
  itself), ADR-0156 (a part's own fields), ADR-0287 (what a record reports and what is accepted)
- Related docs: `docs/tech/experiences.md` § UNESCO, § Component items
- Issue: #1944
