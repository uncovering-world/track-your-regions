# ADR-0253: A cast group is found by its work's item

**Date:** 2026-12-13
**Status:** Accepted — by the session that owns queue #2458, which ports here the reference model's rule
for a cast group's item (`docs/research/2026-11-28-catalogue-target-model/concepts.md`, the registry under
settle), under the maintainer's delegation of the model to that session (ADR-0225)
**Issue:** [#2868](https://github.com/uncovering-world/track-your-regions/issues/2868), queue #2458
**Built by:** #2868
**Narrows:** [ADR-0203](0203-a-place-made-of-parts-is-never-merged-and-claims-no-item.md) decision 1
(a serial object claims no Wikidata item by any column); [ADR-0218](0218-a-record-states-its-shape-and-its-pin-is-derived-from-what-it-holds.md)
decision 14 (a shared item never joins a record onto a serial object)

---

## Context

A work cast more than once is a whole of its casts (ADR-0225 decision 24, ADR-0232 decision 4):
each cast is a place of its own, a part of the work of the reason `copy`, and the work holds no
coordinate, so its shape is `none`. That makes it a serial object (`place_is_whole()`), and
ADR-0203 decision 1 has a serial object hold every Wikidata item it carries as referring. A run's
lookup follows only an identifying item (ADR-0143 decision 3), so a second kind that reads the
work's item finds no place and makes one.

On the development catalogue on 2026-12-13 that happened once. *The Burghers of Calais* (Q978987)
is two places: Public art's 41395, whose casts at Calais, in Victoria Tower Gardens and at Stanford
the Public art run wrote on 2026-12-03, and 56188, which the Monuments & memorials run made on
2026-12-07 with three more cast places at the same three points, since its cast writer looked a
cast up under its own source only. Both were offered to a curator, and published they would show
the Burghers twice in Calais, London and Stanford. *Maman* (Q180887) is one place with both kinds'
records, because both arrived on 2026-07-26, before its casts made it a serial object. No curator
question was raised: the shared-item finder of ADR-0218 decision 14 pairs a kind's place with no
part against a serial object, and 56188 had its casts from the run that made it.

ADR-0203 decision 1 was written for serial World Heritage sites and series, where an item can name
the city, one component or the whole: Baalbek's Q178835 is the city's, and Archaeology's Baalbek
is a part of the site, not the site. ADR-0218 decision 14 makes a curator answer what such a pair
is. A cast group is not that case. Its item is the work's, and every cast is the work: a tick on
the cast in Calais is *The Burghers of Calais* seen (ADR-0225 decisions 24 and 26). The reference
model states it in the registry it settles: "a serial object holds its items as referring, except
an item a work also identifies by, because then the object is that work (place_work_ties): The
Thinker's cast group is The Thinker, while Baalbek's whole still refers to the temples' item".
Of the four answers a curator could give to a kind's record of the work and its cast group, only
"the same group" can be true.

## Decision

1. **A cast group claims a kind's own Wikidata id, which is its work's item.**
   `place_is_cast_group()`, a place with a part of the reason `copy`, is read beside
   `place_is_whole()` in the membership arm of `wikidata_identifier_claims()`. A cast group is
   still a serial object for every other reader: it holds no coordinate, it is never merged
   (ADR-0203 decision 3) and the near-places pass leaves it out. Its other items, and every item
   of a serial object that is not a cast group, stay referring.
2. **A second kind's record of the work joins the cast group with no question.** The run's
   lookup finds the cast group by the item and adds its record to it, as for any place its item
   identifies. This is the one case where ADR-0218 decision 14's question is not asked of a
   serial object: the shared-item finder still asks it of a kind's place that a run made before
   this decision.
3. **A cast is one place whichever kind reads it.** The cast writer finds a cast by its key, the
   id of the coordinate statement every Wikidata kind reads it from, under any record of the role
   `copy`, and adds its own record to that place.
4. **The registry follows a place that becomes a cast group or stops being one.** The statement
   triggers on `experience_parts` refresh a place that takes its first cast or loses its last,
   whatever other parts it keeps, and `refresh_part_relation()` refreshes a whole whose part's
   reason turns to `copy` or from it. No trigger is added.

This narrows ADR-0203 decision 1: a serial object claims no item but a cast group's own. It
narrows ADR-0218 decision 14: a shared item joins a kind's record onto a cast group, without a
question.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep the cast group referring, and ask the curator with ADR-0218 decision 14's question | The answer is always "the same group", since the item is the work's. Each work two kinds read would wait for a curator while the catalogue shows it twice. |
| Make a cast group no serial object (`place_is_whole()` false for it) | It would also let the merge and the near-places pass join it with a place at one point. A cast group stands at several, so it is a whole for them; only its item names it. |
| Find the cast group by its work's item in the run, outside the registry | The registry is the one statement of who an item names (ADR-0143 decision 2). A second rule in the run would drift from it, and the equal-item check would read a different answer. |
| A migration that folds the two Burghers into one | The development catalogue is refilled from a fresh schema (#2129), and the refill makes one place of them. A fold would be a data migration, which the model transition refuses (`docs/tech/model-transition.md` rule 3). |

## Consequences

**Positive:**
- Two Wikidata kinds that read one cast group leave one whole with one set of casts, in either
  order. The Burghers of Calais is one card and is ticked once.
- A cast is one place for every kind that reads it, each kind keeping its own record of it.

**Negative / Trade-offs:**
- A serial object's item is no longer referring for every whole. The exception is named by one
  function, `place_is_cast_group()`, which every reader of the claim asks.
- The two Burghers on the development catalogue stay two places until the refill: both now claim
  Q978987, so it identifies neither, and the merge still refuses a cast group.

## References

- Related ADRs: ADR-0143 (the registry and the run's lookup), ADR-0203 (a place made of parts),
  ADR-0218 decisions 13 and 14 (a serial object, and the shared-item question), ADR-0225
  decisions 24 and 26 (a cast group, and copies of one edition), ADR-0232 decision 4 (a cast is a
  part of the reason `copy`)
- Related docs: `docs/tech/experiences.md`, `docs/research/2026-11-28-catalogue-target-model/concepts.md`
- Issue: #2868
