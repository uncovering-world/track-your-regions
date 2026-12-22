# ADR-0286: An area with the site's number and the part's own item is the part's, at any distance

**Date:** 2026-12-22
**Status:** Accepted
**Issue:** [#2823](https://github.com/uncovering-world/track-your-regions/issues/2823)
**Narrows:** [ADR-0242](0242-each-part-of-a-serial-site-holds-its-own-outline-and-the-site-holds-none.md)
decision 2 (which areas are tier 1) and
[ADR-0244](0244-a-small-part-stands-on-its-own-outline-within-500-m-of-its-point.md) decisions 1 and 3
(which parts stand on their outline past 500 m, and which wait for a person)

---

## Context

A part of a serial World Heritage site takes its outline from OpenStreetMap by an order of trust.
Tier 1 is an area two ids name, the component's reference and the part's own Wikidata item, and it
holds at any distance. Every other tier is bounded: an area within 1 km, a point moved 500 m at most.

Some areas carry the **site's** number instead of the component's, beside the part's own item. Way
298800497 is the church of the Archangel Michael in Binarowa, tagged `ref:whc=1053` and the
church's item, 907 m from the point the list gives it. ADR-0244 held it for a person, and left open
whether such an area is as good as tier 1's.

Two mappers' facts agree there as they do in tier 1: this is part of site 1053, and it is this church.
Measured on the development catalogue on 2026-12-22, every such area over 500 m from its part is the
object the part is named for. The list's point is what is off, save for Avdat's: the list names that
part *The route, including Avdat* and puts its point on the route, while its item and the place are the
city.

| Part | From the list's point |
|---|---|
| Avdat (1107-001) | 32.5 km |
| Rice terraces of Mayoyao (722-003) | 25.6 km |
| St Leonard's, Lipnica Murowana (1053-005) | 21.6 km |
| Wooden church in Plopiș (904-005) | 12.5 km |
| Rice terraces of Bangaan (722-002) | 11.4 km |
| Rice terraces of Nagacadan (722-004) | 10.5 km |
| Church in Haczów (1053-004) | 3.4 km |
| Wooden church in Budești (904-002) | 2.7 km |
| All Saints, Blizne (1053-002) | 1.9 km |
| Gomboshegyi cellars (1063-005) | 1.7 km |
| Zakimi castle (972-004) | 1.6 km |
| Wooden church in Șurdești (904-008) | 1.2 km |
| Church in Sękowa (1053-006) | 1.0 km |
| Rákóczi cellar (1063-003), Binarowa (1053-001) | 0.9 km |

Trusting the list's point also draws a part on ground that is not its own. The list's point of the
Bangaan terraces lies on Mayoyao's, and Mayoyao's on Nagacadan's. Tier 3 gives a polygon of the site
to the part whose pin it holds, so each was drawn on its neighbour's, while its own terraces carried
its item and the site's number.

## Decision

**1. Tier 1 takes a second area: one tagged with the site's number that carries the part's own
item.** The number is read as tier 3 reads it, `ref:whc=1053` or `1053rev`. It holds at any distance,
and the part's point follows it as it follows the first (`part_stands_at()`). The outline's tag says
both ids, `ref:whc=1053 wikidata=Q11747061`, which is how a stored outline is known to be tier 1's.

**2. Areas of the same item beside it are joined with it.** An area carrying that item, no
administrative or cadastral boundary, that holds no other part's pin and lies within 100 m of the area
of decision 1 (`PART_PIECE_REACH_M`, the distance within which tier 3 takes a piece for the part's) is
part of the outline. Three parts would shrink without it:

- Avdat, from its national park (207 ha), which carries the item alone, to the ruins inside it (21 ha);
- the saltworks of Salins-les-Bains, from 1.50 ha to the museum building, 0.26 ha;
- the Lutherhaus in Wittenberg, which would lose the Augusteum. The two stand 36 m apart, so areas that
  touch are not enough.

**3. An item two parts of one site carry names neither.** Six parcels of the Rainforests of the
Atsinanana carry the item of Masoala's national park. Were the park tagged with the site's number, it
would still be no single parcel's by this rule.

**4. An area that holds another part's pin stays with a person,** unless that part stands on a smaller
outline of its own inside it, as at every tier. The check `part-outline-held` names such an area as
`several` at any distance once two ids name the part, by its reference or by the site's number.

Numbers of an extension (`203bis`) are read by no tier, and are not part of this decision.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Leave the cases to a curator (ADR-0244 decision 3) | Every one has the same answer, and until it is given a traveller is sent 21.6 km from the church. |
| Bound the distance | Nothing in the measurement gives a bound: the right matches run from 0.9 to 32.5 km. |
| Take the area alone, joining nothing | Avdat, Salins-les-Bains and the Lutherhaus lose ground a traveller walks. |
| Join only areas that touch it | The Augusteum stands across the yard. |
| Join every area of the item, however far | An area carrying the Vimy memorial's item lies 5,792 km from the memorial. |

## Consequences

Measured by the build's own code on a copy of the development catalogue's serial sites, 2026-12-22:

- 236 parts of 57 sites are newly named by two ids. Most keep the ground they had.
- 12 parts gain an outline of their own, none loses one, and 14 change theirs. Bangaan and Mayoyao
  go to their own terraces. The Castle Church loses Wittenberg's palace, and the Pierrepont national
  cemetery the German one beside it: both carry other items.
- An outline is the whole object rather than the polygons nearest the pin, so Hattusa grows from 43 to
  60 ha and Pergamon from 72 to 91.
- The Yser Tower gains the tower that stands today beside the ruin of the first, 95 m away.
- 12 parts move over 500 m, and five more when their kind's next run writes them: Avdat (33.2 km),
  Takht-i-Bahi (3.9 km), Budești, Șurdești and Binarowa. None changes country. Five come to stand in
  the district that bears their name or holds their village: Lipnica Murowana, Plopiș's Șișești,
  Bangaan, Nagacadan and Mayoyao.
- Two parts whose list points each lie on the other's area are not untangled: each area holds the
  other's pin, so decision 4 stops both, and tier 3 may still draw one on the wrong ground. None is so
  today. Bangaan, Mayoyao and Nagacadan stand in a chain, which one build unwinds.
- A wrong match needs an area tagged with the right site and the part's item that is not the part.
  A curator's corrected point still stands over it.

## References

- ADR-0242, ADR-0243, ADR-0244; #2652, #2816.
- `backend/src/services/sync/osm/partOutlines.ts` (tier 1), `db/init/08-ground.sql`
  (`part_own_outline()`, `part_stands_at()`), `docs/tech/experiences.md` § A serial site's parts' outlines.
