# ADR-0358: A smaller part of a travel region can be ticked, and the tick counts its region

**Date:** 2026-12-31
**Status:** Accepted — the maintainer's decision of 2026-12-31
**Issue:** [#3401](https://github.com/uncovering-world/track-your-regions/issues/3401), a slice of [#587](https://github.com/uncovering-world/track-your-regions/issues/587)
**Narrows:** [ADR-0219](0219-a-visit-is-one-row-on-what-the-traveller-met-and-a-tick-on-a-region-moves-or-asks-when-the-region-goes.md)
decision 3 (its rule that below the counted layer nothing is ticked)

---

## Context

Visits are counted on one layer of regions, the travel canon (ADR-0219 decision 3, ADR-0292). Its regions are to be about the size of
Tuscany. Some travellers want to say more: that they were in the province of Siena and not in the rest of Tuscany.

Two records of the maintainer's decision of 2026-11-16 differ on this. The comment on
[#2579](https://github.com/uncovering-world/track-your-regions/issues/2579#issuecomment-6926617351) says: "Below the layer, saying more is
optional: a settlement, a point, or a sub-region if the canon is ever divided." ADR-0219 decision 3 wrote down only the first two: "Below
the layer nothing is ticked: saying more is a place, a settlement or a point." On 2026-12-31 the maintainer said that a travel region can
be divided into smaller parts for a traveller who wants finer marks, as a possibility and not as the main interface.

## Decision

1. **A travel region may be divided into smaller named parts, and a traveller may tick one.** Each part lies whole in one travel region.
   Where no source has such parts, the region is not divided.
2. **A tick on a part is a visit to its region that says where.** Whoever ticks the province of Siena has visited Tuscany, and Tuscany
   counts once however many of its parts are ticked.
3. **A part is never counted by itself.** "k of N" reads travel regions, as ADR-0219 decision 3 says.
4. **When the parts change, a tick is carried over or asked about, never lost,** as ADR-0219 decision 6 does for a region.
5. **It is not offered on the main way through the product.** How it is offered, and how a ticked part is painted, is decided from the
   mocks of #3401. A place, a settlement and a point stay the other ways to say more (ADR-0219 decision 8).

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Nothing below a travel region is ticked, as ADR-0219 decision 3 reads | A traveller who thinks in provinces could only pick towns or set points one by one. |
| Parts are counted too | Two totals would stand beside each other, and the one layer of ADR-0219 exists so that there is one. |
| Smaller travel regions for everybody | Most travellers would face a longer list for the sake of a few. |

## Consequences

**Positive:**
- A traveller can keep finer marks and still compare one number.

**Negative:**
- The parts need names travellers read, and every new edition has to say what became of each part.

**Follow-up work:**
- What the ground must hold for this: [`base-substrate.md`](../vision/base-substrate.md), requirements 4 and 5.

## References

- Issues: #2579, #3401, #587
- ADRs: 0219, 0224, 0292
