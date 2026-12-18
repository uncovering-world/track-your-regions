# ADR-0266: A thin group raises the surroundings tier's editions and readers lines instead of closing them

**Date:** 2026-12-18
**Status:** Accepted
**Built by:** #3094

---

## Context

The surroundings tier measures a place the world bars left out against its neighbours: the places
of its own density within 150 km
([ADR-0181](0181-the-surroundings-tier-measures-a-place-against-neighbours-of-its-own-density-within-150-km.md)).
[ADR-0175](0175-a-place-kind-admits-by-quantiles-of-its-own-pool.md) decision 3 reads its editions
and readers tests "in an area of at least 25 places", and ADR-0181 kept those floors. Under 25
places both tests are not read at all. A place no guide uses then has no way in, however far it
stands out among its neighbours.

The floor's purpose is
[ADR-0171](0171-a-global-sources-regional-tier-measures-a-place-against-what-lies-within-50-km.md)
decision 3: "a floor keeps the fifth church of a group of five from being a top". But a hard floor
is a cliff. When the Skyscrapers kind joined the pool on 2026-12-16, four neighbours of Santa Cruz
de la Sierra's cathedral district fell outside its density band. Its group went from 28 places to
24, and the next runs refused the Cathedral Basilica of St. Lawrence and Plaza 24 de Septiembre,
the first two places any visitor sees there. Nothing about either place had changed. Cartagena's
cathedral and Old Boots entered the other way, as their group went from 22 to 26 (#3094).

The floor of 25 was also fitted on 50 km circles (ADR-0171) and never measured again when ADR-0181
made the group a density band. Of the 52,097 places the cut measures, 1,046 sit in a group under
25.

The change was measured by ADR-0175 decision 5's four steps. The report is
[2026-12-18 — The surroundings floor in thin groups](../research/2026-12-18-the-surroundings-floor-in-thin-groups.md).

## Decision

This narrows ADR-0175 decision 3's group floors of the editions and readers tests, as ADR-0181
restated them. The rest of decision 3 stands. So do ADR-0171 decision 3 (a floor counts the places
of the area, not those that carry the signal), the Wikivoyage test's floor of 5 and the venue test's
floor of 25 ([ADR-0192](0192-a-walked-street-is-read-from-the-cafes-restaurants-and-bars-around-it.md)).

**1. Under its floor, the editions or readers test is read at a raised line, down to a group of 5.**
- In a group of *n* places, with *n* under 25, the line is its share of the reference times
  √(25 / *n*): 1.02 times among 24, 1.58 times among 10, 2.24 times among 5.
- At 25 places and more the line is its share of the reference, as before.
- Under 5 places no test but the venue test is read, as before (`too-few-neighbours`).
- A held place stays at its stay shares of the raised line (ADR-0175 decision 2, ADR-0187).

**2. The fifth church of five is still not a top, because it must stand out more in a smaller group.**
- Among 5 places a place must reach 2.24 times its group's median. Five equal churches never pass.
- The Basílica of Higüey, the Dominican Republic's national shrine, has 10 editions in a group of 5
  whose median is 1.5. Its line is 3.35, and it enters.
- One neighbour more or less now moves a line by a few percent, never from "measured" to "not
  measured". The only edge left is the 5 the cut already had.

**3. The register states the rule** (`SURROUNDINGS_REGISTER` in `admissionRegister.ts`).
- `editionsGroupFloor` and `readersGroupFloor` stay at 25, now the group from which the line is read
  at its plain share.
- `thinGroupMinimum`, 5, is the smallest group the two tests read.
- `thinGroupExponent`, 0.5, is the power of the raise.
- Each moves only by ADR-0175 decision 5's four steps. The maintainer chose the square root on
  2026-12-18 as "the gentler slope for now", and it may be revisited.

## Alternatives Considered

Every rule below was read over the same two pools (with and without the Skyscrapers classes), with
each kind's rule estimated after the cut. Shown places are worldwide, and noise is the judged share
of places a traveller would not go to.

| Option | Why rejected |
|---|---|
| Keep the floor of 25 | 24 flips on average at its own edge under random 5 % changes of the pool, and 7.2 flips of thin-group places that hold a record. In six small towns it shows 2 of 73 first sights. |
| Widen the radius until the group reaches 25 (×1.5 to ×4) | It needs twice the radius to reach Santa Cruz, and the widened radius moves with the pool, so it adds flips of its own (Santo Domingo's Flag Square). In empty land and at sea a wreck is measured against a coast 600 km away: up to 13 % noise. |
| Hysteresis: a held place keeps its lines down to 20 | It adds no place, but it brings back nothing already refused, so Santa Cruz's pair stays out. It still flips 18 times on average at its edge. |
| B-scaled-15: the median of the top 10 × *n* / 25, down to 15 | It moves the cliff to 15: 5.2 flips at that edge. It misses the first sights of Bobo-Dioulasso (group of 13) and Higüey (group of 5). |
| D-smooth-10: the line × 25 / *n*, down to 10 | As stable as this rule (2.2 edge flips) at 51 shown places and 6 % noise, but it misses the Basílica of Higüey, the town's first sight. |
| G-shrink: the reference pooled toward a wider ring | 71 shown places at 11 % noise. A wider ring in empty land is no better a reference, so the thinnest groups admit a destroyed mosque, a church jurisdiction and an unnamed item. |
| H-margin-1: the line × 25 / *n*, down to 5 | Equal on stability (2.0) and on every town read: the same eight first sights in six towns. It shows 57 places at 9 % noise, against 64 at 8 %. The maintainer chose the gentler square root, which the small-sample literature also argues for: a median's margin shrinks with √*n*. |
| Counting every place within 150 km, whatever its density | 17 shown places at 18 % noise, and it leaves Castries, Hermosillo and Port of Spain out. |

## Consequences

**Positive:**

| | Today | √(25 / *n*) down to 5 |
|---|---|---|
| Places entering the cut, worldwide | 0 | 274 |
| Places likely shown after each kind's rule | 0 | 64 (34 a traveller would visit, 25 locally known, 5 not) |
| Flips at the rule's own edge, mean of 4 perturbations | 24.0 | 2.0 |
| Record flips, mean of 4 perturbations | 28.0 | 20.8 |
| First sights shown in six small towns (Santa Cruz de la Sierra, Pontianak, Margarita Island, Port of Spain, Higüey, Bobo-Dioulasso) | 2 of 73 | 8 of 73 |
| Places shown there that are on no list | 1 | 1 |

- **The development regions do not move.** No place enters in any of the 24 development regions or
  Taipei, so survey demand and canon recall are unchanged.
- **The first control read was a tie.** Seoul, Kraków and Quito show 32 of 110 first sights under
  both rules, with 48 places off the lists under both. The only place the rule moves there is
  Quito's bullring, which the Squares rule refuses. A change aimed at thin groups cannot show in
  three dense cities.
- **The second, blind control adopts it.** The lists of the Island of Mozambique, Mopti and Sanya
  were written without reading the catalogue. The rule shows 6 of their 40 first sights against 3,
  and adds no place off their lists. It adds the chapel of Nossa Senhora do Baluarte, the Mopti
  Grand Mosque and the Guanyin of Nanshan.

**Negative / Trade-offs:**
- **The second control confirms predictions rather than sampling.** Its towns were chosen because
  the rule adds a place there. It shows that the places the rule adds are what a traveller expects,
  and it cannot see the rule's noise elsewhere.
- **The noise lies where no list reaches.** Shipwrecks at sea reach the cut as Archaeology
  candidates; ADR-0179's map condition is expected to refuse them, which the measurement did not
  replay. Museum objects filed as public art (the Venus figurines of Mal'ta and Buret', Phra Bang),
  an institution filed as a building, and a second Wikidata item of the Bobo-Dioulasso mosque enter
  the cut too. Each is a defect of a kind's rule or of the data, and each is its own issue.
- **The 25 survives inside the formula.** It is now the scale of the slope rather than a cliff, and
  it still has to be measured again if the neighbourhood changes.
- **The estimate of what is shown is one reader's.** Each kind's rule was replayed from its verdicts
  of 2026-10-31, and the grades are one traveller's. The whole pass's dry run before the merge is
  what reads the change with today's rules.

## References

- Narrows: ADR-0175 decision 3 (the editions and readers tests' group floors, as ADR-0181 restated
  them). Applies: ADR-0175 decision 5 (the method), ADR-0171 decision 3 (the floor's purpose).
- Related: ADR-0181 (the neighbourhood), ADR-0187 (the stay), ADR-0192 (the venue test's floor,
  unchanged).
- Research: [2026-12-18 — The surroundings floor in thin groups](../research/2026-12-18-the-surroundings-floor-in-thin-groups.md)
- Related docs: `docs/tech/filling-a-kind.md` § 11.1
- Issues: #3094, #3095, #3152.
