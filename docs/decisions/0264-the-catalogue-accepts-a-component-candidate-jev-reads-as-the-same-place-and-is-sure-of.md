# ADR-0264: The catalogue accepts a component candidate Jev reads as the same place and is sure of

**Date:** 2026-12-17
**Status:** Accepted
**Built by:** #1408, #3138, #3139, #3142, #3179

---

## Context

A component of a serial World Heritage site with no Wikidata item gets candidate items from the
finder (#1272). The catalogue answers one kind of candidate itself: the point's own name within
50 m, with nothing to contradict it (ADR-0141). Every other candidate waits for a curator, and Jev
reads it when the card opens (ADR-0087). Its reading is shown and never applied.

On 2026-12-17 the catalogue held 361 open candidates and none of them was exact. Of the candidates
curators had confirmed, the catalogue's rule had answered 193 and curators 41. Jev had read 40 of
those 41 as the same place, and all 40 were right. Every deterministic rule left to the finder had
been measured, and none answered more.

The maintainer asked for every *same* reading to be checked, and to accept automatically if it held
no error. The *Find component items* pass then asked Jev about every open candidate (#1408, PR
#3130). The answers were 293 *same*, 30 *contains*, 27 *other*, 14 *part of* and 10 *unsure*.
Every *same* reading was checked by hand against the candidate's name, description and distance and
against the site, as a traveller would (#1408):

| Rule | Candidates | Not the component |
|---|---|---|
| *same*, confidence ≥ 0.5, nothing on the card against it | 229 | 9: three other objects nearby (two castles for caravanserais, a neighbouring Roman fort), four parts (a cave for its plateau), two wholes (the Weissenhof Estate for Le Corbusier's houses in it) |
| *same*, confidence ≥ 0.9, nothing on the card against it | 103 | 1: the Weissenhof Estate |

## Decision

**1. A candidate Jev reads as the same place, with a confidence of at least 0.9, is accepted by
the catalogue when nothing on its card speaks against it.** The reading is the component-items question's own, never the *Where is it?* card's
reading of the candidate as a hint, which asks where the component stands and was not measured.
All of these hold:
- no curator has answered it or taken it back, and no heritage register disagrees with it;
- its item holds no other part of the site, is no part of another site, and carries no reference
  of another component: none of the card's warnings (#1944);
- no other open candidate of its component is exact or read as the same place;
- its item is open for no other component of the site.

The *Find component items* pass accepts these after it has asked Jev (`acceptSureReadings`,
`SURE_READING`). A reading below the line, or any other answer, stays a curator's hint.

**2. It is the catalogue's answer, written as ADR-0141 decisions 2 and 4 write one.** It goes
through the curator's writer with no curator, and `answered_by_catalogue` marks it. A curator takes
it back as they would their own, and the catalogue never accepts a candidate taken back. Its log row
carries `catalogue: 'reading'`, and the history names it *The catalogue, on Jev's
reading*. The figures of how often curators agree with Jev leave it out, as they leave out every
catalogue answer.

**3. This narrows ADR-0087 decision 1.** Jev's reading is still shown, never preselected, on every
card. Above the line, with nothing against it, it is applied, and the answer is the catalogue's,
never a person's. The run asks ahead of the card for that reason (#1408), against ADR-0087's
rejected alternative of asking before a card opens. A pass asks at most 1,000 questions, about a
cent at the measured cost.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Accept from 0.5, the line the card's hint reads from | Nine wrong items in 229, three of them a different building. The maintainer's condition was no error. |
| Keep every reading a hint | A hundred components wait for a curator to confirm what Jev and a traveller's check agree on, without their picture until then. |
| Accept only the reasons a deterministic rule could check | Every such rule was measured on these candidates, and none answers more (#1944). |
| A line above 0.9 | At 0.9 the one imprecision is a whole for its part, which a traveller who visited the estate also visited. A higher line drops right answers and not that one: Jev read it at 0.98. |

## Consequences

**Positive:**
- On the development catalogue, about a hundred components take their item, picture and
  description at the next pass, and the queue keeps the candidates a curator has to read.

**Negative / Trade-offs:**
- A whole can be recorded for its part, as the Weissenhof Estate was in the measurement, and a
  wrong item could be recorded where Jev is sure and wrong. Each is the catalogue's answer, named so
  in the history, and a curator takes it back from there.
- The rule rests on one measurement of one model version (jev-1.14.0), and accepts only that
  model's readings (`MEASURED_MODEL`) to the question version it was measured on
  (`MEASURED_QUESTION`). A reading of a new model, or any reading once the question is worded anew,
  stays a hint until the line is measured again on it.

## References

- Related ADRs: ADR-0087 (Jev suggests and a curator decides), ADR-0141 (the catalogue accepts an
  exact candidate), ADR-0046 (identity is a curator's call)
- Related docs: `docs/tech/experiences.md` § Component items
- Issue: #1408
