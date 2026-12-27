# ADR-0268: A curator can publish a missing place in a group from the series check

**Date:** 2026-12-18
**Status:** Draft

## Context

The series check read seven buildings for Moscow's Seven Sisters on 2026-12-18.
Four were catalogue places. Wikidata classifies the two hotels as hotels and the
Kudrinskaya Square Building as a revenue house. A curator could confirm four
buildings but could neither see the other three by name nor add them in that step.

## Decision

1. The check keeps the evidence for every part on the question. The queue
   summary stays small. A curator can read the complete snapshot before deciding.
   A missing part needs a name, a point on Earth, a free item and authority at
   that point. Nothing typed by the curator supplies these facts.
2. Confirmation approves the selected arrivals and publishes them in the group
   in one transaction. Each new place gets an identifying verdict for its Wikidata
   item (ADR-0143) and the usual curator record in its whole (ADR-0198). Only a
   source admitting it independently can give it a kind. Leaving an item unticked
   makes no decision about a later claim by a source.
3. Taking the answer back removes the links the answer still owns and releases
   its shape pin (ADR-0250). The places, identifiers and visits survive. A later
   import can find the same place. Neither the selection nor the number of items
   certifies completeness (ADR-0246, ADR-0259).
4. The new place shows what its Wikidata item states: the picture with its credit,
   the description, the article, the website and the date it was built. The runs of
   the place kinds read it from the local copy of Wikidata and follow its changes,
   as a World Heritage part follows its item. A curator's own values stay. An
   end the item states is shown as the end of the place's use, and only a curator
   marks the place gone. The
   place takes no kind by this, and a source that later records it decides instead.

## Alternatives Considered

- Admitting every building to Skyscrapers would let a group override the kind's
  rule. A relation alone would give a motorway interchange the kind of its road.
- Creating the places again on each confirmation would lose the connection to
  earlier visits and risk giving one item two identities.
- Waiting for the empty-group check (#2133) would miss groups with any known part.

## Consequences

The question stores more evidence. A card fetches it on demand. Questions from
before this decision keep their catalogue choices until the next check refreshes
them. A stale selection needs a new review. A place left without a kind or a
whole after take-back can still have a visit.

## References

- #2126, #2133, #3157
- ADR-0218 decisions 3 and 12, ADR-0250
