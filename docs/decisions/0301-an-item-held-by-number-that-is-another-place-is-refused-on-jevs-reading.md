# ADR-0301: An item held by number that is another place is refused on Jev's reading

**Date:** 2026-12-23
**Status:** Accepted — decisions 2 (the names told) and 3 (one reading) narrowed by [ADR-0305](0305-an-item-held-by-number-is-refused-only-on-two-sure-readings.md)

---

## Context

A part of a World Heritage site takes the Wikidata item that states its number (ADR-0088), and with
it a picture, a subtitle and an article. ADR-0298 stopped believing a number that the site's own
list contradicts. The list is silent where the item is a place outside it. Trelleborg in Denmark,
1660-004, holds the ring fort of Trelleborg in Sweden, 119 km away. St. Wiperti in Quedlinburg,
535-002, holds the church of St. Servatius, 460 m away.

Distance alone does not tell: about 580 parts stand over 1 km from their item, and most items are
right. A person tells from the names, the countries and the neighbours, so Jev was asked. It read
all 1,600 parts whose item stands more than 100 m off or states no coordinate, on the development
catalogue on 2026-12-23 (jev-1.16.0).

| Measure | First question | Question adopted |
|---|---|---|
| ADR-0298's 26 wrong numbers refused at 0.9 or more | 19 | 26 |
| Trelleborg and St. Wiperti refused | 0.96, 0.95 | 0.99, 0.99 |
| Refusals beyond the 26, each read by eye | 12 | 14 |
| Right items among those | 2, and 3 arguable | 2, and 3 arguable |
| Wrong items in a random 100 of the suspicious kept ones | 0 | 2 |

The two right ones are segments of the Inca road, 1459-005 and 1459-061, whose items stand 2 km off.
No right item with 20 or more Wikipedia editions was refused. The adopted question was tuned on
these same parts, so the hundred was drawn anew after its last change, and the first run is read by
eye too.

Two more things were open. A refusal did not hold against a number: an item a curator refused for a
part, or took back from it, came again when Wikidata wrote the part's number on it (#3428). And a kind's record that had
joined a part by the wrong item stayed there: Archaeology's record of the Swedish fort was on the
Danish part (ADR-0298 decision 4).

## Decision

**1. Jev is asked whether an item a part holds by its number is that part**, where the item stands
150 m or more from it or states no coordinate. It is asked in a World Heritage run and in *Find
component items*, under the switch, the cap and the stops of the candidates' question (ADR-0264).

**2. It is a question of its own.** Its facts are fields: what the List says of the site, the two
lines on each side in the list, the three components nearest to the item, the item's names in up to
eight forms, and both countries. Jev is not told the World Heritage numbers, since the number is what
is in doubt. An answer is kept under all it was told, so an unchanged part is not asked again.

**3. An item read as another place at 0.9 or more is refused for the part by the catalogue**, as
ADR-0271 refuses a candidate: no curator is named, the history says it was Jev's reading and how
sure it was, Catalogue Checks lists it, and a curator can take it back. Only the model and the
question measured are acted on.

**4. A refusal outranks a number.** The run does not give a component an item that a curator or the
catalogue refused for it, or that a curator took back from it. The refusal is found by the component
and the item. It is about one line, and puts no other number of the site in doubt.

**5. The part gives back what the item gave it**, as ADR-0298 decision 4 says, and is searched again
in the same run.

**6. The kinds' records that joined the part by such an item leave it for one place of their own.**
This holds for an item refused, and for a number not believed under ADR-0298. An item refused on
Jev's reading is refused in the same transaction. The part gives back the picture, the subtitle and
the article. Where those kinds were its last, the part also loses what they alone had written: names
in other languages, tags, website, makers, whom it commemorates, and periods. A curator's separation
does the same, and taking either back returns them.

Visits stay on the part, and each visitor is asked once, as after a curator's separation (ADR-0144).
The catalogue leaves no word about the item. The refusal is what keeps the two apart: the join of
places that claim one item leaves a refused item out.

**7. A curator's word stands.** The catalogue does none of this where a curator chose the item, said
it is the part, or put the two places together, whichever of them kept its id. Such a word given
after a refusal outranks it. Once a curator takes a refusal back, the number gives the item again
and the catalogue never refuses it for that part again.

ADR-0298's own rule stays. It needs no Jev and no local Wikidata copy, and it works inside the run
itself, so those parts are right on an installation without either.

This narrows ADR-0088 decision 1, and ADR-0298 decisions 4 (the kind's record) and 5 (why a part has
no item).

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Refuse by distance | Most of the 580 parts over 1 km from their item are right. |
| Look for a nearer, better named item | It found 50 pairs, among them Mycenae, Prague and Pergamon, which hold the right item. |
| The first question, prose with the facts of the candidates' question | It told Jev about Roman forts for every site and nothing about the site itself. It missed 7 of the 26. |
| Tell Jev that an item in another country is never the component | Segments of the Inca road run along borders. It refused two right ones with certainty, so the country is given as a fact. |
| Leave the refusals to a curator | 14 cards for a mistake nobody asked about, while travellers see the wrong place. |
| Keep every held item as a candidate row | 1,400 rows of questions no curator is asked. Only a refused item gets one. |

## Consequences

**Positive:**
- Trelleborg stops showing the Swedish fort in the run that reads it. The search then finds
  the Danish fort's item under the part's own name, 7 m away.
- A curator's *no* holds whatever Wikidata writes later.

**Negative / Trade-offs:**
- Some right items are refused: two or, counted strictly, five of the 14. The part then shows its
  site's picture, and nothing wrong.
- Some wrong items stay. El Silencio in Costa Rica, 1453-003, keeps a village of the same name 235 km
  away, read at 0.51.
- A part that keeps another kind keeps what the one that left had written. The next run of the kind
  that stays writes the names, the tags and the website anew. A period the source that left had
  written stays, as after any separation, until a curator changes it.
- The first pass has about 1,400 questions and stops at its cap of 1,000, so the last of them wait
  for the next run.
- Without Jev, or without the local Wikidata copy, nothing new is refused.

## References

- Related ADRs: ADR-0046 decision 2 (one item, one place), ADR-0088, ADR-0144 (separation), ADR-0264
  and ADR-0271 (answers on Jev's reading), ADR-0287, ADR-0298
- Related docs: `docs/tech/experiences.md` § UNESCO, § Component items
- Issues: #1944, #3428
