# ADR-0228: An arrival gone at a dated end passes the gate

**Date:** 2026-12-01
**Status:** Accepted
**Built by:** #2682
**Narrows:** [ADR-0025](0025-per-source-curation-gate.md) decisions 1 and 3

---

## Context

Under a gated source every new place waits for a curator before a reader sees it (ADR-0025
decisions 1 and 3: the gate is set per source, and the gated path writes `pending`). Since #2665
a place that no longer stands is admitted like any other and shown under "No longer there"
(ADR-0217 decision 7), so a run over gated kinds brings lost places in as arrivals too.

On 2026-11-30 the night pass (runs 1043 to 1049) brought 65 arrivals, and 51 of them no longer
stand: the Colossus of Rhodes, the I-35W Mississippi River bridge, the Lighthouse of Alexandria,
three dams. Each was a card. Most of them asked nothing a curator could add. The I-35W bridge
collapsed on 1 August 2007, and its item says so with an end of existence (`P576`) dated 2007.
A curator who opens that card reads the same statement and keeps the place.

The maintainer's rule (2026-12-01) is that confidence decides whether a curator is asked about
an arrival that no longer stands. Read live through the run's own code after #2683 fixed how an
end is read, the 51 split as follows:

| What the end holds | Arrivals | Named cases |
|---|---:|---|
| A year and the property it was read from | 31 | I-35W bridge (2007, `P576`), Lighthouse of Alexandria (1480, `P576`), Cathedral of the Blessed Sacrament (2010, `P3999`), Stone Bridge in Tartu (1941, `P793`), Second Temple (70, `P582`) |
| No year | 20 | Colossus of Rhodes (typed destroyed, no date), Pons Sublicius (`P576` of unknown value), Teton Dam (out of service and ruinous), Temple of Antoninus and Faustina |

## Decision

**1. An arrival gone at a dated end passes the gate.** A gated source's new membership is
written published (`auto`, with its `published_at`) when all of these hold:

- the kind's rule admitted the place, as it admits a standing one. A run upserts only what its
  rule admits, and no rule refuses a place for having gone (#2649);
- the run reads the place as gone: every period in which it stood has ended, and the kind's end
  rule settled that rather than asking it;
- the last of those periods ends at a year read from a property. That is an end of existence or
  an official closure (`P576`, `P3999`), a dated destruction event (`P793`), or the end time
  (`P582`) of an item that states none of those, in whatever form `places/lifetime.ts` reads it;
- the place takes that reading through the period gate (`decideLifetime`). It may not be held
  back, or kept standing by another source's periods or by a curator's.

Every other arrival waits for a curator, as ADR-0025 decision 3 has it. That covers a standing
place, one gone with no year or no property, a "demolished" state with no date, and the Teton Dam.
So does a membership that must wait whatever its source's gate (`arrivesHeld`, a delisted World
Heritage Site taken in from Wikidata). An existing membership keeps its state: the rule applies
when the membership is created, and moves no `pending` row.

What the arrival brings in the same run passes with it, as a curator's yes to an arrival
publishes its unread contents: the point the run writes for the place, and a work and its link,
are written published where the place's membership of the run's source arrived published in that
run. Otherwise the I-35W bridge would be listed with no pin, and its card would come back as a
question about its contents. A point or a work a later run adds is asked as before.

**2. The run logs the act in its own name.** Each such arrival is one `published` act in the
curation log. Its `actor` is the catalogue, it names its run (`sync_log_id`), and its details
carry the property and the year (`{ catalogue: 'dated-end', endProperty, endYear }`). `published`
joins the catalogue's own acts (`CATALOGUE_ACTIONS`) and the run's acts (`RUN_ACTIONS`). The
curators' activity feed leaves it out, as it leaves out a run's refusal (`admission_changed`). The
place's history shows it as a run's.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep asking about every gone arrival | 31 of the night's 51 cards asked a curator to confirm a dated statement the card would show them. A curator who keeps confirming lost places with a date stops reading them, and the 20 that need a look sink among them. |
| Let in every gone arrival, dated or not | Twenty of the 51 are read as gone from a class or a state with no date. Among them is the Temple of Antoninus and Faustina, which stands in the Forum as San Lorenzo in Miranda, and that is where a curator is needed. |
| Let in only `P576` and `P3999` ends | An end dated by a destruction event (the Stone Bridge in Tartu, 1941) or by an end time (the Second Temple, 70) is a statement Wikidata holds as much as `P576` is. The confidence is in the date and the property it came from, not in which property. |
| Move the pending gone memberships to published | `CURATION_MOVES` has no `pending` → `auto` move, and the transition regime moves no data (`docs/tech/model-transition.md`). The rows the night pass left are answered by a curator, or come back published on a fresh database. |
| A new log action, `arrival_admitted` | `published` already says "made visible", and the actor and the run tell the run's act from a curator's. A second word for the same change would split every reader of publications. |

## Consequences

**Positive:**
- On the night pass's 51, 31 arrivals are no longer cards. The 20 left are the ones whose end
  needs a person: no date, or a reading from a class or a state alone.
- What a run let in without asking stays auditable. Each act names its run, the property and the
  year, and a curator can still take the place out as with any published membership.

**Negative / Trade-offs:**
- A wrong dated end reaches readers without a look. The place shows under "No longer there", never
  in a kind's list, so the error hides a place rather than shows a false one, and the history says
  which statement did it.
- A gone arrival still asked shows nothing of its end on the arrival card yet. Letting the curator
  give the year there is its own issue, with a mock first.

## References

- Related ADRs: ADR-0025 (the gate, narrowed here), ADR-0099 (a rewrite a visitor would not notice
  passes the gate, the same shape of narrowing), ADR-0217 decision 7 (the section of what no longer
  stands), ADR-0067 (a run's own act in the log)
- Related docs: `docs/tech/experiences.md` § Review Queue, § The section of what no longer stands
- PR / issue: #2682; #2683 (how an end is read); #2665 (a gone place is admitted)
