---
slug: wikidata-towers
name: Wikidata, the world's towers
publisher: Wikimedia Foundation and the Wikidata community
urls:
  home: https://www.wikidata.org/
  dataset: https://query-next.wikidata.org/
  api: https://query-next.wikidata.org/sparql
  terms: https://www.wikidata.org/wiki/Wikidata:Licensing
family: global
kinds: [towers]
tier: world
unit: { level: any, code: none, name: "the world, cut once by two signals" }
row:
  identity: "the item"
  wikidata_link: itself
  coordinates: all
  languages: [all]
  signal: "Wikipedia editions of the tower and a year of its readers; for a mast, its OpenStreetMap ids (P11693, P10689) and its visit statements (P1301, P8933, P7772, P856, P1101)"
terms:
  licence: "CC0 1.0"
  database_right: waived
  attribution: "Wikidata (not required; given)"
  agent: unknown
  agent_rests_on: "no line in site-access.md: not judged for an agent reading pages"
  program: allowed
  program_rests_on: "a documented API under its operator's rules (ADR-0148): the Wikidata query service or the local subset, CC0, under Wikimedia's API rules"
  model: "an item's label and its English description (the line), offered to Jev when a curator asks which source's name or line to keep; CC0"
access:
  mode: api
  format: "SPARQL, or the local subset (ADR-0119); readers from the pageview dumps"
  cadence: continuous
  volume: "33,323 items under the tower roots with a coordinate; 305 with 10 or more editions; 109 at the line (2026-10-22)"
  rate: "the Query Service refuses heavy patterns; the run asks in fame bands and pauses between questions"
scorecard:
  date: 2026-10-22
  completeness: 2
  identity: 2
  coordinates: 2
  names: 2
  signal: 2
  terms: 2
  access: 2
  cadence: 2
  total: 16
  verdict: adoptable
status: adopted
issue: 1854
looked_at: 2026-10-22
---

# Wikidata, read for the world's towers

The kind *Towers* (ADR-0131) holds a tower a traveller climbs or stands under, whatever it was
built for: the Leaning Tower of Pisa, the Giralda, Big Ben, the Kalyan Minaret, the Minaret of
Jam, the Eiffel Tower, the CN Tower. Its world tier is read from Wikidata by the source
*Towers* (`experience_sources` row 7), which decides from the place pass's gather beside Public
art, Monuments & memorials, Places of worship and Archaeology (ADR-0132 decision 5). The rule
is code, and is not restated here: the classes are `backend/src/services/sync/towers/classes.ts`,
the declaration `TOWERS_DECLARATION` there, read by `places/declaredKind.ts`, and the line `kind.ts`. This record holds what the search measured
and why the line is where it is.

## The candidates (2026-10-22, the dev subset)

Nine roots name a tower, each checked with `wbgetentities`: tower Q12518, bell tower Q200334,
minaret Q48356, pagoda Q199451, clock tower Q853854, observation tower Q1440300, television
tower Q11166728, campanile Q1864226 and drum tower Q2455293. 33,323 items under them carry a
coordinate, and 305 of them have 10 or more Wikipedia editions.

What came in through a side class and is not a tower, counted among the 305:

- proposed or destroyed: 10, such as Dubai Creek Tower and the Warsaw radio mast;
- a worship building whose only tower class names its part: 9, such as Hagia Sophia and the
  Meenakshi Temple. Places of worship offers them;
- lighthouses: 4, and a bridge: 1. Each is a kind of its own (ADR-0131 decision 2);
- statues: 3, such as the Statue of Liberty, which is a monument;
- office skyscrapers with no observation deck, which Skyscrapers holds since #1857;
- guyed masts, such as the KVLY-TV mast;
- gate towers and city gates, which go to City gates & walls (ADR-0131).

That leaves 253 towers. Standing fortified towers and tower tombs stay in: Belém Tower, Torre
del Oro, Baku's Maiden Tower, Thessaloniki's White Tower, Gonbad-e Qabus. A TV tower that
Wikidata also calls a skyscraper stays a tower, since its deck is what it is visited for: the
Oriental Pearl Tower.

## Why two signals

