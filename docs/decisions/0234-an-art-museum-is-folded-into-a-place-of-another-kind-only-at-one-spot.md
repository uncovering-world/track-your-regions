# ADR-0234: An art museum is folded into a place of another kind only at one spot

**Date:** 2026-12-03
**Status:** Accepted
**Issue:** [#2754](https://github.com/uncovering-world/track-your-regions/issues/2754), queue #2458
**Built by:** #2754

---

## Context

The works kinds (Art Museums, Places of worship, Archaeology) fold a venue into the place it
stands in (`foldVenues` in `museum/venueGraph.ts`, `computeFolds` in `museum/venueFolds.ts`). A
container that is `part of` (`P361`) the venue's whole and holds works of its own is the ticket.
A **door**, which is what a venue is located in (`P276`) or part of and would pass the venue test,
is the ticket when it is the better-known name (#781). Both reach `CONTAINER_RADIUS_M`, 250 m. No
ADR holds these rules. `docs/tech/experiences.md` § Art Museums describes them, and
[ADR-0170](0170-a-collection-with-a-museum-class-is-the-museum-and-a-network-stands-for-the-house-at-its-coordinate.md)
lists one of their outcomes among its consequences: *The Tribuna of the Uffizi*, "which hangs
in the King's Gallery there", lands at Buckingham Palace.

The King's Gallery (Q1434767, formerly the Queen's Gallery) is a visit of its own. It has its own
entrance on Buckingham Palace Road and its own ticket, and it is open most of the year, while the
palace's State Rooms open only in summer. Wikidata types it an art museum, 11 sitelinks, located
in Buckingham Palace (Q42182): a royal palace and historic house museum, 93 sitelinks, 136 m
away. On origin/main at 8934f4f8c, with the historic house museum read as a museum class again
(#2746), the gallery folds through its door into the palace. Before that it folded into the Royal
Collection by the container rule. The maintainer decided on 2026-12-03 that the gallery stands
apart, by a simple rule where one keeps it apart without splitting what is one visit, and by a
curator's hand only if none does.

Distance alone does not tell the gallery apart. The Pinacoteca Vaticana folds into the Vatican
Museums from 157 m, and the Musée de l'Histoire de France into the Palace of Versailles from
129 m, each on one ticket. What differs is the kind of place on each side. The Vatican Museums
are an art museum, the outer place of the Pinacoteca. Buckingham Palace is a palace with a
gallery beside it.

## Decision

1. **An art museum reaches a place Wikidata does not type an art museum only at one spot.** Where
   the venue carries a class of `ART_CLASSES` (`museum/artTest.ts`) and the container or door
   does not, as with a palace, a castle or a church, both rules reach `SAME_SPOT_M` (40 m), the
   distance at which two records are one place, instead of `CONTAINER_RADIUS_M`. Everywhere else
   the reach stays 250 m. `reachOf` in `venueFolds.ts` decides it, from
   `FoldCandidate.artMuseum`, which `foldVenues` reads off the venue graph's classes. A row that
   follows its same-spot twin through a door or into a container follows it only to an end it
   reaches itself (`takesAlong`), so a second record of the King's Gallery typed a plain museum
   does not carry the gallery to the palace. The merge of two records at one spot and the fame
   guard of the door are unchanged.
2. **The rule is the works kinds' one fold.** All three kinds fold through `foldVenues`, so it
   holds for each, and in each it bites only on a venue typed an art museum.

## Alternatives Considered

Each candidate was measured on the development subset (dump of 2026-11-23), read-only, by
running each kind's own `collectWorks` on origin/main and folding its placements once per
candidate. Today the three kinds fold 41 venues between them: 20 in Art Museums, 13 in Places of
worship and 8 in Archaeology.

| Option | Why rejected |
|--------|-------------|
| An art museum is not folded into a palace, a castle or a historic house museum that is no art museum | It separates the King's Gallery and also the Galleria Regionale della Sicilia from Palazzo Abatellis, at 0 m. That is one visit, and the pin would lose the palace's name, the better-known one. |
| An art museum is not folded into anything that is no art museum, at any distance | It also takes the Brancacci Chapel out of Santa Maria del Carmine in Places of worship, at 7 m. |
| Nothing folds into a holding (`art collection`) | It separates the King's Gallery today, but only because Wikidata also types the palace an art collection. One edit there folds the gallery again. |
| A venue that names its location folds only into that location | It keeps the King's Gallery folded, since its location is the palace. It separates the Gregorian Etruscan Museum from the Vatican Museums, the Antikensammlung from the Pergamon Museum, the Basilica of Our Lady of Guadalupe from its monastery and the Pinacoteca Querini Stampalia from its foundation. |
| Nothing folds into a historic house museum | It also separates the Pinacoteca Querini Stampalia from the Fondazione Querini Stampalia, at 16 m. |
| A curator keeps the gallery apart by hand | A fold is decided before anything is written, so a folded venue has no place, no record and no membership. The separation of [ADR-0144](0144-a-curator-separates-one-kinds-membership-into-a-place-of-its-own.md) moves an existing membership, and the identifier registry keeps places apart that a run would join. Neither reaches a venue that never arrives. A curator's hand would need a new word that the fold reads, kept per venue pair. |

## Consequences

**Positive:**

- On the development subset, read-only, the rule separates one pair in the three kinds: the
  King's Gallery from Buckingham Palace (136 m, door). The other 40 folds stay. Among them are the
  Galleria Palatina in Palazzo Pitti (5 m), the Galleria Regionale della Sicilia in Palazzo
  Abatellis (0 m), the Vatican Museums' four museums (46 to 157 m) and the Musée de l'Histoire de
  France in Versailles (129 m).
- Every other pair the rule would keep apart on the subset, if both sides were venues, stands
  apart on the ground already. These are the Gemäldegalerie and the Kupferstichkabinett beside the
  Staatliche Museen zu Berlin, an organisation that is no door anyway, and the Museum Boijmans Van
  Beuningen beside its garden pavilion and the Museumpark.

**Negative / Trade-offs:**

- **An art museum inside a building of another kind is folded only when Wikidata puts the two at
  one spot.** Where the building's coordinate sits on another wing more than 40 m off, the
  gallery keeps its own pin. The Hans Erni Museum, 122 m from the Swiss Museum of Transport's
  point and inside its grounds, would stand apart if it received a work. Today it receives none.
- **The King's Gallery does not arrive today, and *The Tribuna of the Uffizi* leaves the
  catalogue.** Buckingham Palace arrives for *The Music Lesson* (25 editions), and the Tribuna (14
  editions) was listed there only because the gallery folded into the palace. On its own the
  gallery holds no work at the line of 22 editions, and the readership door
  ([ADR-0162](0162-art-museums-open-the-readership-door-at-the-tiers-12th-percentile.md)), which
  opened for 398 works on the subset at a bar of 43,122 views, does not open for the Tribuna.
  Art Museums' whole pipeline run read-only on the subset, main against this rule, gives 175
  museums on both. The one difference is the Tribuna, which is no longer on the palace's card.
  The gallery arrives once a work it holds clears the line or the door.

## References

- Related ADRs: ADR-0162, ADR-0170, ADR-0144
- Related docs: `docs/tech/experiences.md` § Art Museums
- Issues: #781, #2746, #2754
