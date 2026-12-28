# ADR-0230: A museum's first works pass the gate

**Date:** 2026-12-02
**Status:** Accepted — decision 1 narrowed by [ADR-0231](0231-a-sources-first-works-are-counted-against-its-own-works.md); decision 2 narrowed by [ADR-0340](0340-a-version-of-a-series-readers-see-is-shown-at-once.md)
**Narrows:** [ADR-0025](0025-per-source-curation-gate.md) decision 3

---

## Context

Under a gated source a run writes what it finds `pending`, and a work and its link are among the
rows the gate holds (ADR-0025 decisions 2 and 3). On a place readers already see, a new work is
a question on the review page: what a visible object has quietly gained. ADR-0228 let a place's
contents pass with its arrival where the arrival itself passed. It left "a point or a work a later
run adds" asked.

Migration 280 (#2713) emptied the works tables, and the refill of 2026-12-01 (runs 1120 to 1127)
brought back 1664 works and 1728 links. Every verified museum's works came back as new arrivals,
the Louvre's paintings among them. 336 change rows held works. 213 of them were on places a reader
sees, and those places showed no work at all. A curator who opens such a card has nothing on the
wall to compare the works with, and can only re-confirm the source. The transition regime makes
every area's refill a first fill (`docs/tech/model-transition.md` rule 3), so each refill would
ask the whole catalogue's works again.

The gate's own rule already lets a value that only fills a blank pass: a first subtitle
(ADR-0133), a first date (ADR-0217 decision 3) and a place's first makers (#2710).

## Decision

**1. A museum's first works pass the gate.** Where the run's own source offers the place, its
membership in that source's kind admitted and published, and no work is on the place's list today,
the works the run writes there, and their links, are written `auto`, not `pending`. Another kind's
offer does not count, since the gate is per source (ADR-0084, ADR-0228): a cathedral verified as a
place of worship, whose Art Museums arrival is unread, keeps the Art Museums works waiting on that
arrival, and a curator's no to it keeps them out. A work on the list today is one whose link a reader is offered (`linkedForReaderSql`)
and whose work is published. The answer is read once per museum, before the first work is
written, and holds for all of that museum's works in the run, works that left included. A second
painting of a first list does not find the first one's link on show and wait.

**2. Everything else is held as before.** A work arriving where a reader already sees works is
held. A museum whose arrival in the source's kind nobody has passed yet keeps that source's works
`pending`, and a curator's yes to the arrival publishes them with it. A link a curator refused at the museum is already there, so it keeps its
state and the refused work stays out. A work stored already keeps the state it has, since a work's
state is set on insert only.

**3. The rule moves no `pending` row.** `CURATION_MOVES` has no `pending` → `auto` move (ADR-0070),
and a run cannot give a curator's `verified`. The works the refill held on verified museums are
answered by a curator, or come back published once the works tables are filled again.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep holding every work on a visible place | 213 cards whose answer does not change, on every refill of the transition. A curator who confirms the Louvre's paintings one museum at a time stops reading the cards that need a look. |
| Decide per work in the insert, from what the place shows at that moment | The first work's link would be on show when the second is written, so only the first painting of each museum would pass. |
| Publish today's unread links of a first-works museum on the next run | That needs a `pending` → `auto` move ADR-0070 refuses, and the transition regime moves no data. |
| Count any kind's offer, as `placeOfferedSql` does | A source's works would pass on a place its own arrival has not passed, and stay on show after a curator's no to that arrival. The gate is per source (ADR-0084), and only 11 of the 213 rows rest on another kind's offer. |
| Pass the first works on an unread museum too | Its works already wait on the arrival, and a curator's yes publishes them with it. Passing them changes nothing a curator is asked. |
| Log each first fill in the curation log, as ADR-0228 logs a gone arrival | A first subtitle and the first makers log no act. The change row still lists the works under `added`, and the link's state says it passed. |

## Consequences

**Positive:**
- A refill of the works asks nothing about a verified museum's first works. Of the 336 change rows
  the refill of 2026-12-01 held, the 202 on places their own source offers would not have been
  asked. 11 more were on places only another kind offers, and wait on their own arrival.
- A museum that gains its first works between refills shows them as the run finds them.

**Negative / Trade-offs:**
- A wrong first work reaches readers without a look, as a wrong first subtitle does. A curator
  can still correct it, and the source's next run takes it off the wall once it no longer places
  it there (ADR-0044).
- A work already `pending` at another museum keeps that state where it arrives first. Its link
  passes, and its work is asked at both museums until a curator publishes it.

## Amended

While still a draft in its pull request (#2727), decision 1 was narrowed from any kind's offer of
the place to the run's own source's membership, and decision 2 says so, after review asked which
was meant. The queue owner's decision is recorded on #2720.

## References

- Related ADRs: ADR-0025 (the gate, narrowed here), ADR-0228 (an arrival's contents pass with it),
  ADR-0133 (a first subtitle passes, the same shape), ADR-0070 (the moves the gate allows)
- Related docs: `docs/tech/experiences.md` § A place's periods (the contents of an arrival, and a
  museum's first works)
- PR / issue: #2720; #2710 (the first makers)
