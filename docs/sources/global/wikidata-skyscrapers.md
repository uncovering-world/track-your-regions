---
slug: wikidata-skyscrapers
name: Wikidata, the world's skyscrapers
publisher: Wikimedia Foundation and the Wikidata community
urls:
  home: https://www.wikidata.org/
  dataset: https://query-next.wikidata.org/
  api: https://query-next.wikidata.org/sparql
  terms: https://www.wikidata.org/wiki/Wikidata:Licensing
family: global
kinds: [skyscrapers]
tier: world
unit: { level: any, code: none, name: "the world, cut once by three signals" }
row:
  identity: "the item"
  wikidata_link: itself
  coordinates: all
  languages: [all]
  signal: "Wikipedia editions of the place, a year of its readers, and whether a Wikivoyage edition uses its item"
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
  format: "SPARQL, or the local subset (ADR-0119); readers from the pageview dumps; Wikivoyage usage from its dumps"
  cadence: continuous
  volume: "3,472 candidates in the kind's pool; 234 at the world bars (2026-12-16)"
  rate: "the Query Service refuses heavy patterns; the run asks in fame bands and pauses between questions"
scorecard:
  date: 2026-12-16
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
issue: 1857
looked_at: 2026-12-16
---

# Wikidata, read for the world's skyscrapers

The kind *Skyscrapers* (kind 10, ADR-0131) holds a skyscraper a traveller looks at from the street
or goes up for the view: the Chrysler Building, the Burj Khalifa, the Petronas Towers, Taipei 101.
Its world tier is read from Wikidata by the source *Skyscrapers* (`experience_sources` row 13),
which decides from the place pass's gather (ADR-0132 decision 5). The rule is code, and is not
restated here: the classes and the declaration `SKYSCRAPERS_DECLARATION` are
`backend/src/services/sync/skyscrapers/classes.ts`, read by `places/declaredKind.ts`, and the
kind `kind.ts`, with the world bars read by `places/worldBars.ts`. This record holds what was
measured and why the rule is what it is.

## The candidates (the subset of 2026-12-07)

| | items |
|---|---|
| typed skyscraper (`P31` under Q11303) | 5,149 |
| with a coordinate | 4,600 |
| in the pool of the skyscraper tree (3 sitelinks or more, ADR-0176) | 2,846 |
| 15 Wikipedia editions or more | 392 |
| typed the bare high-rise (Q18142) itself | 2,166 |
| an open deck Wikidata states (`P527` to an observation deck, or a deck `P361` the building) | 10 |

The skyscraper class lies under *multi-story urban building* (Q11755959), outside the tower tree,
so Towers' classes never name one for being a skyscraper: Towers holds the Oriental Pearl Tower
by its observation-tower class, and this kind refuses it. Asked by the skyscraper tree alone, the pool missed three
entries of the kind's calibration list: Wikidata types the Burj Al Arab, Marina Bay Sands and Eureka Tower a
high-rise and nothing narrower. The bare high-rise is therefore asked for by itself, not by its
tree, which holds residential and office blocks of every kind. It brings in Rockefeller Center,
the Lloyd's building, the Kotelnicheskaya Embankment Building, Marina City and the Berlaymont,
among others. The Seven Sisters (Q521935) are asked for by themselves too: Wikidata files the
main building of Moscow State University as one of them and as no skyscraper.

## Hotels, casinos and office blocks

A list that mixes skyscrapers with office blocks and casinos raises the question "why would I go
here?". They were kept or refused on the measurement, not decided beforehand (#1857):

- **Casinos are refused.** On the first run of the code the world bars admitted 20 casinos and the
  surroundings tier 11 more, 25 of the 31 in Las Vegas: the Bellagio, the Venetian, MGM Grand,
  Sam's Town. Wikidata types most of them skyscrapers. None is
  on the kind's calibration list. One entry of the calibration list is lost with them: Marina Bay Sands, which Wikidata
  types a hotel, a casino hotel and a high-rise. What a traveller goes up there is the SkyPark, an
  item of its own (Marina Bay Sands SkyPark, Q136099151). A deck lets no place in, so it stays
  refused (§ An open deck).
