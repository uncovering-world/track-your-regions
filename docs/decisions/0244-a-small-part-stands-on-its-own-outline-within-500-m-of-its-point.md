# ADR-0244: A small part stands on its own outline within 500 m of its point

**Date:** 2026-12-06
**Status:** Accepted — decisions 1 and 3 narrowed by [ADR-0286](0286-an-area-with-the-sites-number-and-the-parts-own-item-is-the-parts-at-any-distance.md): an area carrying the site's number and the part's own item is tier 1's, so the part stands on it at any distance, Binarowa's church with it
**Narrows:** [ADR-0242](0242-each-part-of-a-serial-site-holds-its-own-outline-and-the-site-holds-none.md)
decision 2 (tier 2, an area tagged with the component's reference) and decision 3 (which parts stand
on their object)

---

## Context

ADR-0242 gives each part of a serial World Heritage site an outline of its own by an order of
trust, and moves a part's point onto its object only where the object carries both the part's
component reference and its own item (tier 1). A part under the hectare that makes a place an
area (ADR-0239) is drawn as a pin, so an outline any other tier gives it is never drawn: the
traveller sees the pin at the list's point, beside the building the outline found.

On the development catalogue (layer build 90, migrations to 292, 2026-12-06), 212 small parts
outlined by tiers 2 to 4 held a pin off their own outline, 14 of them by over 500 m. The objects
are mostly the part and the list's point is what is off, as ADR-0242 found for tier 1: the
Garden of Cultivation in Suzhou is the area carrying its item 465 m from the list's point,
Anak Tomb No. 1 the area carrying its reference 491 m off, and the Church of Our Saviour at
Nereditsa the area carrying its item 985 m from the list's point and 17 m from its Places of
worship record's. One id is still weaker than two. Zisa Palace's reference is copied onto a
university building 277 m from the palace, while the area carrying its item is the palace, 19 m
from the list's point.

Two writers set a part's coordinate since #2821: the site's follower for a part no kind offers
(`followTheirPoints`), and a kind's run for a part it offers (`partNamedGround.ts`). Tier 1's
point was stated twice, once for each (`part_named_point()`, and the run's own test of its view
within 10 m).

## Decision

**1. A part whose point lies off its own outline stands on it, by one rule both writers read**
(`part_stands_at()`, `db/init/08-ground.sql`). It takes the point the part stands at otherwise,
the list's point or the coordinate a kind's run writes, and for a kind's run the run's own view
too, which a contradicting source may have kept off the place (`sourceView.ts`):

- a point within 10 m of the outline (`LOCATION_UNCHANGED_METERS`) stays where it is, the
  first of the two before the second: a nearer point is no move;
- else the part stands at a point on the surface of the outline's piece nearest those points,
  where the outline is tier 1's, at any distance, as ADR-0242 decision 3 has it, or any other
  tier's within 500 m of one of those points;
- else it keeps its point (decision 3).

A curator's coordinate wins over all of this, as it does over every write of the field. The point
a part takes back once it holds no coordinate is asked the same way (`place_reference_point()`).

**2. The move stands to the gate as tier 1's does.** No source's point moves, and the site's
follower writes a derived coordinate. A kind's run files the move as `named-object`, past the
gate, though it passes 250 m (`SHORT_MOVE_METERS`, ADR-0140) and no division or nearer place is
asked: the object is the part's own outline, which tiers 2 to 5 give only where no other part's
pin is nearer or inside it, and a curator asked about the move could only confirm it.

**3. Farther than 500 m, the part keeps its point and is held for a person.** The check
`part-outline-held` names it as `far`, with the distance, its pin and a point on the outline
(`PART_POINTS_HELD_SQL`). Binarowa's church is one: way 298800497 carries the site's number and
the part's own item, the right church by both, but read by tier 3 under the site's number, 907 m
from the list's point and 592 m from the item's.

**4. Tier 2 takes no area its reference was copied to where the part's item draws one nearer.**
An area tagged with the component's reference is not the part's where an area carrying the part's
own item, one tier 4 could give it (within 1 km, holding no other part's pin), lies apart from it
and nearer the part's pin, as no other part's pin may lie nearer it (ADR-0242 decision 2). An item
area tier 4 could not give leaves the reference area to the part. Zisa Palace then takes the palace by its item (tier 4), not the university
building.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Move a part onto any tier's outline at any distance, as tier 1 | One id is copied onto neighbours (Zisa Palace's reference on a university building; ADR-0242's Slovak churches), and over 500 m nothing the layer holds tells the copy from the part. |
| Bound the move at 250 m, the short move (ADR-0140) | Five Suzhou gardens, Anak Tomb No. 1 and the Islamic Tombs of Quanzhou lie 361 to 491 m from the list's point, each the area carrying its own reference or item. |
| Ask a curator before every move | 136 parts would be asked, each with one answer the object already gives. |
| Keep a list point lying on the object a point on its surface, as tier 1's follower did | It moved 43 parts up to 193 m within their own object for no gain, and the kind's run already kept its own view there; one rule is the point that lies on the object stays. |
| Make an area carrying the site's number and the part's item count as tier 1 | It would stand Binarowa's church on its building at any distance, but it reorders ADR-0242's tiers on a reading of one case; left to an issue. |

## Consequences

- On the development catalogue (layer build 90, migrations to 292, 2026-12-06, before the kind
  runs of migration 293), the rule stands 136 small parts of tiers 2 to 4 on their outline, 24 of
  them by over 250 m, and holds 10 for a person. Decision 4 takes two parts off tier 2: Zisa
  Palace, onto its palace, and the Arch of Galerius and Rotunda, whose list point lies 4 m from the
  arch its item outlines and 134 m from the rotunda its reference tags. Tier 1's list points lying on their object stay
  there: 43 parts no kind offers move back from a point on the object's surface to the list's
  point on the same object, up to 193 m.
- Nereditsa's church, the Vall de Boí churches and Centcelles stand on the point their kind's
  record gives them, which lies on the object, where the place kept the list's point against it.
- The two statements of tier 1's point are one.

## References

- ADR-0140 (a short move), ADR-0218 decision 6, ADR-0239, ADR-0242, ADR-0243; #2652, #2816,
  queue #2458.
- `db/init/08-ground.sql` (`part_own_outline()`, `part_stands_at()`, `place_reference_point()`),
  `backend/src/db/partFieldsWriter.ts` (`partFollowsSql`), `backend/src/services/sync/partNamedGround.ts`,
  `backend/src/services/sync/osm/partOutlines.ts` (`PART_POINTS_HELD_SQL`, tier 2).
