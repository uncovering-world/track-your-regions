# ADR-0271: The catalogue refuses a component candidate Jev is sure is another place, standing apart

**Date:** 2026-12-19
**Status:** Accepted
**Built by:** #3139, #3179

---

## Context

A component of a serial World Heritage site with no Wikidata item gets candidate items from the
finder (#1272). Jev reads each candidate when the *Find component items* pass runs (#1408, #3138),
and the catalogue accepts one Jev reads as the same place at 0.9 or more with nothing on its card
against it (ADR-0264). Every other reading is shown to a curator and never applied (ADR-0087
decision 1). A reading of *another place* waits for a curator to say "not it", which is the answer
Jev already gave.

A wrong refusal costs more than a wrong acceptance. An accepted item shows on the part's card,
where a curator sees it. A refused candidate is never proposed again, so a right answer refused is
lost unless someone reads it back. And *part of* and *contains* are no grounds for a refusal: a
wider or narrower item is shown with a warning (#1944).

Every reading of *another place* jev-1.16 had given was read by hand on #3139, 39 readings on 21
sites, against a bar set before reading: no refused candidate may be the component, nor a building
that stands over or in it.

| Jev's confidence | Readings | Another place | Stands on, over or in the component | The component itself | Not settled |
|---|---|---|---|---|---|
| 0.9 or more | 15 | 10 | 4 | 0 | 1 |
| 0.7 to 0.9 | 10 | 4 | 3 | 0 | 3 |
| under 0.7 | 14 | 3 | 3 | 6 | 2 |

At 0.9 or more, none was the component. The four that stood on or in it were Regensburg Cathedral
inside the legionary camp (82 m), the church of St. Johann im Mauerthale built on the watchtower
(19 m), the Niedermünster over the camp's remains (16 m), and the Palace of the Dukes of Burgundy
inside the Dijon climat (62 m). Nine of the ten readings of another place stood 157 m or more away;
the tenth, Bacharnsdorf 10 beside the watchtower built into no. 7, stood at 62 m. The one not
settled is Pöchlarn's east horseshoe tower and the Burgerturm, 168 m apart, most likely another
place. Under 0.7, six readings were the component itself (Cro de Granville for Rouffignac Cave, its
other name, among them). The maintainer decided on 2026-12-19, on #3139, to refuse at 0.9 and 150 m.

## Decision

**1. A candidate Jev reads as another place, with a confidence of at least 0.9, standing 150 m or
more from its component, is refused by the catalogue when nothing on its card speaks for it.** The
reading is the component-items question's own, as ADR-0264 decision 1 reads it, of a model the
refusal was measured on (jev-1.16.0) and the question version it was measured on. All of these
hold:
- no curator has answered it or taken it back;
- none of the card's warnings: its item holds no other part of the site, is no part of another
  site, and carries no reference of another component (#1944);
- none of the card's evidence for it: it is not exact (ADR-0141), carries no register code that
  agrees with the site's other candidates, was not found by the component's number under another
  inscription, and does not state it is part of the site under the component's own name (where the
  card says Jev disagrees with the evidence).

The distance keeps out the buildings that stand on or in a component, which Jev reads as another
place. A reading under the line, nearer than 150 m, of another model, or any other answer, stays a
curator's question.

**2. It is the catalogue's answer, written as ADR-0264 decision 2 writes one.** The *Find component
items* pass refuses it with the acceptances, wherever it runs (by an admin, after a World Heritage
run, over a new Wikidata copy), through the curator's writer with no curator, and the writer asks
the rule again under the site's lock for a refusal as for an acceptance. `answered_by_catalogue`
marks it, and its log row carries `catalogue: 'reading'`, so the history names it *The catalogue,
on Jev's reading*. The pass's closing line counts the refusals beside the acceptances.

**3. A curator takes the refusal back, and reads every refusal back.** The refusal's history row
offers its take-back, which opens the candidate again and marks it taken back, so only a curator
answers it again, as a confirmation taken back is (#1336). A curator's own refusal stays refused,
as before. Catalogue Checks lists every refusal the catalogue made, with its component, item,
distance and Jev's confidence, as a watch.

**4. This narrows ADR-0087 decision 1 again.** Jev's reading is still shown, never preselected, on
every card. ADR-0264 applies a sure *same*; this applies a sure *another place* standing apart, and
the answer is the catalogue's, never a person's.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Refuse at 0.9 with no distance | Four of fifteen were a cathedral, a church, an abbey and a palace standing on or in the component, which #1944 shows with a warning rather than refusing. |
| Keep every reading of another place a curator's question | A curator says "not it" to candidates Jev is sure of and a traveller's check agrees with, and the queue keeps them. |
| A line under 0.9 | Under 0.7, six readings were the component itself; between 0.7 and 0.9, three of ten stood on or in it and three were not settled. |
| Take jev-1.14.0's readings too, as ADR-0264 does | Its readings of another place were never read one by one; ADR-0264 applies only a model the line was measured on. |
| Read the refusals back in the admin's curation feed | The feed shows the act and not the reading or the distance that made it, and mixes it with curators' answers. |

## Consequences

**Positive:**
- A candidate standing apart that Jev is sure is another place leaves the queue at the next pass,
  and the curator's time goes to the readings that need it.
- Every refusal is named in the history and listed in Catalogue Checks, so a wrong one can be found
  and taken back.

**Negative / Trade-offs:**
- The line is read off fifteen readings. It holds only where nothing of the component stands 150 m
  or more from its point; a large component with a building far inside it could lose that
  building's candidate, which only reading the list back finds.
- A refusal Jev was wrong about loses the candidate until a curator reads the list. Pöchlarn's
  Burgerturm, most likely another place but not settled by any source, is refused by this rule.
- The rule rests on one model version and one question version. A new model, or the question
  worded anew, stops the refusals until the line is measured again on its readings.

## References

- Related ADRs: ADR-0087 (Jev suggests and a curator decides), ADR-0264 (the catalogue accepts a
  sure *same*), ADR-0141 (the catalogue accepts an exact candidate), ADR-0046 (identity is a
  curator's call)
- Related docs: `docs/tech/experiences.md` § Component items, `docs/tech/data-assertions.md`
- Issue: #3139 (the review and the decision), #3142 (the re-reading on jev-1.16), #1944
