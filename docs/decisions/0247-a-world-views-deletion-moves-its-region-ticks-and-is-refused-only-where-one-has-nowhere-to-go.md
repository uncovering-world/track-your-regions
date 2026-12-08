# ADR-0247: A world view's deletion moves its region ticks, and is refused only where one has nowhere to go

**Date:** 2026-12-08
**Status:** Accepted
**Built by:** #2653
**Narrows:** [ADR-0225](0225-the-catalogue-has-one-model-of-records-sources-time-relations-works-regions-and-visits.md)
decision 39 (what a world view's deletion does with the ticks on its regions)

---

## Context

ADR-0225 decision 39 says: "Deleting a world view never fails. It deletes the placements,
rejections, curator scopes and region ticks on its regions." It was written for the
model's catalogue side: the placements, rejections and scopes on a view's regions describe
that view alone, and nothing of them is worth keeping once the view is gone.

A region tick is not like them. It is the traveller's own record: "I was in Tuscany in 2015",
with a trip and a note. [ADR-0219](0219-a-visit-is-one-row-on-what-the-traveller-met-and-a-tick-on-a-region-moves-or-asks-when-the-region-goes.md)
decision 6 says a tick on a region that goes is never lost: it moves to the region that takes
its place, plainly where it still counts there, otherwise as a lighter tick that asks the
traveller. The maintainer ruled on 2026-11-16 (#2579, decision 3) that moving or asking
takes the place of the refusal of #764. The audit of #2619 (line 1.2) holds that a whole
view's deletion is refused only while a tick has no other view's region to go to. Decision 39
read literally takes the traveller's visits away with an admin's act on a view, which is the
loss ADR-0219 decision 6 forbids for a single region.

What a deleted view leaves behind is measured on the base layer every view is assembled from
(ADR-0219 decision 4): the divisions a region holds, its bricks. A traveller who ticked the
Wikivoyage *Great Belt shores* (Sjælland and Fyn) has been on ground the Administrative view
also holds, as two regions of Denmark. A traveller who ticked the Wikivoyage *Oceania*
(Melanesia, New Zealand and Polynesia) has been in the Administrative *Oceania*, which also holds
Australia, and in one or more of its Melanesia, New Zealand and Polynesia. A traveller who ticked
the Wikivoyage *Caucasus* (Georgia, Armenia and the republics of the North Caucasus) has been on
ground no region of the Administrative view holds whole: it puts Georgia and Armenia under Asia
and Dagestan under Europe. Measured on the development database on 2026-12-08 (read-only): of the
Wikivoyage view's 301 regions that take a tick, 226 have a region of the same bricks in the
Administrative view, 34 a covering leaf, 33 a covering region that would ask, and 8 none: Asia,
Europe, North America, both Caucasus regions, Eastern Mediterranean Europe, the Caribbean and the
Lesser Antilles, each split between two Administrative continents.

## Decision

1. **A world view's deletion moves every tick on its regions to a region of another world view**
   that a traveller can read (a public view), in the same transaction as the delete. The region
   is the one of another view that covers all the tick's bricks: a region holding the same
   bricks first, then the one of least ground, then a leaf, then the lowest view.
   - Where it holds the same bricks, or is a leaf of its view, the tick moves plainly and still
     counts: *Greater London* goes to the Administrative *London*. Where the traveller already
     has a tick there, the two become one visit with both notes and every trip.
   - Otherwise it moves as a lighter tick that asks, offering the regions under it that lie on
     the tick's ground: *Great Belt shores* goes to *Denmark*, which asks "Which were you in?"
     with Sjælland and Fyn; the Wikivoyage *Oceania* goes to the Administrative *Oceania*, which
     asks with Melanesia, New Zealand and Polynesia. It carries the deleted region's name (`former_region_name`) and no
     change row (`former_change_id` is null), since the view's changes go with it.
2. **The deletion is refused while a tick on one of its regions has nowhere to go**: no region of
   another public view covers its bricks: the Wikivoyage *Caucasus*. A region with no bricks is
   such a region. The refusal
   names the regions and writes nothing; the delete preview names them beforehand, and the
   admin panel's delete stays disabled. The admin's way forward is a view that holds that ground,
   or the travellers' own answers; nothing removes a traveller's visit on their behalf. Without a
   tick on such a region, the deletion goes through.
3. **The rest of decision 39 stands.** The placements, rejections and curator scopes on its
   regions go with the view; a held-at relation on one of them loses its target and is proposed
   again.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep decision 39: delete the ticks with the view | A traveller loses a visit by an act that is not theirs, and is not told. ADR-0219 decision 6 and the maintainer's ruling of 2026-11-16 forbid it for a region; a view is many regions. |
| Refuse the deletion of any view with a tick on it | The refusal of #764 at view scale: the view could never go while one traveller ticked one region of it, though their visit has somewhere to go. The ruling replaced that refusal by moving or asking. |
| Move a tick to the region of another view that holds most of its ground | A tick is a claim that the traveller was somewhere in the region. A region that covers only part of the ground may be the part they never saw; covering all of it keeps the claim true, and the question narrows it. |
| Move it to any covering region, a leaf first | The Administrative *Italy*, a leaf of a coarse view, would take a Tuscany tick plainly and count all of Italy. The least ground keeps the tick closest to what the traveller said. |
| Offer hidden views as a place to go | A tick on a region of a view the traveller cannot read is a visit they cannot see, answer or remove. |

## Consequences

**Positive:**
- No traveller loses a visit to a world view's deletion; one that no longer counts says so and
  asks, as a region's deletion does.
- The one refusal is the condition ADR-0219 decision 6 names, met at view scale; it names the
  regions, so the admin knows which ground is missing.

**Negative / Trade-offs:**
- A view whose ticked regions no other view covers (a hand-drawn view of its own, a view never
  matched to the base layer) cannot be deleted until another view covers them. That is the cost
  of keeping the visits, and it is the admin's to resolve.
- The move reads every public view's covering regions for each ticked region, inside the delete's
  transaction; a delete is rare, and the read is bounded by the ticked regions.

## References

- Related ADRs: ADR-0219 decisions 4 and 6, ADR-0225 decision 39
- Related docs: `docs/tech/world-views.md` § A hierarchy edit keeps every visit, `docs/tech/experiences.md` § User visits
- PR / issue: #2653, #2579, #2619
