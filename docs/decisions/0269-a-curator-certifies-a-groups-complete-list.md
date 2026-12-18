# ADR-0269: A curator certifies a group's complete list

**Date:** 2026-12-18
**Status:** Draft
**Built by:** #3158
**Narrows:** ADR-0246 decision 3 and ADR-0259 decision 5.

## Context

Four of Moscow's Seven Sisters were catalogue places when the series check
found seven buildings. The curator can now publish the others (ADR-0268).
Selecting four still tells us nothing about whether four exhaust the group.
Visiting the Roland in Bremen counts as visiting the marketplace. The
marketplace has no exhaustive list of sights.

## Decision

1. A curator of the whole may separately confirm the exact set shown while
   answering a group question or editing its parts. The choice starts off.
   The source's total helps check omissions. A curator can exclude an erroneous
   suggestion. No source count, part selection or containment certifies a set.
2. A set contains at least two direct, visible, pinned places in a top-level
   group of shape `none`. Nested groups can overlap and have no curator total.
   A World Heritage site keeps its listed components and a cast group its casts.
3. The group lock protects comparison with the sorted member IDs. An edit
   records certification or withdrawal and its IDs in history. The placement
   refresh discards a certification when membership changes, a merge removes
   a member, a member becomes hidden or the group ceases to qualify. Restoring
   the same places requires a new decision.
4. Each certified member contributes one counted row. Existing visit reads
   count distinct places, so two buildings give “2 of 7” and a direct group
   visit names no building. Withdrawal leaves the visits and parts intact.

## Alternatives considered

Counting every relation would give Bremen a misleading “1 of 1”. Keeping
only a number would miss a replacement of one building by another.

## Consequences

The map, list and Discover read the same stored count. A change to a
certified set can remove a total while leaving the group's visit tick in place.
