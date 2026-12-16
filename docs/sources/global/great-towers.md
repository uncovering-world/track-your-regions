---
slug: great-towers
name: World Federation of Great Towers, its members
publisher: World Federation of Great Towers
urls:
  home: https://www.great-towers.com/
  dataset: https://www.great-towers.com/towers
  api: none
  terms: https://www.great-towers.com/privacy-policy
family: association
kinds: [skyscrapers]
tier: world
unit: { level: any, code: none, name: "the world: the federation's members" }
row:
  identity: "a member's page on the site; no id a program could follow, so each member is resolved to its building's Wikidata item by hand"
  wikidata_link: none
  coordinates: none
  languages: [en]
  signal: "membership: the federation admits a tower or a building whose observation deck is open to visitors"
terms:
  licence: "none stated"
  database_right: not-asserted
  attribution: "World Federation of Great Towers, members, read 2026-12-16 (not required; given in this record)"
  agent: allowed
  agent_rests_on: "site-access.md, www.great-towers.com, read 2026-10-22: some paths closed, silent on automated reading"
  program: unknown
  program_rests_on: "no program reads the site: the members that are skyscrapers are kept in code by hand (greatTowers.ts)"
  model: none
access:
  mode: document
  format: "html, read by hand"
  cadence: "irregular: a member joins or leaves now and then; read again by hand once a year"
  volume: "51 members on 2026-12-16, 20 of them skyscrapers"
  rate: none
scorecard:
  date: 2026-12-16
  completeness: 1
  identity: 0
  coordinates: 0
  names: 1
  signal: 1
  terms: 1
  access: 0
  cadence: 1
  total: 5
  verdict: curator-list
status: looked-at
issue: 3075
looked_at: 2026-12-16
---

# The World Federation of Great Towers' members, read for a skyscraper's observation deck

The federation is an association of towers and buildings whose observation decks are open to
visitors. Its members' page (`www.great-towers.com/towers`) lists each by name. A member is
therefore a witness that its building has a deck open to visitors, one of three the kind
*Skyscrapers* reads for its type `observation-deck` (#3075). The federation fills no kind and
lets no place in: it files the type of a place the kind admitted from Wikidata, and says nothing
about a building that is not a member
([`wikidata-skyscrapers.md`](wikidata-skyscrapers.md) § An open deck).

## The members (read 2026-12-16)

The page listed 51 members. 31 are towers, which Towers holds: the Tour de Montréal, the Space
Needle, the Eiffel Tower, the Berliner Fernsehturm, the Kuantan 188 and the Henan Tower among
them. The other 20 are decks on a skyscraper. Each was resolved to the building's Wikidata item
by hand, on the dev subset of 2026-12-07, and is kept in code
(`GREAT_TOWERS_SKYSCRAPERS` in `backend/src/services/sync/skyscrapers/greatTowers.ts`, with
`GREAT_TOWERS_READ`). A member is filed under the building, never the deck: Top of the Rock is
30 Rockefeller Plaza, 360 Chicago is 875 North Michigan Avenue, the Vancouver Lookout is Harbour
Centre, the Highline is Warsaw's Varso Tower and Busan X the Sky is Haeundae LCT The Sharp.

18 of the 20 are among the 586 places the kind admitted on 2026-12-16. The two that are not:

| Member | Building | Why not admitted |
|---|---|---|
| The Highline, Warsaw | Varso Tower (Q116847270) | no Wikipedia edition of its own: Wikidata's articles are on Varso (Q28320872), a building complex |
| Busan X the Sky | Haeundae LCT The Sharp (Q5961370) | 11 editions, under the world bars, and the surroundings tier did not let it in |

## Why a list kept in code

The site publishes no dataset and no id beyond each member's page, and it states no licence. What the
catalogue keeps of it is a fact about 20 buildings: each is a member. So the list is read by
hand, resolved to items by hand and kept in code, as a curator's list is (`curator-list`). It is
read again once a year, and a change is a change of the code with its read date. Its terms
score 1, not 2, because no licence is stated. Nothing of the site's text or pictures is kept.

So the record stays `looked-at`, as every `curator-list` verdict does (`../README.md` § Status):
no sync reads the site. The list is in use all the same, as a witness kept by hand: the
Skyscrapers run reads the 20 members from code, not from the site.

## What it adds (2026-12-16, the dev subset, read-only)

Of the 66 admitted places filed with a deck, the list files 18. Wikidata and the map find 12 of
those 18 too. The list alone files the six whose deck neither states: the Burj Khalifa, the
Empire State Building, the Petronas Towers, the Montparnasse Tower, the Torre Latinoamericana and
Bucharest's Sky Tower. OpenStreetMap tags these buildings `tourism=attraction` themselves and maps
no deck beside them, and Wikidata names none. The measurement of the three witnesses together is in
[`wikidata-skyscrapers.md`](wikidata-skyscrapers.md) § An open deck.
