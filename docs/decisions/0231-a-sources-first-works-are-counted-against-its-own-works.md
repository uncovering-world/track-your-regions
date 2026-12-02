# ADR-0231: A source's first works are counted against its own works

**Date:** 2026-12-02
**Status:** Accepted
**Built by:** #2733
**Narrows:** [ADR-0230](0230-a-museums-first-works-pass-the-gate.md) decision 1

---

## Context

ADR-0230 decision 1 lets a museum's first works pass the gate: where the run's own source offers
the place and "no work is on the place's list today", the works the run writes there are written
`auto`. The first half of that test is per source (ADR-0084, ADR-0228). The second half counts
every work on the place, whichever source placed it.

Eight verified museums are offered by both Art Museums (source 2) and Archaeology (source 5): the
Louvre, the Kunsthistorisches Museum, the Hermitage, the Vatican Museums, the Pushkin Museum, the
Galleria Borghese, the Tokyo National Museum and the Capitoline Museums. In the grouped pass 1 of
the works refill on 2026-12-02 (runs 1136 to 1143), Archaeology ran about 13 minutes before Art
Museums. Archaeology's first works passed, and from then on each place showed works. When Art
Museums wrote its own first fill of the same museums, `firstWorksHere` found a work on show and
held the fill as a second batch: 256 links came back `pending`.

| Place | Held (from Art Museums) | On show (from Archaeology) |
|---|---:|---:|
| Louvre | 118 | 31 |
| Kunsthistorisches Museum | 41 | 2 |
| Hermitage | 40 | 4 |
| Vatican Museums | 27 | 9 |
| Pushkin Museum | 14 | 2 |
| Galleria Borghese | 12 | 3 |
| Tokyo National Museum | 3 | 1 |
| Capitoline Museums | 1 | 10 |

The Louvre showed 31 antiquities and held the Mona Lisa and 117 more paintings for a curator. A
curator who opens that card has none of Art Museums' paintings on the wall to compare them with,
which is the case ADR-0230 was written for. Which source's fill was held depended only on the
order the grouped pass ran the two sources in.

A work's link records the memberships that place it (`experience_treasure_placements`,
ADR-0084): a run adds and removes only its own source's placement. So which works a source has on
show at a museum is already stored.

## Decision

**1. A source's first works at a museum are counted against its own works there.** ADR-0230
decision 1 is read with "no work is on the place's list today" replaced by "no work that the
run's source places there is on show today". A work counts when its link is one a reader is
offered (`linkedForReaderSql`), its work is published, and the link carries a placement of a
membership of the run's own source. Another source's works on the place do not make the run's
fill a second batch: Archaeology's antiquities on show at the Louvre leave Art Museums' first
paintings there to pass, and the order the two sources run in no longer changes the answer.

Everything else of ADR-0230 stands: the run's own source must offer the place, the answer is read
once per museum before the first work is written, a work arriving where that source's works are
already shown is held (a later Art Museums run adding one painting to the Louvre is asked), and a
link a curator refused keeps its state.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep counting every work on the place | 256 links on 8 museums held at each refill, and which source's fill is held depends on the order the sources run in, not on anything a curator could judge. |
| Run Art Museums before Archaeology in the grouped order | Archaeology's first fill of the same museums would then be held instead. The order would hide the defect rather than remove it. |
| Count the works of the run's kind of work (paintings against paintings) | A work's kind is not what places it at a museum; the source's placement is, and it is stored already. |

## Consequences

**Positive:**
- A refill asks nothing about a verified museum's first works from a second source. The eight
  museums of the table above would have shown both sources' works without a card.
- The answer no longer depends on the order the grouped pass runs the sources in.

**Negative / Trade-offs:**
- A place readers already see with works can gain a second source's first works without a look.
  This is the same trust ADR-0230 gave a first fill: a curator can still correct a work, and the
  source's next run takes it off the wall once it no longer places it there (ADR-0044).
- A link a curator made by hand carries no source's placement, so it does not count against any
  source's first fill.
- The 256 links held by the pass of 2026-12-02 stay `pending`: the rule moves no `pending` row
  (ADR-0230 decision 3, ADR-0070), and the transition moves no data. They are answered on their
  eight review cards.

## References

- Related ADRs: ADR-0230 (the first works, narrowed here), ADR-0025 (the gate), ADR-0084 (a place
  belongs to no source, and a link records the memberships that place it), ADR-0228 (the gate
  read per source)
- Related docs: `docs/tech/experiences.md` § A place's periods (a source's first works at a
  museum)
- PR / issue: #2733
