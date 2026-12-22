# ADR-0277: A marker of a famous person's life enters on the person's fame

**Date:** 2026-12-22
**Status:** Accepted — decision 1 narrowed by [ADR-0281](0281-famous-peoples-places-are-a-kind-named-by-what-happened-there.md): the places are a kind of their own; decision 5 narrowed by [ADR-0294](0294-a-photo-says-what-a-marker-without-words-marks-and-a-place-of-study-alone-is-out.md): a marker without an inscription is read by a photo beside it

---

## Context

Monuments & memorials admits a place on the place's own fame. A plaque where Albert Einstein worked, or
where Franz Kafka was born, is little known itself, and usually has no Wikidata item. The kind misses it,
though a traveller who cares for the person would walk to it (#1884).

What was measured for this decision
([the report](../research/2026-12-22-whose-life-places-a-traveller-would-look-for.md)):

- **Reading alone names the wrong people.** Ranked by Wikipedia readers near their birthplace, people were
  judged as a local would judge them over 21 areas. Locals would accept 4 lists of 21: Slovenia lost
  Prešeren, Scotland lost Burns.
- **Whom a place honours names the right ones.** Counting the monuments, streets and schools given to a
  person near their birthplace finds 86 of 117 names from banknotes and guides. Reading finds 45.
- **Words in an inscription do not say what happened there.** A vocabulary in 12 languages takes a
  quotation for a home, and misses a school.
- **The genre is European.** Of the life places found, 124 of 127 for the world list are in or around Europe.

## Decision

1. **A marker enters Monuments & memorials when it marks a place of a listed person's life.** The person was
   born, lived, studied, worked, created a work or died there. A visit, a speech or a night's stay does not
   count, nor does a grave. A marker is a plaque, a stone, a stele or a tablet: what was made to
   commemorate (ADR-0131). A building that is a former residence belongs to the proposed Famous people's
   places kind.
2. **Two lists decide who counts, and they are committed data** in `db/famous-people/`: `people.jsonl` names
   each person and their list, `left-out.jsonl` whom decision 4 leaves out and why, `waiting.jsonl` whom
   decision 3 holds back.
   - **World:** the 500 people read nearly everywhere. Their markers carry a badge. 38 Wikipedia editions
     are grouped into ten parts of the world, and a person's score is their third-worst part, so no single
     language lifts anyone.
   - **Local:** everyone honoured at three or more places within 300 km of their birthplace. Their markers
     carry no badge. No region is topped up where nobody qualifies.
3. **A person enters the world list two years after their death.** A death is read about everywhere for
   months. Without the wait, 23 of the 500 are recent deaths. Living people are on neither list.
4. **Three questions leave a person out of both lists.** A marker says that a person lived here, and is not
   an honour, so the test is the place and not the person's virtue.
   - Known for the crime itself: the leaders of the Nazi and fascist regimes, organisers of genocide,
     terrorists, murderers, gangsters, sexual predators. Out.
   - Any other ruler with mass deaths to answer for, where no guide sends visitors to a home, museum or
     mausoleum of theirs. Out.
   - Honoured openly nowhere today. Out.

   Hitler and Pol Pot are out by the first question, Mobutu by the second, Nicolae Ceaușescu and Eva Braun
   by the third.
   Lenin, Mao, Stalin, Khomeini, Kim Il Sung and Kim Jong Il stay.
5. **Jev reads the inscription.** It answers one closed question: was the marked place part of the
   person's life, was the person only there briefly, or are they merely honoured there? An answer of "life"
   at 0.6 or more admits the marker with no curator's yes, one marker per person within 150 m. It is a run's
   reading of a source and no answer to a curator's queue, so ADR-0087 decision 1 stands. ADR-0201 asks two
   models, since there a model names whom a place honours. Here OpenStreetMap already names the person, and
   Jev only picks one of three offered answers.
   On a list the question was not worded on, 44 of 45 random answers were right, and the wrong one stood at
   0.31. A curator can still refuse any marker.
6. **A marker is keyed by its OpenStreetMap object,** in a source of its own, since it has no Wikidata item.
   World Heritage components are already keyed by an identifier of their own source.
7. **The lists are computed again once a year,** from the dumps, and the change is read as a pull request.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| 150 or more Wikipedia editions, for everyone | Editions count stubs: a footballer with 182 editions is read in 3. |
| The ten most read of each country | It needs a list of countries, and any such list is contested. |
| The ten most read within 300 km, and the three within 100 km | Locals would reject 11 of 21 lists. |
| Fill a region where few are honoured with its most read | A region without a famous person is no reason to name one. |
| Wikidata's *convicted of* to find villains | It also names Jesus, Galileo, Joan of Arc and Alan Turing. |
| Leave out everyone who is both honoured and condemned | It removes 60 national heroes and revolutionaries, Vasil Levski and Emiliano Zapata among them. |
| A curator's yes for every marker | About 600 cards for a reading that errs once in 45. |

## Consequences

**Positive:**
- About 127 markers of 76 world-famous people and 487 of 380 local ones become places a traveller can find.
- Who counts, and who was left out and why, is read in one file.

**Negative / Trade-offs:**
- The door is European until the markers of the Philippines and Argentina, and the Famous people's places
  kind, are added.
- 648 markers carry no inscription and stay out, Einstein's stone at Haberlandstraße 8 among them.
- A badge on Stalin's birthplace offends many. The card says who the person was and that they lived there,
  and praises nobody.
- Questions 1 and 3 of decision 4 are judgements. The guide of question 2 is English Wikivoyage alone.

## References

- Report: [2026-12-22](../research/2026-12-22-whose-life-places-a-traveller-would-look-for.md)
- Related ADRs: ADR-0082, ADR-0087, ADR-0131, ADR-0178, ADR-0201
- PR / issue: #1884
