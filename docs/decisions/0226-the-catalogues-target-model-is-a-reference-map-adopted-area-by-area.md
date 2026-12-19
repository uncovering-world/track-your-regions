# ADR-0226: The catalogue's target model is a reference map, adopted area by area

**Date:** 2026-11-28
**Status:** Accepted — the maintainer's decision of 2026-11-28 ([#2458, 16:23Z](https://github.com/uncovering-world/track-your-regions/issues/2458#issuecomment-7242212390))
**Issue:** [#2634](https://github.com/uncovering-world/track-your-regions/issues/2634), queue #2458
**Built by:** #2634, #2647, #2131, #2654, #2648, #2649, #2650, #2651, #2652, #2653, #587, #3175, #3176, #3181, #3183
**Narrows:** [ADR-0225](0225-the-catalogue-has-one-model-of-records-sources-time-relations-works-regions-and-visits.md) decisions 1 and 2 (its tables are no longer the schema the slices are built to, and its migrations from 263 on and its slice plan give way to the area slices). Every other decision of ADR-0225 stands.

---

## Context

ADR-0225 (2026-11-18) made a listed target schema the catalogue's schema, to be reached by migrations
from 263 on and by slices cut from the difference with today's schema. The same day, area reviews and
use maps found two problems. The tables migrations 263 to 266 created had no writer or reader in the
code, and the target misfit its use in about sixty places, because it was drawn from the requirements
rather than from the code that fills and reads it. The maintainer approved a new method: a fresh
database refilled by the runs, no data migration, and vertical area slices that each move one area's
schema, writers and readers and delete the old in the same pull request (#2634). #2634 was to revise
the model first.

The revised model was built and reviewed until 2026-11-28. It holds 58 schema files, a suite of about
2,600 cases, an owner table, a ledger of what lives in the database and why, and measurements against
the targets of 2026-11-27 (1,000 travellers, a spike of 20 sessions, one rented box). It is frozen at
hash `63b5b61d1838`. No line of the application runs on it.

On 2026-11-28 the maintainer stopped the paper work: two weeks on a paper model with no line of the
application running on it was too long. The model is committed as a reference map, and each slice takes
only what its area needs.

The model also departs from several Accepted ADRs. `concepts.md` § 9 of the snapshot lists the
departures from ADR-0225 and from eight others. The traveller's stored state departs from ADR-0219
decision 9 ("a region's visited state is read, never stored"). Those departures were to be named by the
ADR that adopted the model whole.

## Decision

1. **The snapshot is the reference.** The frozen model, its suite, its owner table, its tools and its
   measurements are committed once, as
   [`docs/research/2026-11-28-catalogue-target-model/`](../research/2026-11-28-catalogue-target-model/README.md).
   Like every research report it is dated and never edited. Its README says what it holds, what was
   measured and what was not, which cases are known red, and the open items of each slice area.
2. **A slice takes what it needs, with its cases, and may simplify.** Each area slice (#2648 to #2653)
   ports the tables, functions and triggers its area's screens and runs use now, and nothing ahead of a
   reader. It brings the snapshot's cases for the rules it ports into the repository's tests. Where the
   code shows a part of the model is built for more than the product needs, the slice builds less and
   says why in its pull request. It moves its area's schema, writers and readers together and deletes
   the old there, with no data migration. What no slice has taken binds nothing.
3. **A model rule that differs from an Accepted ADR is not in force until the slice that builds it lands
   with its own ADR or amendment.** Until then the Accepted ADR holds, for the code and for review. This
   covers the departures `concepts.md` § 9 lists and the traveller's stored state against ADR-0219
   decision 9.
4. **The transition regime is lightened.** It is a short `docs/tech/model-transition.md` (#2647) and
   one CI check, the no-legacy ledger (#2131). There is no transition skill, no review-bot phase and no
   regime block in the skills.
5. **The SQL rules gate the SQL the slices write.** #2654 moves the snapshot's checks into `scripts/` as
   gates and applies them to the schema a slice writes: the complexity limits, plpgsql_check, the owner
   table and the field registry.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Adopt the model whole as `db/target`, with every gate over it (the earlier plan) | The whole schema would bind before any code reads it, which is how ADR-0225's tables ended up with no writer and about sixty misfits. Two weeks of paper rounds showed the cost of keeping a whole schema green while no screen runs on it |
| Keep evolving today's schema with no target | The slices would again be cut from decisions read one at a time, the situation ADR-0225 was written to end. The misfits the rounds found and the cases written for them would be lost |
| Publish the model under `docs/tech/` | `docs/tech/` describes what exists. A schema no code runs would be a second, drifting source of truth there (ADR-0225 rejected the same) |
| Keep the model in the local working folder | A slice and its reviewers could not read what it ports, and the cases would live on one machine |

## Consequences

**Positive:**

- Each slice starts from rules that were designed, tested and measured, and ports their cases with them.
- Nothing is in force that no code runs, and every Accepted ADR keeps binding until a slice narrows it.
- A slice can drop what its area does not need, so the code grows by what the product uses.

**Negative / Trade-offs:**

- The snapshot and the code drift apart as slices simplify. A reader checks the slice's own ADR and
  tests before trusting a rule of the snapshot.
- The guarantees the model earned as a whole (one owner per fact across all areas, a clean plpgsql_check,
  the dump-and-restore round trip) hold only for the snapshot. Each slice earns them again for what it
  takes.
- The open items stay in the snapshot's README rather than in issues, so a slice must read its section
  when it starts.
- Some cases are known red or hanging (`traveller-724`, `geometry-708` to `geometry-710`), and some
  mutations were never shown caught. A slice that ports those rules fixes the case first.

## References

- Related ADRs: ADR-0225 (the target and slice plan this narrows), ADR-0219 decision 9 and the others
  `concepts.md` § 9 names (departures not in force), ADR-0217, ADR-0218, ADR-0224
- Related docs: `docs/research/2026-11-28-catalogue-target-model/README.md`
- Issues: #2634 (the model), #2647 and #2131 (the regime), #2654 (the SQL gates), #2648 to #2653 (the
  area slices); queue #2458, journal of 2026-11-28
