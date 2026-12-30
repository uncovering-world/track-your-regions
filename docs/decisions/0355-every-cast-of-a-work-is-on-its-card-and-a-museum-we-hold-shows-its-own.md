# ADR-0355: Every cast of a work is on its card, and one at a museum we hold is that museum's work

**Date:** 2026-12-30
**Status:** Accepted
**Issue:** [#2870](https://github.com/uncovering-world/track-your-regions/issues/2870)
**Narrows:** [ADR-0145](0145-an-edition-is-one-place-with-a-point-at-every-cast.md) decision 2(b), for an item naming its group as the work
it is an edition of (P629) or the series it is in (P179)

---

## Context

*The Burghers of Calais* has four casts on Wikidata with a coordinate, and its card listed three: Calais, London and Stanford. The fourth
stands in the sculpture garden of the Norton Simon Museum in Pasadena. By the call recorded on PR #2082 a museum keeps the casts it holds,
so the run handed that cast to the museum. The catalogue does not hold the museum, and the cast was on no card at all. The cast at the
Musée Rodin, which the catalogue does hold, was a work of the museum and was not named on the card of the Burghers either.

*The Thinker* was shown nowhere outdoors. The two casts the run read stand in museums. The one on a square in Buenos Aires names its group
only as the work it is an edition of (P629), and the one on a grave in Laeken only as the series it is in (P179); the readers followed
neither. Over every group of casts on Wikidata, read live on 2026-12-30, items of five groups use the two links. They add three casts with a
coordinate, all of *The Thinker*: Buenos Aires, Laeken and Pasadena.

## Decision

1. **Every cast is an object of its own, and the work's card lists every one**, whether it stands in a square or in a museum. The
   maintainer chose this on 2026-12-30, in place of the call on PR #2082.
2. **A cast at a museum the catalogue offers is that museum's work.** It has no pin of its own. The work's card names the museum and opens
   it, and the museum's work says that it is one of the casts and where the others stand. Both are read from the museum's works, which
   carry the group's item, so the link is stored once.
3. **A cast at a museum the catalogue does not offer has a pin of its own**, which names the museum. A cast is held only by a place some
   kind offers a reader.
4. **When the museum joins, the cast becomes its work** and gives up its pin. It stays on the work's card, and a visit marked on the cast is
   kept as a sight of the museum's work.
5. **A run never adds the museum.** One cast does not make a museum worth a pin of its own. A curator can add it from the cast in one go.
6. **An item names its group as a cast by P629 or P179 too**, under ADR-0155's condition for P144: one of its creators is one of the
   group's.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| List only the casts outdoors, and a museum's cast at the museum alone | A traveller at the card of the Burghers is not told of the cast in Pasadena, nor of the one at the Musée Rodin, the sculptor's own museum. |
| An exception for casts that stand outdoors on a museum's grounds | It needs a reading of "outdoors" that Wikidata seldom states, and it still leaves the casts indoors off the card. |
| Add the museum by the run | Some twenty museums and squares hold a *Thinker*. Each would be a place of the catalogue on the strength of one cast. |
| Accept P629 and P179 from any item | A replica of *The Thinker* in Saint-Paul-de-Vence names it by P179 and names no creator. |

## Consequences

- A cast moves from a pin to a museum's work on the day its museum joins, as #1444 already accepts for a work on a museum's grounds.
- The local Wikidata copy keeps the group that a cast names by P629 or P179, and derives both links. A copy built before answers as it did,
  and the admin panel asks for a rebuild.
- A study of one figure, *Jean d'Aire* or *Pierre de Wiessant*, names the Burghers by P179 with Rodin as its creator. None has a coordinate
  today, which alone keeps it from being read as a cast (ADR-0145 decision 2). One that gains a coordinate would be listed.

## References

- [ADR-0102](0102-a-work-one-kind-refuses-as-held-by-a-place-is-handed-to-the-kind-that-holds-it.md) and its hand-over, [ADR-0155](0155-a-work-based-on-a-group-of-casts-is-its-cast-only-by-the-groups-creator.md)
- #2081, #2869, built to this decision with #2870
