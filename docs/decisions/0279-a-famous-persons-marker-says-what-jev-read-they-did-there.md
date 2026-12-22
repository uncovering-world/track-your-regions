# ADR-0279: A famous person's marker says what Jev read they did there

**Date:** 2026-12-22
**Status:** Accepted — decision 1 narrowed by [ADR-0280](0280-a-famous-persons-marker-says-when-they-were-there-in-a-list-too.md): the one call asks for the years too

---

## Context

ADR-0277 admits a marker of a famous person's life, and its decision 5 lets Jev's reading of the
inscription admit it with no curator's yes. The card then read "Commemorates: Ada Lovelace", which gives a
traveller no reason to walk there. #1884 asks for the card to say what happened: "Albert Einstein lived here".

OpenStreetMap holds that only as the inscription, in the marker's own language. ADR-0277 measured that
words alone do not tell it: a vocabulary in 12 languages takes a quotation for a home. About 630 markers
are admitted at once, too many to ask a curator about one by one.

ADR-0087 decision 1 says an answer of Jev's is shown to a curator and never applied. ADR-0277 covers the
admission, not a second reading that a visitor sees in words.

Measured on 2026-12-22 on jev-1.16.0, over the 631 inscriptions read as part of a life:

- On 70 drawn at random and read by hand first, all five acts below were right on 64. Four lack an act. Two
  say *lived* where the inscription does not: Giacomo Leopardi's in Naples, where he died, and Georg Ohm's.
- 45 of the 631 name no act.
- Seven were read as *near*, all rightly. The questions were worded on these same inscriptions.

## Decision

1. **The card says what Jev read, with no curator asked.** Of each person a marker is admitted for, Jev
   answers six yes/no questions in one call: were they born, did they live, study, work or die at the place,
   and does the inscription speak of somewhere near it. A yes counts at 0.6 or more. As in ADR-0277, it is a
   run's reading of a source and no answer to a curator's queue, so ADR-0087 decision 1 stands.
2. **The words are ours.** The acts are a closed list, and the line is worded from it: "Elin Pelin lived,
   worked and died here", "Ada Lovelace lived near here". No text of Jev's is shown.
3. **The inscription stands under the line,** in its own language, so a reader can check the claim.
4. **What is not sure is not said.** With no act read, the card says "A place in the life of J. R. R.
   Tolkien". An answer that did not come changes nothing on the card.
5. **The acts decide nothing else.** They admit, refuse and rank no marker.
6. **A curator's word wins.** A curator's own *Commemorates* list replaces the line and is kept from later
   runs. Correcting the acts and the inscription themselves is the next slice of #1884.
7. **A change of the questions, of the line of 0.6 or of the model is measured again** on inscriptions read
   by hand before it ships.

## Alternatives Considered

| Alternative | Pros | Cons | Why rejected |
|---|---|---|---|
| Show the inscription alone | Nothing can be misread | Bulgarian, Hungarian or Georgian tells most visitors nothing | The card has to say why to come |
| A curator confirms each line | No wrong line is seen | About 630 questions, for a mistake the inscription under the line shows | The cost is out of proportion to the harm |
| A vocabulary of verbs per language | No model | Takes a quotation for a home (ADR-0277) | Measured worse |
| One question with the acts as its options | One answer | A person who lived, worked and died there gets one act of three | The line would be incomplete by design |

## Consequences

**Positive:**
- A visitor reads in one line why the place matters, whatever the language of the marker.
- About 3 cents for all the markers, and nothing for one whose inscription did not change.

**Negative / Trade-offs:**
- About 3 lines in 100 say an act the inscription does not, and about 6 in 100 leave one out.
- Until the next slice, a curator who finds a wrong act can only replace the whole line.

## References

- Related ADRs: ADR-0087, ADR-0139, ADR-0277
- PR / issue: #1884, #3321