Wikipedia editions alone mislead for towers, because bots wrote many editions of some: Hoằng
Phúc pagoda has 37 editions and about 2,700 readers a year, and the Baku TV Tower 39 editions
and 11,000. So the line reads a year's readers too, counted from the pageview dumps with the
automated traffic removed (`readWorks`, the reading Art Museums' works door uses).

## The line

Two reference lists measured the options. That was the reading the line was chosen on; the line
is checked after every run against the calibration list in `db/catalogue-coverage/calibration/towers.jsonl`
(#1951), compiled independently of what the line measures (`docs/tech/catalogue-coverage.md`).
The two lists:

- the coverage surveys' 23 towers, 11 of which carry a tower class;
- the World Federation of Great Towers' 52 members (`www.great-towers.com/towers`, read
  2026-10-22, allowed by [`site-access.md`](../site-access.md)), 23 of which are clean tower
  candidates.

| line | towers | surveys | WFGT |
|---|---|---|---|
| 20 editions and 20,000 readers a year | 81 | 10/11 | 17/23 |
| 15 and 40,000 | 88 | 9/11 | 16/23 |
| 25 and 20,000 | 56 | 8/11 | 13/23 |
| **15 and 25,000** | **109** | **10/11** | **20/23** |

The maintainer chose **15 editions and 25,000 readers a year** to enter. A tower the source
holds stays while it keeps 12 editions and 18,000 readers, so a tower near the line does not
flicker in and out as the year's reading moves. At the line the weakest admitted towers are the
Almaty Tower, the Liuhe Pagoda, Torre delle Milizie and the Tsim Sha Tsui Clock Tower. Left out
of the federation's list: Reunion Tower (12 editions), the Beijing Central Radio & TV Tower
(22,000 readers) and Zhongyuan Tower. The table was measured on the summed views of the raw
dumps; what the code reads is in § Calibration.

When no year of readership is folded, editions alone would let in the pagodas the readers are
there to see through, so no tower enters, and a tower the source holds keeps its place while it
keeps 12 editions — or, whatever its editions, while a Wikivoyage guide uses it, since the guide
door that admitted it cannot be asked without a year (§ The guide door). The run says so in its log.

## The guide door (2026-10-31, #1972, ADR-0168)

The calibration list (`db/catalogue-coverage/calibration/towers.jsonl`, #1951) showed twelve tops the line
cannot reach: ten described in fewer than 15 languages — the Asinelli Tower (9 editions), the Dom
Tower of Utrecht (8), the Torrazzo of Cremona and Kalta Minor (14) — and two in the pool under
25,000 readers, the Iron Pagoda of Kaifeng and the Songyue Pagoda. The #1997 report measured a
Wikivoyage guide's use beside a year of readers on them, and the maintainer decided on 2026-10-30:
a tower a guide uses that the year reads **15,000 times or over enters, whatever its editions, for
a curator**. It stays over 10,800, the line's own ratio of
stay to enter. The door reads the pool and the towers under its floor: the
readership names what is read at the bar in fewer than 15 editions, the guide narrows it, and
Wikidata is asked which carry a tower class with a point. #2145 restates the count as a rule that
follows the year.

Measured on the dev subset, read-only, main against the branch by item: the door brings **110**
towers for a curator, 17 inside the pool and 93 under its floor, and loses none the line admitted.
Twelve of the calibration list's sixteen reachable tops are among them (the two pagodas, the Torrazzo, Kalta
Minor, the Torre dei Lamberti, the Martinitoren, Reunion Tower, the Three Pagodas of Chongsheng
Temple, the Leaning Tower of Nevyansk, the Asinelli, the Dom Tower and the Garisenda); with them
Kiek in de Kök, the Kızıl Kule, the Troitskaya Tower, the Gros Horloge, the Guinigi Tower and the
Watts Towers, and a few a curator refuses — the Laboe Naval Memorial, the Avicenna Mausoleum, the
Rottweil elevator test tower, the Emley Moor transmitting station. Kuala Lumpur Tower and the
Torre Latinoamericana (skyscrapers), Beijing's Drum and Bell Towers (a building complex) and the
Montreal Tower (under the bar) stay out.

## Calibration (2026-10-22, the dev subset, read-only in the dev container)

The branch's own code, gathering for Towers alone and counting readers with `readWorks` over
September 2025 to September 2026: the pool named **174** candidates, all with 15 or more editions,
and the source would admit **108** and refuse **31**. 35 more pass the rule and miss the line;
the nearest are Victoria Tower and the Troitskaya Tower, under 25,000 readers. That is the set
the line was chosen on: 10 of the 12 survey towers the pool names (the Beijing Central Radio &
TV Tower below the line, the Spasskaya Tower a gate tower) and 20 of the 21 federation members
it names.

By type: 49 observation towers, 26 towers, 11 bell towers, 7 pagodas, 6 minarets, 5 clock
towers, 4 fortified towers. By refusal: 6 city gates and 2 gate towers (the Powder Tower in
Prague, the Zytglogge, the Spasskaya Tower), 5 skyscrapers and 2 tower blocks (Abraj Al Bait),
4 temples whose tower is a gopuram (the Meenakshi Temple), 3 sculptures (the Statue of
Liberty), 3 lighthouses (the Tower of Hercules), 2 destroyed (the Warsaw radio mast, the
Porcelain Tower of Nanjing), 1 proposed (Dubai Creek Tower), a guyed mast, a bridge and a
nuraghe.

The first reading refused the Qutb Minar, the Minaret of Jam and the Kalyan Minaret as places
of worship, since Wikidata files a minaret under structures of worship. The rule no longer
reads a tower class as a worship building, and those six minarets are admitted.

**What the source cannot reach.** Wikidata types some towers by no tower class: Busan's Diamond
Tower and the Tashkent Tower as a structure, the Kuala Lumpur Tower as a skyscraper, Istanbul's
Maiden's Tower as a lighthouse. And it calls some buildings towers that a traveller would not:
the Ferdowsi and Omar Khayyam mausoleums, the Cœur Défense offices, Antwerp's city hall for its
belfry, and the Svanetian tower, an item about a kind of tower rather than one. Every arrival
waits for a curator, who reads these.

## The public clock and the complex (2026-10-30, #2136)

Two side classes let in what a traveller would not climb, and the rule refuses them since:

- a public clock with a show, an astronomical clock or a Glockenspiel, that no clock-tower class
  names. Wikidata files the Prague Astronomical Clock as a bell tower for its bells; it is the Old
  Town Hall's clock, and Public art offers it. Big Ben and the Tower of the Winds are clock towers
  and stay;
- a building complex that only the plain `tower` class names: Cœur Défense, a complex of office
  towers. The rule reads the class alone, since its tree holds twin towers, and Kharaqan's twin
  tower tombs are towers a traveller visits.

Measured on the dev subset over every item a tower class names, the two conditions fire on five
items: the Prague clock, Fanzago's astronomical clock on Clusone's Palazzo comunale (5 Wikipedia
editions), Cœur Défense and two complexes with no edition. The Old Town Hall's tower, which a
visitor climbs, has no item of its own: the hall's item is a town hall and a museum, and
OpenStreetMap's tower carries the hall's item.

## The world bars (2026-11-02, #2251, ADR-0175)

The line and the guide door above are superseded by [ADR-0175](../../decisions/0175-a-place-kind-admits-by-quantiles-of-its-own-pool.md): a tower enters at the kind's own
pool's 97th percentile of Wikipedia editions, its 98th percentile of readers a year, or its 90th
percentile of readers where a Wikivoyage edition uses it or it carries an Atlas Obscura place ID,
and a held tower stays at 0.8 of any. The pool is every candidate the rule passes with a point and
three sitelinks or more, whatever its editions, so the towers under the old pool floor are read in
it rather than by a door of their own. On the review's extract the bars came to 19 editions,
64,996 readers and 12,838 with a mark. The levels live in
`backend/src/services/sync/places/admissionRegister.ts`, and a run computes its own bars from its
pool ([filling-a-kind.md § 11](../../tech/filling-a-kind.md#11-the-place-kinds-admission-frame-and-how-a-number-of-it-moves)).

## Masts (2026-11-03, #2275)

A broadcast mast is filed under a type of its own, `mast`, rather than refused or called an
observation tower: seeing a structure that tall from the ground is a reason to go. Wikidata's classes
cannot tell a mast from a tower people go up. The KXTV/KOVR mast (Q365315), the KRDK-TV mast (Q354380)
and the KDLT tower (Q1442026) carry "television tower" (Q11166728) alone, as the Almaty Tower, Avala,
the Cairo Tower, the Rheinturm and the Tallinn, Riga and Vilnius towers do. "Transmitter mast"
(Q1068623) sits on Sydney Tower, the Skytree, Tokyo Tower and the Donauturm, and "lattice tower"
(Q1440476) on the Eiffel Tower. "Guyed mast" (Q5622819) is on ten items. It was a refusal and now names
the `mast` type, so the KVLY-TV mast is a mast. English Wikipedia's "Radio masts and towers in …"
categories hold masts and visited towers alike.

So the type is read again once the run has decided, from OpenStreetMap's layer
([`openstreetmap-planet.md`](openstreetmap-planet.md) § The tagging docs of masts and towers) and from
these statements of the item, read best rank, from the subset or the live service:

| property | what it is | what the rule reads it for |
|---|---|---|
| `P11693` | OpenStreetMap node ID | the object the item says it is mapped as, beside the objects carrying its `wikidata` tag |
| `P10689` | OpenStreetMap way ID | the same, for a way |
| `P1301` | number of elevators | a visit statement: a tower people go up states it, a mast does not |
| `P8933` | category for the view from the item | a visit statement |
| `P7772` | Atlas Obscura place ID | a visit statement |
| `P856` | official website | a visit statement |
| `P1101` | floors above ground | a visit statement |

Beside the rule, the item's street address (`P6375`, else `P669` with `P670`) is what the card shows: on the subset of
2026-12-21, 142 of the 514 admitted towers state one and 108 give a line (`docs/tech/experiences.md` § The address of a
place by its kind's run).

The visit statements are read only in the second step below. Missing visit statements alone would
misfile visited towers: Turkmenistan, Montjuïc and Baku carry none of them.

**The rule.**
1. An OpenStreetMap object that carries the item, by its `wikidata` tag or as the object `P11693` or
   `P10689` names, is `man_made=mast`. Where none carries it, on a layer that vouches for that miss,
   the nearest mast or tower object within 250 m that carries no item is, for an item with a
   transmitter class: the Leaning Tower of Pisa stands 222 m from a communication mast. A guyed construction counts too, on an object with no
   `tower:type=observation` and no `tourism` tag.
2. The item carries transmitter classes alone (television tower Q11166728, transmitter mast
   Q1068623, radio transmitter Q190157, communication tower Q1798641, transmitter station Q5367899,
   each checked on the subset on 2026-11-04), no object of a layer that vouches for its misses carries
   it, and it states none of the visit statements above.

Only a tower the classes filed as an observation tower or a plain tower is read again: a pagoda, a
minaret or a clock, bell or fortified tower keeps its type whatever stands beside it.

**What it files.** Over the 516 towers admitted on the dev catalogue, measured read-only against the
layer current to 2026-11-03 and the subset: 468 have an object carrying their item. The first step
files eight as masts: KDLT, KOBR-TV, KRDK-TV, KXTV/KOVR, Nackasändaren, the Hoyt Radio Tower,
Lakihegy, and the Nador transmitter by the guyed mast 218 m from its point. The second files three:
the KCCI Tower, KFVS and the Griffin Television Tower. That is eleven, and none of Almaty, Avala,
Cairo, the Rheinturm, Riga, Tallinn, Vilnius, Collserola, the Sky Tower or Turkmenistan; the guyed
lookouts Rozhledna Holedná and Hýlačka stay observation towers. Pyongyang holds no Towers membership
on dev.

**What the rule cannot see.** The second step is fragile: once a mapper tags KFVS's node with its
item, only the first step reads it, and that node is a plain `man_made=tower` from GNIS. The Griffin
Television Tower was demolished in 2015, and English Wikipedia files it under "Buildings and
structures demolished in 2015", but Wikidata states no end of existence (`P576`), so the gone
refusal misses it. It is a curator's refusal, or a fix on Wikidata, not a rule.

