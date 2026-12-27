# ADR-0259: A part statement toward a place with parts is read at any distance, and answered within 10 km

**Date:** 2026-12-16
**Status:** Accepted — decision 4 narrowed by [ADR-0263](0263-two-components-of-one-site-are-kept-apart-and-a-section-of-a-site-holds-its-components.md): only two components of one site are kept apart, and a section of a site by a statement holds the site's components; decision 5 narrowed by [ADR-0269](0269-a-curator-certifies-a-groups-complete-list.md) for explicitly certified groups; the words "? of 182" replaced by [ADR-0338](0338-a-visit-that-names-no-part-says-some-of-its-places.md)
**Narrows:** [ADR-0150](0150-wikidatas-part-of-answers-a-near-pair.md) decision 1 (which pairs a
statement answers); [ADR-0218](0218-a-record-states-its-shape-and-its-pin-is-derived-from-what-it-holds.md)
decision 14 (a Wikidata part statement proposes the question: built, and the pass's answer bounded)

---

## Context

ADR-0150 answers *part of* only on a pair the pairing pass formed: near pins with alike names, or
two outlines that hold each other. The pass leaves every serial object out (`pairableSql`), so a
statement toward a whole shown by its parts is never read. Hadrian's Wall (Archaeology, Q57357)
states P361 "part of" toward Q4147903, the item on the Frontiers of the Roman Empire (UNESCO 430,
420 parts). The two stand apart in England's list, and a tick on the wall counts nothing toward the
site (#3073; queue #2458, exit criterion 3). The wall's nearest place of the site is the Grindon
School Roman temporary camp, 214 m off, whose name is nothing like the wall's.

ADR-0218 decision 14 lists "a Wikidata part statement between the two records' items" among what
proposes the question, and says that toward a record that already has parts the pass answers it.
Nothing builds the first half, and the second has no bound.

On the development catalogue on 2026-12-16, 288 statements toward a place with parts formed no
pair. Each was read by hand, by the distance from the part to the nearest catalogued place of the
whole, read only:

| Distance | Pairs | Right | Wrong | Doubtful |
|---|---|---|---|---|
| < 3 km | 243 | 243 (a few are twins, not parts: Tarraco) | 0 | 0 |
| 3–10 km | 24 | 21 (Angkor's temples, Chirk Aqueduct, El Torcal, Solovetsky Monastery) | 0 | 3 (Sarmada, Freedom Park, a twin of Angkor) |
| ≥ 10 km | 21 | 13 (the Okinoshima sites, the Inca Trail, the Antonine Wall, the Tusi sites) | 5 | 3 (Cyrrhus, Kalkar in the Frontiers, the Varaha cave's far pin) |

The five wrong pairs all lie beyond 10 km:
- St Simeon Stylites and Jebel Wastani in Crac des Chevaliers (Crac's record carries Q15604681, the
  item the Ancient Villages of Northern Syria's parts state);
- Saalburg in the Lower German Limes (1631 is also on Q1265889, the Limes Germanicus as a whole);
- Ebla in the Ancient Villages of Northern Syria (1348 is also on Q393841, the Dead Cities);
- the Taishi Que Gates in Mount Wutai, 491 km off, a plain Wikidata error.

Four of the five come from a World Heritage id that Wikidata puts on an item other than the site,
which a site's items take with every item carrying its id. A 3 km bound stops the same five and
also sends 21 right pairs to a curator. The distance reads long where the catalogue holds few
places of the whole: Angkor holds 3, so its temples read 3 to 7 km.

ADR-0246 decision 3 holds that a part a statement or a curator claims makes "Part of X" and
counts the visit, and nothing else. `leafCountSql` still counted every offered leaf of a listed
whole: Hagia Sophia, written as a part of the Historic Areas of Istanbul, would count as one more
place beside the four areas the list names, and Hadrian's Wall, a leaf of the Frontiers once it is the site's part, "… of
420" over the 419 the list names. Dev already held 82 such leaves under 66 sites.

## Decision

**1. A Wikidata part statement proposes a pair at any distance where the whole has a part**
(`found_by = 'statement'`, `statementPairsSql`): a best-ranked P361 from the part's item to an item
the whole carries, or a P527 back, whose id can key the part's record. The pair keeps the statement
it was found by (`found_statement`), so the card says it without reading the workbench (ADR-0124).
Toward a place with no part it proposes nothing: the series check asks such a place, one question
per would-be whole (ADR-0250), so 182 stretches of one wall make one question and not 182. A pair a
near rule or the shared item finds is asked as they find it.

**2. The pass answers it *part of* only within 10 km** (`STATEMENT_ANSWER_REACH_M`), measured
between the nearest places of the two: a pin of the place's own or of one of its offered leaves.
Farther, it waits on the near-places card for a curator, with the statement and the distance. The
bound is not the near rules' widest reach (`WIDEST_REACH_M`, 3 km), which stays. ADR-0150 decisions
2 to 4 hold for both: what the answer records, the history and the take-back. This departs from one
rule of the target model (`docs/research/2026-11-28-catalogue-target-model/`), which leaves a
Wikidata part-of answer to a curator: this decision answers it within 10 km.

**3. A part is read by the items it claims, or, as a serial object, by the item its own record in a
kind is keyed by** (`partItemSql`). The relation is then the same whether a curator made the part a
group before the statement was read or after (ADR-0255 decision 1).

**4. No statement pair is proposed while the part has an open near pair with a place below the
whole** (`waitsOnTwinSql`), since "the same place as one of its parts" is decided first: two parts
of one whole are never merged (ADR-0203 decision 4). Avebury stands 0 m from its own component of
Stonehenge, Avebury and Associated Sites. Nor is one proposed where the part is already below the
whole, or the whole below the part, at any depth, or where a curator separated the two. Nor between
two places that are parts of one whole, at any depth (`partsOfOneWholeSql`): two such places are
never part and whole of each other. Lokrum Island and the old town are both components of the Old
City of Dubrovnik, and Lokrum's P361 toward Q910661, an item the old town carries, would otherwise
make the island a part of the old town 1.6 km away. The same holds for the order the pass writes
in: a place whose item states P361 toward a whole and toward a whole below it is found with both in
one round, while neither record stands, and the writer keeps the first pair
written (by batch, then by proposal) and writes the other no more, since the place then stands below the other whole through the first, or
beside the other whole's part under one whole (`keptApartSql`, which the answer and the writer both
ask). A church whose item states P361 toward the Old City of Dubrovnik and toward its old town is a
part of one of them, and its card reads "Part of" once; the other pair is no longer proposed.

**5. A listed whole's N counts the places its list names, stored** (`whole_counted_places`, written
from `whole_counted_expected()`), the target model's `whole_leaves`. From each site in the whole's
line (the whole, a whole above it, a place below it) the count walks down the edges a list makes: a
component and, from a cast group itself, its casts. It goes through a part of shape `none` that
holds components of its own and stops at any other part, which counts as one (ADR-0218 decision 2).
It never walks an edge a Wikidata statement or a curator claims, which ADR-0246 decision 3 lets
count the visit and nothing else. An edge is a component only where a World Heritage components
record makes it (`part_claim_reason()`): a curator who moves a list line moves that record, and a
part a curator adds alone is a curator's claim. Each counted place is stored with the whole's
leaves that stand for it, so a component a curator made a group of three chapels is one place,
and a listed place stated part of another listed place counts beside it: Pompei counts Herculaneum
and the theatre statements put inside it, 7. A traveller's k counts the same places, a place being
visited when it or a place under it is. A whole has a "k of N" exactly when that N is one or more
and it is no cast group (`countedWholeSql`), and a part's card names the whole's places on the same
test. Hadrian's Wall, once a curator makes it a group of the 182 stretches the Frontiers list, reads
"? of 182" after a direct tick, and the Frontiers count 420.

**6. No migration answers pairs.** Migration 328 widens the `found_by` vocabulary and adds the
statement's column; `PAIRING_RULE_VERSION` goes to 11, and the first drain pairs the catalogue again
(ADR-0150 decision 5).

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Answer every statement toward a place with parts at any distance | Writes St Simeon in Crac, Ebla in the Ancient Villages and the Taishi Que Gates in Mount Wutai without a word from anyone, and a visit there would count the wrong site |
| Answer within 3 km, the near rules' widest reach | Stops the same five wrong pairs and also sends 21 right ones to a curator, Angkor's temples among them: no pair between 3 and 10 km was wrong |
| Propose statement pairs toward places without parts too | 1,391 pairs toward 310 places on dev: one question per stretch of a wall. The series check asks one question per place |
| Fix Hadrian's Wall by hand | The same gap holds 288 pairs, and a curator's word is lost on every refill |
| Pair a serial object by its parts' pins in the near rule | Still needs alike names: the wall's nearest stretch is the Grindon School Roman temporary camp |
| Keep counting a claimed part in a listed site's N | Hagia Sophia would read as a fifth area of Istanbul's four, a completeness no list stands behind (ADR-0246 decision 3) |

## Consequences

**Positive:**
- Hadrian's Wall becomes a part of the Frontiers of the Roman Empire on the first drain, 214 m from
  its nearest stretch. Once a curator answers its series question with the 182 stretches, a direct
  tick reads "? of 182".
- Of the 288 pairs on dev, 267 stand within 10 km and are answered where no twin question or part
  rule holds them back; 21 stand beyond and wait for a curator, each with the statement and the
  distance on the card. The read of every statement costs 0.34 s over the catalogue.
- A claimed part no longer raises a listed site's N, so the count of a World Heritage site is the
  count of its list.

**Negative / Trade-offs:**
- A wrong item on a whole within 10 km is still written, as a wrong P361 between near places always
  was (ADR-0150). Such an answer is taken back from the history.
- A whole of claimed parts only (the marketplace of Bremen) and a listed site's claimed part read
  no count of their own, as before; the visit counts and the total does not.
- A statement that arrives with a later subset build marks no place. The drain notices the newer
  build (`experience_pairing_rule.statements_build_id`) and re-pairs the places of every statement
  pair once, so the new statement is read at the next drain.

**Amended in its accepting pull request (#3083):** decision 5 counts places rather than leaves.
Counting leaves let a component a curator made a group of k places add k to its site's N, and the
line on a part's card read a test of its own that disagreed with the count: Stonehenge, Avebury and
Associated Sites, whose two areas hold their monuments by statements, read "of 2" while its areas'
cards named no count.

**Amended again in the same pull request, 2026-12-16:** decision 5 stores the count, walked over
the list's component and copy edges and stopped at a part with a shape of its own, and decision 4
pairs no two places of one whole. The first text counted, at every read, each component of a site
in the whole's line, over whatever edges lay below it. That departed from the model, whose leaves
are walked over component, member and copy edges only, and it made every read walk the parts: once
statements put churches far apart inside the Old City of Dubrovnik's old town and its shape became
`none`, the count had to ask again on each read where the old town ends. The stored rows are
written where `whole_leaves` is written, and also when a part's shape crosses `none`; a traveller's
visited places read in 2.3 ms against 6.6 ms on main over the same catalogue.

**Amended once more in the same pull request, 2026-12-16:** decision 4 holds for the order of the writes
as well as for the pairs found. The first text refused a pair that two places of one whole make only when
the proposal was found, so two pairs found together, a place's statements toward a whole and toward a
whole below it, were both written one after the other, and the place became a part of both.

## References

- Narrows: ADR-0150 decision 1, ADR-0218 decision 14
- Builds: ADR-0246 decision 3 (a claimed part counts the visit and nothing else)
- Related ADRs: ADR-0124, ADR-0203, ADR-0206, ADR-0250, ADR-0255
- Related docs: `docs/tech/experiences.md` § Review Queue (*A part statement toward a place with
  parts, at any distance*), § User visits
- Issues: #3073, #2458
