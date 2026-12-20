# ADR-0272: The World Heritage list answers two of its components a near pair joins: two places

**Date:** 2026-12-19
**Status:** Accepted
**Built by:** #3162, #3206
**Narrows:** [ADR-0046](0046-a-place-is-ours-to-identify-and-a-merge-is-confirmed-by-a-curator.md)
decision 4 (a probable merge is a proposal a curator confirms or refuses);
[ADR-0150](0150-wikidatas-part-of-answers-a-near-pair.md) decision 2 (the catalogue's answer to a
near pair is *part of*, from a statement)

---

## Context

The near-places pass proposes two places whose pins stand within the pair's reach and whose names
are alike (ADR-0046 decisions 2 to 4, ADR-0120). A curator answers *one place*, *two places* or
*part of*. Many such pairs join two components of one serial World Heritage site. Their names
differ by a number, and many of their pins are one rough point the list gives for several lines.

On the development catalogue on 2026-12-19 the queue held 1,383 open pairs on 560 cards. 901 of
them joined two components of one site, on 226 cards:

| Site | Pairs | At 0 m |
|---|---|---|
| Rock Art of the Mediterranean Basin on the Iberian Peninsula (874) | 652 | 528 |
| Dilmun Burial Mounds (1542) | 56 | 0 |
| Frontiers of the Roman Empire, its Lower German Limes, Danube Limes and Dacia (430, 1631, 1608, 1718) | 111 | 23 |
| Fujisan (1418), the ponds of Oshino Hakkai | 19 | 0 |
| 34 other sites | 63 | 14 |

Barranc de l'Infern alone is one card of 120 pairs: sixteen rock shelters, every one at the same
rough point (`reported_location_rough = 'shared'`), each with a Wikidata item of its own. A
distance between two shared rough points measures nothing.

Two decisions already settle most of the question. ADR-0203 decision 4 refuses a merge of two
parts of one whole: two lines of one list are two places on the ground, and a line read twice is a
catalogue error a repair removes. So *one place* is never an answer to such a pair; the card does
not offer it and the backend refuses it. ADR-0263 decision 1 keeps two components of one site
apart from any Wikidata statement. What is left to a curator is *two places* or *part of*.

Every such pair was read, read-only, against three signals that could make it more than two lines
of one list:

| Signal | Pairs it holds back |
|---|---|
| The two places hold one Wikidata item | 4 |
| A part statement (P361 or P527, not deprecated) between their items, either way | 0 |
| Names alike once standalone numbers are set aside | 614 |

The four that share an item are worth a curator's look: Wikidata's Q43128537 carries both 874-273
(*Cova de l'Arc*) and 874-281 (*L'Arc*), which may be one cave listed twice. The name signal
removes the wrong pairs: the 614 are the numbered siblings, *Abric I* beside *Abric II*, the
clearest two places of all. Two lines that carry one name stand at points of their own, 31 to 227 m
apart (the Mansaf and Gyzylja Gala caravanserais, *Wien – Legionslager Zentralbereich*, three
*Group shelter type P* of the Dutch Water Defence Lines); only *Vețel – Micia / Grădiște* shares a
rough point. Barranc de l'Infern's *Conj. 3 abrigo IIl* (874-197) is a typo for Conj. 4's shelter,
and its item differs from 874-190's.

Five pairs between two components had been answered: one *two places* by a curator (Haltwhistle
Burn 1 and 4) and four *part of* by the catalogue from Wikidata, before ADR-0263: the Old Turkish
Bath of the Hüdavendigar Külliye, the Theatre of Herculaneum, the bath-house of Ravenglass Roman
fort, and Abrigo II of the Fuente de la Arena beside Abrigo I. Each of the four has a part
statement between the two items, so the statement signal holds every one of them back.

The maintainer's verification on #3162 (2026-12-19) asked for a rule the catalogue answers, shown
in the history with a take-back, rather than pairs started collapsed.

## Decision

**1. The World Heritage list answers *two places* to an open near pair whose two places are
components of one site under distinct references**, where nothing ties them further:
- each place is a component of the site (`experience_parts`, reason `component`), and each holds
  its record of World Heritage components in it, under a reference of its own;
- the two hold no Wikidata item in common (`place_identifiers`);
- no part statement, P361 or P527 and not deprecated, runs between their items, either way, in the
  local subset;
- the pair was found by names (`similar` or `words`), not by one outline, and no curator took its
  answer back.

Names and distance are not read: the list's two references say more than either. The answer waits
while the local Wikidata subset holds no build, since the two signals that hold a pair back are
read there.

**2. The near-places drain gives the answer right after Wikidata's** (`answerComponentsApart`,
`componentsApartSql` in `services/sync/componentPairs.ts`), in the same batch and under the same
pair lock, so a pair a curator is answering at that moment is skipped. A new pair is answered as it
is found. `PAIRING_RULE_VERSION` goes to 13, so the first drain answers the pairs already open.

**3. It is the catalogue's answer, written as ADR-0150 decision 2 writes one.** The pair's
`answered_by` is null and `answered_by_catalogue` marks it. The schema check that held a catalogue
answer to *part of* with a statement now admits *two places* with no statement. The
`merge_proposal_answered` row names no curator, carries `catalogue: 'world-heritage-list'`, the
site and the two references, and reads *The catalogue, from the World Heritage list*.

**4. A curator takes it back from the history**, as any *two places* (ADR-0150 decision 4). The pair
is open again and marked, and the list never answers it again. *Part of* is then the curator's to
give.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Start such pairs collapsed on the card (#3162 as first written) | Open pairs nobody sees are curator work hidden from view, still counted and never answered |
| Do not propose such pairs at all | Nothing in the history says why two near look-alikes were never asked, and nothing can be taken back. The answer costs one history row a pair and keeps the decision visible |
| Require the names to differ once numbers are set aside | Keeps the 614 numbered siblings, every shelter of Barranc de l'Infern among them, which are the clearest two places |
| Read distance, or require shared rough points at 0 m | The references decide it at any distance. A rough point measures nothing, and the pairs at distinct points are distinct lines too |
| Answer the four that share an item as well | One of them may be a cave listed twice, which is a repair, and the other three are what a curator's *part of* is for |
| Answer *part of* where a statement says so | ADR-0263 keeps two components of one site apart from statements: the measured ones are wrong too often (Lokrum, the Temple of Luxor) |

## Consequences

**Positive:**
- On the development catalogue the first drain answers 897 of the 901 pairs. 220 of the 226 cards
  leave the queue, and the queue goes from 1,383 pairs on 560 cards to 486 on 340.
- Jev is no longer asked about pairs whose answer the list gives.

**Negative / Trade-offs:**
- Two components that are a whole and its part on the ground, with no statement saying so, read
  *two places* until a curator takes the answer back and answers *part of*. A visit to the part
  then counts toward the whole.
- The answer stands if a shared item or a part statement arrives later, as a Wikidata answer stands
  when its statement goes. A curator takes it back from the history.
- Each answer is one history row on the pair's lower place: a shelter of Barranc de l'Infern lists
  up to fifteen.

## References

- Narrows: ADR-0046 decision 4, ADR-0150 decision 2
- Related ADRs: ADR-0203 (two parts of one whole are never merged), ADR-0260 (the World Heritage
  list answers a series question), ADR-0263 (two components of one site are kept apart from
  statements), ADR-0264
- Related docs: `docs/tech/experiences.md` § Review Queue (*The World Heritage list answers two of
  its components*)
- Issue: #3162
