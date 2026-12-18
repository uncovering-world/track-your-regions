# The surroundings floor in thin groups (2026-12-18)

The surroundings tier reads its editions and readers tests only in a group of 25 places or more
(`editionsGroupFloor` and `readersGroupFloor` in `SURROUNDINGS_REGISTER`; ADR-0175 decision 3, kept
by ADR-0181). This report measures the rules that could replace that floor, by the four steps of
`docs/tech/filling-a-kind.md` § 11.3 (#3094). The rule it led to is
[ADR-0266](../decisions/0266-a-thin-group-raises-the-surroundings-tiers-editions-and-readers-lines.md).

**Data:** the development database, the Wikidata subset of 2026-12-07, the readership year
2025-12 to 2026-11, and the catalogue of 2026-12-17. Every read was read-only.

## Summary

- **The floor is a cliff.** A place in a group of 25 is measured against a line, and a place in a
  group of 24 is not measured at all. When the Skyscrapers kind joined the pool, Santa Cruz de la
  Sierra's cathedral and main square fell out because their group went from 28 to 24, and two places
  in Cartagena came in because theirs went from 22 to 26.
- **Thin groups are a small, distant share.** Of the 52,097 places the cut measures, 1,046 sit in a
  group under 25. No rule's entrant lies in a development region, so the frozen metrics do not move.
- **Every rule that lowers the floor removes the four flips,** but a lower floor only moves the cliff.
  A line that rises as the group shrinks leaves no cliff but the cut's existing minimum of 5.
- **The point chosen:** under 25 places, the editions and readers lines are multiplied by
  √(25 / *n*), down to a group of 5. It shows about 64 more places worldwide at 8 % judged noise, and
  its flips at its own edge fall from 24 to 2 on random changes of the pool.
- **The towns agree.** In six small towns it shows 8 of 73 first sights against 2. On a blind control
  of three more towns it shows 6 of 40 against 3, and adds no place off their lists.

## The rule

`surroundingsVerdict` (`places/surroundingsCut.ts`) reads three tests against the median of the ten
best of a place's neighbours: the places of its own density within 150 km. Before this change,
`linesOf` returned no line for the editions and readers tests when the group held fewer than 25
places. Under 25 a place could enter only by the Wikivoyage test, whose floor is 5. One that no guide
uses had no way in.

The floor's purpose is ADR-0171 decision 3: "a floor keeps the fifth church of a group of five from
being a top". It was set on 50 km circles in the tier's first measurement, among floors of 5, 10 and
25. ADR-0181 replaced the circle with a density band at 150 km and kept the floors unmeasured.
Twenty-five places of one's own density is a different quantity from 25 places within 50 km, and its
distribution has a long thin tail: 89 candidates have a group of 1, and 41 have a group of 24.

**What the floor caused.** Between the pool without and with the Skyscrapers classes, 36 records
change standing, 28 out and 8 in, as the dry run of #3095 found. Only 4 change because of the floor:

- Santa Cruz de la Sierra's Cathedral Basilica of St. Lawrence and Plaza 24 de Septiembre (24
  neighbours);
- Cartagena's cathedral and Old Boots (22 → 26 neighbours).

The other 32 move because a reference moved, which no floor rule touches.

**The rule adopted** (ADR-0266): in a group of *n* places under 25, the editions and readers lines
are their shares of the reference times √(25 / *n*), and a group under 5 is not read. The factor is
1.02 at 24, 1.58 at 10 and 2.24 at 5. A held place stays at its stay shares of the raised line.

## Method

**One process for all rules.** The surroundings dry run compares two pools under one checkout's code,
so it cannot compare two rules on the same pool. A harness called the dry run's own steps instead:

- the gather of places;
- the pool's members and build;
- each source's cut (`cutStandings`).

It built each pool once and read every rule over it. It read two pools, with and without the
Skyscrapers classes (source 13), each with the catalogue's world, held and memory sets as the next
run would read them. It connected as `pg_read_all_data` and wrote nothing.

**Validation.** Under today's rule the harness reproduces the #3095 table exactly: 36 records flip
between the two pools, and the two pools hold 2,145,920 and 2,152,319 items.

