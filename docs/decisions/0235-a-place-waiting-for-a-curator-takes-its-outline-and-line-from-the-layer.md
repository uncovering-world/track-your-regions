# ADR-0235: A place waiting for a curator takes its outline and its line from the layer

**Date:** 2026-12-03
**Status:** Accepted — decision 2 narrowed by [ADR-0236](0236-a-refused-record-keeps-its-outline-while-another-kind-admits-its-place.md): a refused record keeps its outline or line while another kind admits its place
**Built by:** #2753
**Narrows:** [ADR-0212](0212-the-openstreetmap-layer-keeps-whole-the-objects-of-a-bridges-item-and-its-line-places-it.md)
decisions 1 and 3 (which places the layer keeps a bridge's objects whole for, and which keep a
line)

---

## Context

The OpenStreetMap layer gives a place its outline or its line after each build: a World Heritage
site's from the areas tagged with its number, a square's from the areas carrying its item
(ADR-0232 decision 2, ADR-0233), a bridge's, a tunnel's or a dam's from the ways that carry its
item (ADR-0212). The layer keeps the objects of a square's and a bridge's item whole only for the
records their kind offers, and reads the outlines and lines of those records only.

ADR-0212 decision 1 left the arrivals waiting for a curator out ("its line comes with the first
build after it is passed") and rejected the alternative "Include arrivals waiting for a curator"
for two reasons: their objects would grow the layer for places no reader is shown, and a pending
place's regions are curators' only. The squares' outlines followed the same scope.

A curator who judges a waiting square judges it on its card, whose map shows a pin. Place
Bellecour in Lyon arrives from Squares & streets with its area drawn in OpenStreetMap (way
4161405, about 5 ha); Grand Army Plaza in Brooklyn (way 23113657) and Ba Đình Square in Hanoi (way
1162603502) the same. Whether a square is a square a traveller walks, or a traffic circle, a car
park or a name on a junction, shows on the ground and not in a coordinate. The same holds for a
bridge, a dam or a tunnel, whose line says what it spans.

Measured on the development catalogue after layer build 82 (2026-12-03):

- Squares & streets offers 187 squares, 172 of them outlined; 651 squares wait for a curator, none
  outlined. 304 of those already have an area in the layer that carries their item or is drawn as
  their line, so the next read outlines them.
- Bridges & engineering marvels offers 233 places, 195 of them lined; 1,110 wait for a curator. 53
  of those already have objects whole in the layer, and 821 have an object that draws the structure
  within 5 km of their point, kept as a point today.
- The items kept whole for a line grow from 233 to 1,343, and the objects carrying them from 761
  to 3,327; the squares' items from 187 to 838, and their objects from 642 to 2,138, 1,075 of the
  1,496 added ones already whole for another rule. The layer's rows do not change: the objects are
  in it already, as points.

## Decision

**A record its kind admits takes its outline or its line from the layer whether or not a curator
has passed it. A refused record takes none.**

1. The layer keeps whole the objects carrying the item of every record that Bridges & engineering
   marvels or Squares & streets admits, passed or waiting (`membershipAdmittedInKindSql`,
   `db/membership.ts`), and reads their lines and outlines after each swap, as it reads an
   offered record's. A World Heritage site's outline, read by its number, follows the same scope.
2. A refused record, by its kind's rule or by a curator's no (which is written as a refusal),
   takes none, and a record refused after it was read loses its outline or line on the next
   read, unless the place shows it under a curator's claim (ADR-0146 decision 4).
3. A waiting place is placed by its outline or line like any other (ADR-0212 decision 4,
   ADR-0207). Every visitor's read already asks the place's membership whether it is offered, so
   a place that waits in every kind reaches no visitor, nor its outline, line or regions; the
   curator sees them.
4. The layer's digest (`layerRules.ts`) holds the statements that choose these records, so the
   copy card asks for an update when they change.
5. **An outline or a line is a claim about the ground, not about admission.** A place a visitor
   sees through one kind shows the outline or line its waiting record in another kind holds, where
   `shown_view()` (`db/init/08-ground.sql`) picks that record's view by its source's rank and no
   curator's claim or choice holds another. Admission decides whether a place is offered in a
   kind, not what the place is on the ground, and the place's shape already follows every record
   it holds, waiting or not (`default_shape()`). The Forth Bridge is the case: a World Heritage
   site offered to visitors and a bridge of Bridges & engineering marvels. Were its bridge record
   waiting, the deck's 2.5 km line read for it would still be the line the site shows, which is
   what a traveller crossing the Firth of Forth stands on. #2759 takes the same view of an
   Archaeology outline: the Temple of Peace in Rome, shown in Places of worship, is to keep its
   outline though Archaeology refuses its record. ADR-0212's reason for leaving waiting places
   out, that a pending place's regions are curators' only, is about a place no visitor sees, which
   a place offered in another kind is not.

This narrows ADR-0212 decision 1 ("An arrival waiting for a curator is not among them") and
decision 3 ("a place … that the kind no longer offers, keeps no line": it keeps none once the kind
refuses it). The rest of ADR-0212 stands.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep the scope to offered records (ADR-0212 as written) | The curator decides on a pin, and learns what the place is on the ground only after letting it in. The maintainer ruled on 2026-12-03 that the curator's judgement is worth the layer's growth. |
| Read a waiting place's outline live from Overpass when its card opens | A second door per card with its own outages, and the card could not say which layer the outline came from; the layer already holds every object carrying the item. |
| Outline the waiting squares but not the waiting bridges | The same reason holds for both: a bridge's line says what it spans, and a dam's which valley it closes. One rule is simpler to state and to check. |
| Include refused records too | A refused record is out of its kind; nobody is asked about it on a card that needs its ground, and its objects would grow the layer for nothing. |

## Consequences

**Positive:**

- The curator sees a waiting square's surface on its card's map, with the "© OpenStreetMap
  contributors" credit under it (ADR-0059 decision 3): 304 squares at the next read, about 510 to
  600 after the next build keeps their objects whole. An outline takes a square's coordinate
  (ADR-0218 decision 6), so the card says where the place stands by its pin, and keeps its map.
- A waiting bridge, tunnel or dam holds its line and is placed by it before a curator passes it:
  53 at the next read, about 820 after the next build. A curator who passes one no longer waits a
  build for its line.

**Negative / Trade-offs:**

- The objects kept whole for lines grow from 761 to 3,327 and for squares from 642 to 2,138.
  ADR-0212 measured 687 such objects at 0.5 MB of geometry over a 12 GB layer; the growth is a few
  megabytes.
- Reading the lines over 1,343 records instead of 233 let the planner merge them with the whole
  item index (18 s); the statement hands the items to the index as one array (57 ms).
- A waiting place's regions now come from its outline or line, as an offered one's do. They were
  already written from its point, and every visitor's read asks the membership first, so nothing
  new is shown of a place that waits in every kind; `experience_regions.listing` alone still never
  decides what a visitor sees. A place offered in another kind may show its waiting record's
  outline or line, and be placed by it, before a curator passes that record (decision 5).
- The drawing of a line on a map is still #1969's: a waiting bridge holds its line, and no card
  draws it yet.

## Amendment

Amended on 2026-12-03, before the pull request that accepts it landed (#2757): decision 5 was
added and decision 3 narrowed to a place that waits in every kind. The review of #2757 asked
whether a waiting record's view may become the shown outline of a place visitors see through
another kind; the maintainer's coordinator ruled that it may, for the reason decision 5 gives, as
was ruled the same day for a refused record's outline (#2759).

## References

- Related ADRs: ADR-0212 (decisions 1 and 3 narrowed), ADR-0232 decision 2, ADR-0233, ADR-0146,
  ADR-0059 decision 3, ADR-0025
- Related docs: `docs/tech/dumps.md` § The OpenStreetMap layer, `docs/tech/experiences.md`
  (**A place waiting for a curator is outlined and lined too**)
- Issue: #2753, queue #2458 (the maintainer's ruling of 2026-12-03)