- **Hotels are kept.** The calibration list holds the Burj Al Arab, the Ryugyong Hotel and the Hotel Ukraina,
  so no hotel class is refused. After the casino refusal 57 admitted places carry a hotel class,
  17 of them on the world tier: the Burj Al Arab, the Plaza Hotel, the Ryugyong Hotel among them,
  and the Hyatt Regency Paris Étoile, which a curator reads.
- **Office blocks are kept by fame.** No class tells an office tower famous as a sight from one
  that is not, so the bars decide. A Wikivoyage edition often uses a hotel's or an office tower's
  item in a listing of where to sleep or eat, which marks the place guided: many of the
  surroundings tier's arrivals come in on that mark (Three Wells Fargo Center in Charlotte, 450
  Sutter Street in San Francisco), and a curator turns them down.

## An open deck

A traveller reads a skyscraper two ways: a sight from the street, such as the Chrysler Building,
or a building climbed for the view, such as the Empire State Building or the Shard. No class tells
them apart, and Wikidata states a deck for few buildings. The kind therefore has a second type,
`observation-deck` ("Skyscraper with an observation deck"), read for the admitted places once the
tiers have decided (#3075). Any one of three witnesses files a place:

- **the World Federation of Great Towers lists it.** Its members are towers and buildings whose
  deck is open to visitors. Its 20 members that are skyscrapers are kept in code by the
  building's item, with the date they were read (2026-12-16). The record of that list is
  [`great-towers.md`](great-towers.md);
- **Wikidata states its deck.** The building has as a part (`P527`) an item of the
  observation-deck tree (Q177305 and its subclasses), or such an item is part (`P361`) of the
  building;
- **OpenStreetMap maps one** within 60 m of the building's point, or of the object that carries
  its item. That is an object tagged `viewpoint=yes`, a viewpoint with a name, or an object whose
  name names a deck: observ…, sky deck, viewing deck or gallery, lookout, mirador, Aussicht,
  смотров…, 展望, 觀景 or 观景, 전망. The layer is read only where its build kept
  `tourism`.

### What each witness finds (2026-12-16, the dev subset and the layer of 2026-12-14, read-only)

Measured with the branch's own code over the 586 places the kind admitted. The admitted set is
the one of the run before the type: 234 at the world bars and 352 by the surroundings tier,
since a deck admits nothing. 66 places are filed with a deck, 43 of them on the world tier and
23 on the surroundings tier:

| Witness | Places it files | The only witness for |
|---|---|---|
| the federation's list | 18 | 6 |
| Wikidata's statements | 9 | 1 |
| OpenStreetMap | 59 | 42 |
| any of them | 66 | |

- **The list** finds the six no other witness finds: the Burj Khalifa, the Empire State
  Building, the Petronas Towers, the Montparnasse Tower, the Torre Latinoamericana and
  Bucharest's Sky Tower. OpenStreetMap tags these buildings `tourism=attraction` themselves and
  maps no deck beside them, and Wikidata names none.
- **Wikidata** states a deck for nine buildings: One World Trade Center, Rockefeller Center and
  30 Rockefeller Plaza (Top of the Rock), Gran Torre Costanera, Abeno Harukas, Bunkyo Civic
  Center, Willis Tower, the International Commerce Centre (sky100) and Place Ville Marie. Only
  Place Ville Marie has no other witness.
- **The map** finds the most: Edge, the View from the Shard, Sky Garden, Summit One Vanderbilt,
  Tokyo City View, Horizon 22, Taipei 101's outdoor deck, a building part named
  臺北101戶外觀景臺. 58 of the 59 stand beside the object carrying the building's item. The
  building's own point adds Sapporo's JR Tower, whose JR Tower Observatory T38 is mapped where
  no object carries the item.

**What the map gets wrong.** "Panorama" is no word of a deck's name: with it, the map filed three
places that have no deck open to visitors, and it found no deck the other words miss (the decks
of Leipzig's City-Hochhaus, Berlin's Kollhoff Tower and Riga's Academy of Sciences are named
viewpoints):

| Place | What the map names |
|---|---|
| 1101 Brickell, Miami | Panorama Tower, a building of that name |
| Unité d'Habitation of Berlin | Panorama Webcam Corbusierhaus, a webcam |
| Centrum LIM, Warsaw | Panorama Sky Bar, a bar |

The counts above are without it. Raffles City Chongqing is filed by a viewpoint named "Photospot drone show", and its deck is
real. A curator who reads the arrivals sets the type back; the type is the curator's to correct,
like any type of a kind.

**What none of them finds.** Some of the calibration list's admitted skyscrapers have a deck open to
visitors that no witness names: the Shanghai World Financial Center, the Jin Mao Tower, the
Kingdom Centre's Sky Bridge and Buenos Aires' Palacio Barolo. The federation does not list them,
Wikidata states no deck of theirs, and the map names none near them. A curator sets their type.

**An unnamed viewpoint is no witness.** The layer maps one beside ten buildings with no named
one: beside the Empire State Building and Wrocław's Sky Tower, which have decks, but also beside
Kingkey 100, Torre Moeve, the Gate Tower Building and Forest, which have none known. None of the
ten is filed by it; the Empire State Building is filed by the list.

### Marina Bay Sands stays refused

Marina Bay Sands, one of the casinos the kind refuses, has an unnamed viewpoint beside it, which is
no witness. Its SkyPark (Q136099151) is an observation deck to Wikidata, but it names no building
as what it is part of, and it stands 186 m from the hotel's point. A reach that wide catches the
next tower's deck: SHIBUYA SKY stands 82 m from Shibuya Hikarie, and One World Observatory 131 m
from 7 World Trade Center. A deck is a type and never an admission: it lets in no place the bars
leave out and overrides no refusal. So Marina Bay Sands stays refused as a casino hotel, as the
kind's casino policy says (§ Hotels, casinos and office blocks). A curator who lets it in sets its
type.

## Calibration (2026-12-16, the dev subset, read-only)

The branch's own code, the whole pass's gather, the world tier, the surroundings tier and the
never-built rule, in a throwaway container of the backend image connected as `pg_read_all_data`:

| | |
|---|---|
| the kind's pool (3 sitelinks or more) | 3,472 |
| passed the rule | 3,411 |
| world bars (0.97, 0.98, 0.90) | 29 editions, 121,181 readers, 32,651 with a guide or Atlas Obscura |
| admitted, world tier | 234 |
| admitted, surroundings tier | 352 |
| refused by name | 32 casinos, 3 under construction, 3 observation towers, 2 proposed, 1 television tower, 1 place of worship |
| the calibration list (`calibration/skyscrapers.jsonl`), admitted | 54 of 61 |
| the surveys' entries under the kind, admitted | 5 of 6 |

Re-measured after the deck type, on the same subset (#3075), the calibration list stands as it did: 54 of
its 61 entries are admitted, and 22 of the 54 are filed with a deck, among them every entry the
calibration list names by its deck (Sky100, Edge, Top of the Rock, Summit, 360 Chicago, Sky Garden).

The seven entries of the calibration list not admitted:

| Entry | Why |
|---|---|
| Marina Bay Sands | a casino hotel to Wikidata (above) |
| Flatiron Building | an office building to Wikidata, and no skyscraper or high-rise |
| Bosco Verticale | a building complex to Wikidata |
| Hotel Ukraina, Hilton Moscow Leningradskaya | a hotel and an architectural landmark to Wikidata, not of the Seven Sisters class |
| Kudrinskaya Square Building | a revenue house and an architectural landmark to Wikidata |
| 333 West Wacker Drive | six editions and 7,563 readers a year: under the bars, and the surroundings of Chicago's Loop are dense with better-known towers |

Marina Bay Sands is the casino policy: a class of the kind added to its item would not bring it
in, since the casino refusal comes first. The five after it are Wikidata's typing, not the rule's: reading office buildings, hotels or building
complexes would bring in every office block and hotel of the pool. Each reaches the catalogue by a
curator's add or by a correction of the item's class on Wikidata. The survey entry not admitted is
King Power Mahanakhon in Bangkok, which carries no class of the kind either.

## The street address (#1193)

An item gives its street address (`P6375`, else `P669` with `P670`), CC0, so it owes no credit. On the subset of
2026-12-21, 267 of the 588 admitted buildings state one and 206 give a line. The rule
is `docs/tech/experiences.md` § The address of a place by its kind's run.
