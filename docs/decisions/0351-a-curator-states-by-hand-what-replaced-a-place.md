# ADR-0351: A curator states by hand what replaced a place

**Date:** 2026-12-29
**Status:** Accepted
**Issue:** [#3022](https://github.com/uncovering-world/track-your-regions/issues/3022)
**Narrows:** [ADR-0225](0225-the-catalogue-has-one-model-of-records-sources-time-relations-works-regions-and-visits.md)
decision 23 (a curator answers a source's proposal and never enters a relation from nothing)

---

## Context

The Spire of Dublin stands where Nelson's Pillar stood from 1809 to 1966. A traveller who opens the Pillar among the gone places of
Dublin should read what stands there now. Wikidata does not say so in either direction, so no source would ever propose it.

ADR-0225 decision 23 let a curator only answer a source's proposal, and `experience_relations` refused a row of the Curators source. A
day after that ADR the maintainer decided the opposite in general (2026-11-19): a source proposes, and a curator sets anything by hand.
What some source could propose says what the model holds, never what a curator may enter. The record of that decision gives
this very pair as its example and names decision 23 as narrower and to be amended
([`concepts.md`](../research/2026-11-28-catalogue-target-model/concepts.md), ruling 7, "A source proposes; a curator sets anything by hand").

## Decision

1. **A curator may state *replaced by* between two places with no source behind it.** The row names the Curators source and stands at
   once, with who decided it and when.
2. **The word is on both places, so the curator curates both**, and each is a place readers are shown. The act is in both histories.
3. **Taken off, a curator's own word is deleted.** One a source stated is kept as refused, so no run proposes it again.
4. **They stay two places.** No visit is read through the relation, and neither place counts for the other.
5. **A merge moves the relation to the surviving place, and its undo moves it back.**

The other relations, *met at*, *held at*, *replica of* and *runs along*, have no screen a curator states them on, and the table still
refuses them from the Curators source. Each opens with its own screen, under the same ruling.

## Alternatives considered

- **Wait for Wikidata to state the pair.** Its *structure replaced by* and *structure replaces* name nine pairs of places the catalogue
  holds. The Pillar and the Spire, the case the issue was filed for, are not among them.
- **Open every relation to the Curators source now.** A row nobody can enter or read would be allowed, and nothing would show a wrong one.
- **Merge the two places into one with a history.** A visit to the Spire would then be a visit to the Pillar, blown up in 1966.

## Consequences

- The pairs Wikidata does state are proposals, each waiting for a curator, and are built separately under the same issue.
- Two places on one spot are related only where somebody says so. The catalogue does not derive it from the ground.
