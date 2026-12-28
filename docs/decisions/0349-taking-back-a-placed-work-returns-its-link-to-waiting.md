# ADR-0349: Taking back a placed work returns its link to waiting

**Date:** 2026-12-28
**Status:** Accepted
**Issue:** [#3741](https://github.com/uncovering-world/track-your-regions/issues/3741)

---

## Context

A curator who says where a work is shown passes its link to that place: a link that was `pending`, unread or turned down, becomes `verified` ([ADR-0345](0345-a-famous-work-no-source-places-is-asked-about-on-a-card-of-its-own.md)). #3741 lets the curator take that act back, and the link is then as it was before.

[ADR-0070](0070-the-database-refuses-a-curation-state-move-the-gate-does-not-allow.md) refuses `verified` → `pending` on every table, because nothing made that move and it would take a published row off every screen unnoticed. So the undo could put back the refusal (`refused_at`) and what placed the link, and not the state. Readers are gated on the state alone: a work a curator had turned down at a museum, placed there by mistake and taken off again, stayed on the museum's page.

## Decision

**A work's link may move `verified` → `pending`, and one writer makes that move: `takeWorkOff`, for a link that was `pending` before the act it takes back.** The act's row in the curation log keeps the state the link had (`details.was.state`), and a row without it moves nothing. The move is in `CURATION_MOVES` for `experience_treasures` and in `guard_curation_state_move()`. Memberships and works keep ADR-0070's list: neither ever moves `verified` → `pending`.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Mark the link missing and leave it `verified` | The next run that places the work gives the link back, and readers see what a curator turned down |
| Refuse to take back an act on a link that was `pending` | The mistake the undo is for would stand, and only on the works somebody had doubted before |
| Delete the link and insert it as `pending`, since an insert is not a move | It gets around the guard rather than changing it, and a traveller's record points at the link |
| Have readers read `refused_at` as well | ADR-0053 keeps the state as the one thing a reader is gated on, and an unread link has no refusal to read |

## Consequences

**Positive:**
- What a curator takes back is as it was for a reader too.

**Negative / Trade-offs:**
- On links the database no longer refuses a writer that takes a published link off by mistake. The closed list of the table's writers (ADR-0069) and the specs of `takeWorkOff` are what is left there.

## References

- Related ADRs: ADR-0070 (narrowed for links), ADR-0053, ADR-0069, ADR-0345
- Related docs: `docs/tech/experiences.md` § Curation Guarantees
- Issue: #3741