**What "shown" means.** The cut is the tier's first step. A place no record holds is then put to its
kind's rule. That rule was estimated from each kind's verdicts of 2026-10-31, with the guide that a
tunnel, dam, lock or bridge needs (`needsAGuide`). Archaeology's map condition (ADR-0179) and the
Skyscrapers rule were not replayed: those entrants are counted as unknown.

**Metrics** (§ 11.3 step 1):

- survey demand and canon recall on the 24 development regions and Taipei;
- judged noise, graded V (a traveller would visit), L (locally known) or N (not a place to visit) by
  the #2177 guideline, over every entrant estimated shown;
- load: the cut's entrants, and of them those estimated shown;
- the share outside Europe, by the item's country.

**Stability.** Each perturbation dropped a random 5 % of the pool's items, or a random 5 % of its
classes (an item goes when all its classes do, as when a kind's class tree changes). Two seeds of
each make four perturbations. A flip is a place both pools read whose standing changed. An *edge
flip* is a flip whose group crossed the rule's own edge.

## The candidates

| Code | Below a group of 25 |
|---|---|
| A (×1.5, ×2, ×4) | The radius widens by steps to the first that reaches 25, up to the cap; the reference is the widened group's |
| B-scaled-15 | Down to 15, the reference is the median of the top round(10 × *n* / 25): the same share of the group's best |
| C-floor-20 / 15 / 10 | The two floors lowered, nothing else |
| D-hyst-20 | A held place keeps its lines down to 20; a new place needs 25 |
| D-smooth-10 | Down to 10, the line is multiplied by 25 / *n* |
| E-circle | The floor counts every pool place within 150 km, whatever its density |
| G-shrink | The reference is pooled toward the same density's reference at the first wider radius that reaches 25, weighted by *n* / 25, down to 5 |
| H-margin-0.5 | The line is multiplied by √(25 / *n*), down to 5 |
| H-margin-1 | The line is multiplied by 25 / *n*, down to 5 |

G and H come from the small-sample literature:

- Small-area statistics borrow strength from a wider level, weighted by each area's size: "the sample
  size within any particular small area may be too small to generate accurate estimates"
  ([Small area estimation](https://en.wikipedia.org/wiki/Small_area_estimation); the US Census
  Bureau's county estimates use Fay–Herriot models for this,
  [RRS2011-02](https://www.census.gov/content/dam/Census/library/working-papers/2011/adrm/rrs2011-02.pdf)).
  The simplest form is the [Bayesian average](https://en.wikipedia.org/wiki/Bayesian_average). This
  is rule G.
- Ranking by a small sample asks it to clear a wider margin: "we need to balance the proportion of
  positive ratings with the uncertainty of a small number of observations"
  ([How Not To Sort By Average Rating](https://www.evanmiller.org/how-not-to-sort-by-average-rating.html)).
  The margin of a sample's estimate shrinks with the square root of its size. This is rule H.
- Summit lists show what a hard cut-off does: high prominence cut-offs "tend to favor isolated
  peaks", and prominence "needs no cutoff" when used as a measure in itself
  ([Topographic prominence](https://en.wikipedia.org/wiki/Topographic_prominence)).

### What each adds

| Rule | Enter the cut | Shown (est.) | At sea / rule unknown | V / L / N | Noise among shown | Floor flips left | New flips |
|---|---|---|---|---|---|---|---|
| Today | 0 | 0 | – | – | – | 4 | – |
| A-x1.5 | 156 | 38 | 23 / 47 | 21 / 14 / 3 | 8 % | 3 | 0 |
| A-x2 | 243 | 58 | 43 / 80 | 30 / 23 / 5 | 9 % | 1 | 3 |
| A-x4 | 350 | 76 | 71 / 117 | 40 / 26 / 10 | 13 % | 1 | 1 |
| B-scaled-15 | 141 | 41 | 11 / 47 | 24 / 14 / 3 | 7 % | 0 | 0 |
| C-floor-20 | 89 | 28 | 6 / 25 | 15 / 11 / 2 | 7 % | 0 | 0 |
| C-floor-15 | 158 | 46 | 14 / 54 | 27 / 16 / 3 | 7 % | 0 | 0 |
| C-floor-10 | 260 | 63 | 38 / 89 | 35 / 24 / 4 | 6 % | 0 | 0 |
| D-hyst-20 | 0 | 0 | – | – | – | 0 in the transition only | 0 |
| D-smooth-10 | 202 | 51 | 27 / 71 | 31 / 17 / 3 | 6 % | 0 | 0 |
| E-circle | 105 | 17 | 28 / 34 | 10 / 4 / 3 | 18 % | 0 | 0 |
| G-shrink | 309 | 71 | 52 / 104 | 36 / 27 / 8 | 11 % | 0 | 0 |
| **H-margin-0.5** | **274** | **64** | 42 / 95 | **34 / 25 / 5** | **8 %** | **0** | 1, in the cut only |
| H-margin-1 | 233 | 57 | 33 / 84 | 32 / 20 / 5 | 9 % | 0 | 0 |

- **No rule makes a place leave.** Each one only adds lines where today's rule had none.
- **No rule moves the development regions.** No entrant lies in any of them, so survey demand and
  canon recall do not change by one entry. Thin groups lie where no survey reached before this study.
- **Most of what the cut lets in lies outside Europe:** 121 of B-scaled-15's 126 entrants with a
  country, for example.
- **Hysteresis adds nothing on today's catalogue.** It keeps only what is held, so Santa Cruz's pair,
  already refused, stays out.

## On the ground

What the rules add, as a traveller would grade it:

| Place | Town | Kind | Group | Grade |
|---|---|---|---|---|
| Cathedral Basilica of St. Lawrence; Plaza 24 de Septiembre | Santa Cruz de la Sierra, Bolivia | Worship; Squares | 24 | V, the town's first sights |
| Cathedral Basilica of the Immaculate Conception | Castries, St Lucia | Worship | 19 | V |
| Holy Trinity Cathedral; Temple in the Sea | Port of Spain and Waterloo, Trinidad | Worship | 22 | V |
| Equator Monument | Pontianak, Indonesia | Monuments | 24 | V, the city's emblem |
| Basilica of Our Lady of the Valley | Margarita Island, Venezuela | Worship | 24 | V |
| Grand Mosque | Mopti, Mali | Worship | 16 | V |
| Grand Mosque | Bobo-Dioulasso, Burkina Faso | Worship | 13 | V |
| Guanyin of Nanshan | Sanya, China | Public art; Monuments | 10 | V |
| Chapel of Nossa Senhora do Baluarte | Island of Mozambique | Worship | 10 | V |
| Basílica Catedral Nuestra Señora de la Altagracia | Higüey, Dominican Republic | Worship | 5 | V, the national shrine |
| Birobidzhan Synagogue | Birobidzhan, Russia | Worship | 20 | L |
| Venus figurines of Mal'ta; Venus of Buret' | Irkutsk oblast | Public art | 21; 17 | N: finds kept in a museum |
| Phra Bang | Luang Prabang, Laos | Public art | 23 | N: an image inside the palace museum |
| Floating Mosque | Palu, Indonesia | Worship | 8 | N: destroyed by the 2018 tsunami (widening only) |

How the rules differ on the ground:

- **Widening (A)** is where the noise is. In empty land and at sea a 600 km circle is a group: it
  admits wrecks, a destroyed mosque and a church jurisdiction. It also adds flips of its own, since
  the radius at which a group reaches 25 moves with the pool.
- **Pooling (G)** fails the same way in the thinnest groups: a wider ring in empty land is no better
  a reference. It shows 13 places at groups of 5 to 9, and 4 of them are N.
- **H-margin-1** shows 6 places at groups of 5 to 9: the Higüey basilica (V), three L and two N. The two N are an institution filed as a building and an archaeological site filed as worship:
  defects of a kind's rule, not of the cut.
- **Every relaxing rule lets in the same museum objects** filed as public art (the Venus figurines,
  Phra Bang). They are the bulk of every rule's N.

## Stability

Mean over the four perturbations. The edge is the rule's own: 25 today, 20, 15, 10, or the cut's
minimum of 5.

| Rule | All flips | Record flips | Thin flips (with a record) | Edge flips |
|---|---|---|---|---|
| Today | 160.5 | 28.0 | 28.8 (7.2) | **24.0** at 25 |
| B-scaled-15 | 144.8 | 20.8 | 13.0 (0) | **5.2** at 15 |
| C-floor-20 | 149.2 | 20.8 | 17.5 (0) | **12.0** at 20 |
| D-hyst-20 | 154.5 | 22.0 | 22.8 (1.2) | **18.0** at 25 |
| D-smooth-10 | 144.8 | 20.8 | 13.0 (0) | **2.2** at 10 |
| G-shrink | 143.5 | 20.8 | 11.8 (0) | **3.0** at 5 |
| H-margin-0.5 | 145.0 | 20.8 | 13.2 (0) | **2.0** at 5 |
| H-margin-1 | 145.8 | 20.8 | 14.0 (0) | **2.0** at 5 |

- **About 145 to 160 flips come from any 5 % change, whatever the rule.** They are references moving
  in dense areas.
- **Every relaxing rule flips about a quarter fewer records,** and none flips a thin-group place that
  holds a record. Today's rule flips 7.2 of those.
- **A lower floor keeps a cliff.** B-scaled-15 keeps about a fifth of today's edge flips. The rules
  whose line rises keep about a tenth, at the edge the cut already had.

## The frontier

The development regions' figures are flat for every rule, so the frontier is drawn over load, noise
among the shown places and stability:

| Rule | Shown (est.) | Noise among shown | Edge flips | First sights gained in six towns |
|---|---|---|---|---|
| D-hyst-20 | 0 | – | 18.0 | 0 |
| B-scaled-15 | 41 | 7 % | 5.2 | 4 |
| D-smooth-10 | 51 | 6 % | 2.2 | 5 |
| H-margin-1 | 57 | 9 % | 2.0 | 6 |
| H-margin-0.5 | 64 | 8 % | 2.0 | 6 |
| G-shrink | 71 | 11 % | 3.0 | 6 |

- **D-smooth-10 dominates B-scaled-15:** lower noise and fewer edge flips for 10 more places.
- **G-shrink is dominated** by H-margin-0.5.
- **The towns remove D-smooth-10.** It misses the Basílica of Higüey, the first sight of its town,
  in a group of 5.

## The small towns

The development regions cannot see this change, so it was read on survey lists of towns where thin
groups lie. A *first sight* is an entry of type place that three or more independent sources name,
the surveyor's own list not counted. Each cell gives first sights shown, listed places shown, and
places shown that are on no list.

| Town (first sights / places listed) | Today | B-scaled-15 | D-smooth-10 | G, H-margin-0.5, H-margin-1 |
|---|---|---|---|---|
| Santa Cruz de la Sierra (11 / 38) | 2, 2, 1 | 4, 4, 1 | 4, 4, 1 | 4, 4, 1 |
| Pontianak (11 / 21) | 0, 0, 0 | 1, 2, 0 | 1, 2, 0 | 1, 2, 0 |
| Margarita Island (19 / 46) | 0, 0, 0 | 1, 2, 0 | 1, 2, 0 | 1, 2, 0 |
| Port of Spain (15 / 48) | 0, 0, 0 | 0, 2, 0 | 0, 2, 0 | 0, 2, 0 |
| Higüey (6 / 11) | 0, 0, 0 | 0, 0, 0 | 0, 0, 0 | 1, 1, 0 |
| Bobo-Dioulasso (11 / 23) | 0, 0, 0 | 0, 0, 0 | 1, 1, 0 | 1, 1, 0 |
| **All six (73 / 187)** | **2, 2, 1** | **6, 10, 1** | **7, 11, 1** | **8, 12, 1** |

- **No rule adds a place off the lists** in the six towns.
- **The four larger towns cannot choose a slope.** Their places sit at groups of 22 to 24, where
  every rule's line is within a few percent of a full group's.
- **Higüey and Bobo-Dioulasso decide the floor.** B-scaled-15 misses both first sights, and
  D-smooth-10 misses the basilica.
- **The towns cannot decide between √(25 / *n*) and 25 / *n*.** Both admit the basilica (10 editions
  against lines of 3.35 and 7.5) and the mosque (7 editions against 4.16 and 5.77).
- **A twin enters with the Bobo-Dioulasso mosque under every rule that reads a group of 13:** a
  second Wikidata item for the same building, about 5 m away. It is a twin to merge, not a question
  of the rule.
- **Most first sights still missed are in kinds still proposed:** beaches, parks, markets, forts.
  The few in kinds the product has are refused before the cut, so no floor rule reaches them.

## The point

The maintainer's rule of 2026-11-02 (the canon at 85 % or more, noise at 7 % or less, then the
fewest places) cannot choose here: canon does not move, and the whole catalogue's noise moves by
under 0.05 points under any rule. Read literally, it picks hysteresis, which adds no place and brings
back neither of Santa Cruz's first sights.

Of the rules that read down to the cut's minimum of 5, the two H slopes tie on everything measured on
the ground. The maintainer chose **√(25 / *n*)** on 2026-12-18, "the gentler slope for now", noting
that it may be revisited.

## The control reads

**The first control: Seoul, Kraków and Quito**, surveyed on 2026-11-04 without reading the catalogue.
The method was fixed before the read: adopt only if first sights shown rise and noise does not.
These surveys kept no per-source records, so a first sight was read as an entry of four sources or
more. On the seven towns that have both kinds of record, that proxy named no entry the exact rule
does not, and missed 42 of 298.

| | First sights shown (of 110) | Listed places shown | Shown, on no list |
|---|---|---|---|
| Today | 32 | 59 | 48 |
| √(25 / *n*) | 32 | 59 | 48 |

A tie. The one place the rule moves in the three cities is Quito's bullring, in a group of 22: it
enters the cut, and the Squares rule then refuses it. A change aimed at thin groups cannot show in
three dense cities.

**The second control: the Island of Mozambique, Mopti and Sanya** (#3152), surveyed without reading
the catalogue, then read once by the same method.

| Town (first sights / places listed) | Today | √(25 / *n*) |
|---|---|---|
| Island of Mozambique (17 / 40) | 1, 1, 0 | 2, 2, 0 |
| Mopti (4 / 14) | 0, 0, 0 | 1, 1, 0 |
| Sanya (19 / 38) | 2, 2, 0 | 3, 3, 0 |
| **All three (40 / 92)** | **3, 3, 0** | **6, 6, 0** |

The rule adds one place in each town, each a first sight on that town's list:

| Place | Group | Editions (median) → line | Readers (median) → line | Enters by |
|---|---|---|---|---|
| Chapel of Nossa Senhora do Baluarte | 10 | 12 (1.5) → 2.37 | 3,201 (321) → 761 | editions and readers |
| Mopti Grand Mosque | 16 | 11 (3) → 3.75 | 3,126 (1,687) → 3,163 | editions |
| Guanyin of Nanshan | 10 | 17 (4) → 6.32 | 52,418 (812.5) → 1,927 | editions and readers |

No place is lost and none is added off the lists. The change is adopted.

## Caveats

- **The second control confirms predictions; it does not sample.** Its towns were chosen because the
  rule adds a place there, and those places had already been graded from the rule's side. The blind
  lists show the places are what a traveller expects. A control drawn at random among towns with
  groups of 5 to 24 would answer this.
- **It cannot see the rule's noise.** That noise lies where no town list reaches: wrecks at sea,
  museum objects filed as public art, an institution filed as a building, a twin item. It is counted
  in the worldwide 8 %.
- **Wrecks at sea reach the cut as Archaeology candidates.** ADR-0179's map condition is expected to
  refuse them, but the harness did not replay it: they are among the 42 counted at sea.
- **The shown estimate replays each kind's rule as it stood on 2026-10-31, and the grades are one
  reader's.** The whole pass's dry run before the change merges reads it with today's rules.
- **25 is still the scale of the slope.** It was fitted on 50 km circles and is kept here as the
  group from which a line is read whole. A change of the neighbourhood asks for it again.

## How to rerun

The harness is a local patch over the dry run's steps (`places/surroundingsDryRun.ts`,
`surroundingsCut.ts`, `surroundingsPool.ts`), not part of the repository. It, its scripts and the
data of every section above are kept on the development machine in
`docs/local/research/3094-floor/`: `queries/harness.patch`, `queries/floorExperiment.ts` and
`floorExperiment2.ts` (every rule over both pools, and the perturbations), `queries/analyse.py`,
`shown.py`, `stability.py` and `cities.py` (the tables above), `queries/grades.tsv` (the traveller's
grades) and `data/` (the standings each rule read). Its own report gives each command with its run
time. Every run connects as `pg_read_all_data` and writes nothing. Building the two pools takes about
20 minutes and 2.3 GB of memory at its peak on the development stack.
