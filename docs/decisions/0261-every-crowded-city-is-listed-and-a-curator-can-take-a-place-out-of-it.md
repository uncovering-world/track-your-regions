# ADR-0261: Every crowded city is listed, and a curator can take a place out of it

**Date:** 2026-12-16
**Status:** Accepted
**Built by:** #3084
**Narrows:** [ADR-0180](0180-a-curator-keeps-a-place-of-a-crowded-city-in-its-list-or-its-shadow.md)
decision 4 (which groups the *Crowded cities* tab lists);
[ADR-0183](0183-a-crowded-city-is-answered-on-its-regions-list-and-a-place-in-its-own-circle.md)
decision 3 (the answers a place in the window takes)

---

## Context

ADR-0180 decision 4 asks a shadowed *arrival* in a group of its own, and the tab lists those
groups. On a fresh catalogue every place arrived published, so no arrival waits and the tab reads
0. Meanwhile the crowding rule keeps 886 places off their regions' pages on the development
catalogue of 2026-12-16, among them 94 churches of Lazio behind its 30 best known. A curator
weeding a city's streets or churches, as was done through the arrivals on the old catalogue, has
no way in. ADR-0183 decision 3 gives a shown or shadowed place only the crowding pins, so a
curator who finds a place that does not belong in the kind cannot take it out from the window.

The maintainer asked on 2026-12-16 that every crowded city show, that the crowding rule (10
places within 10 km, ADR-0172) stay as it was chosen, and that a curator can take a place out
there (#3084).

## Decision

**1. The tab lists every group in which the rule shadows a place.** A group is a region, a kind
and a type, as in ADR-0180 decision 4. It is listed when the rule shadows a published place or a
new arrival in it that the curator may answer. Each group carries how many places it shows, how
many it shadows and how many are new, and the groups with the most in the shadow come first. The
tab's count is the number of groups. New arrivals are listed and answered as before.

**2. A shown or a shadowed place also takes *Take out*.** This is a curator's ordinary refusal
of the place in that kind: the keep-out with its reason, logged with that reason, which any
other screen writes too (`keepOutUnderLock`). *Don't take* on a new arrival now asks for its
reason as well. The crowding pins of ADR-0183 decision 3 are unchanged.

**3. The place's history offers *Take back* on a keep-out that still stands.** The take-back puts
the place back in the kind, and is logged as the curator's override with the act it takes back
named in its details.

## Departures from the target model

The target model (`docs/research/2026-11-28-catalogue-target-model/`) logs a take-back as an
`undone` act naming the act it undoes (`undoes_id`) with a reason code. It also requires every
curator refusal's reason in the database. Today's log has neither the field nor the check, and
the other take-backs (a series, a pair, an item) carry no reason. This decision follows today's
log, so a reason is required by the request's schema and the take-back is named in the details.
The move to the model's log re-keys every take-back at once. The groups read uses today's
`membership_crowding`, where the model has `memberships.crowded`.

## Consequences

- A curator reaches every crowded city, including a city where nothing new has arrived.
- A place taken out leaves the kind for every reader, and the next run keeps it out (the
  keep-out pin). It is put back from its history.
- A shown place's row carries a second button. Lazio's 30 shown churches each take *Take out*
  beside *Shadow*.

## Alternatives Considered

| Option | Why rejected |
|---|---|
| Keep the tab to arrivals, and reach a crowded city from the region's page | The curator has no list of where the rule is at work; 886 places are shadowed with no entry point |
| *Take out* on shadowed places only | A shown place that does not belong in the kind (a parish hall typed as a church) is as wrong as a shadowed one, and the issue asks for both |
| Lower or change the crowding rule | The maintainer kept the rule as it was chosen (ADR-0172) |
