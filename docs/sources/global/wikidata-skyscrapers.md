---
slug: wikidata-skyscrapers
name: Wikidata, the world's skyscrapers
publisher: Wikimedia Foundation and the Wikidata community
urls:
  home: https://www.wikidata.org/
  dataset: https://query.wikidata.org/
  api: https://query.wikidata.org/sparql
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
entries of the kind's canon: Wikidata types the Burj Al Arab, Marina Bay Sands and Eureka Tower a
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
  on the kind's canon. One entry of the canon is lost with them: Marina Bay Sands, which Wikidata
  types a hotel, a casino hotel and a high-rise. What a traveller goes up there is the SkyPark, an
  item of its own (Marina Bay Sands SkyPark, Q136099151). No deck is read yet: reading it, and
  bringing Marina Bay Sands in by it, is #3075.
- **Hotels are kept.** The canon holds the Burj Al Arab, the Ryugyong Hotel and the Hotel Ukraina,
  so no hotel class is refused. After the casino refusal 57 admitted places carry a hotel class,
  17 of them on the world tier: the Burj Al Arab, the Plaza Hotel, the Ryugyong Hotel among them,
  and the Hyatt Regency Paris Étoile, which a curator reads.
- **Office blocks are kept by fame.** No class tells an office tower famous as a sight from one
  that is not, so the bars decide. A Wikivoyage edition often uses a hotel's or an office tower's
  item in a listing of where to sleep or eat, which marks the place guided: many of the
  surroundings tier's arrivals come in on that mark (Three Wells Fargo Center in Charlotte, 450
  Sutter Street in San Francisco), and a curator turns them down.

## An open deck

Wikidata cannot tell a skyscraper with an observation deck open to visitors: only ten carry one,
through `has part` (P527) to an observation deck (Q177305) or a deck item `part of` (P361) the
building. The candidates that could tell it, for a type of the kind of its own:

- **The World Federation of Great Towers' members** (`www.great-towers.com/towers`, allowed in
  `site-access.md`): 52 members on 2026-10-22, about 25 of them skyscraper decks, such as 360
  Chicago, Top of the Rock, Sky100, Lotte World Tower and the Shard. A list of members, not a
  survey: a deck that is no member is missed.
- **OpenStreetMap**: a `tourism=viewpoint` node, or an `observation deck` tag, on or inside the
  building's outline, read from the layer the catalogue already reads (ADR-0059).
- **Wikidata's own statements**, the ten above, and the deck items `part of` a building.

None is read yet; the deck as a type of the kind is a slice of its own.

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
| the canon (`calibration/skyscrapers.jsonl`), admitted | 54 of 61 |
| the surveys' entries under the kind, admitted | 5 of 6 |

The seven entries of the canon not admitted:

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
