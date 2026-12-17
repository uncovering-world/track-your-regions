---
slug: id-disporapar-pontianak
name: "DISPORAPAR Kota Pontianak (Pariwisata)"
publisher: "Pemerintah Kota Pontianak, Dinas Kepemudaan, Olahraga dan Pariwisata"
urls:
  home: https://disporapar.pontianak.go.id/
  dataset: none
  api: none
  terms: none
family: tourism-board
kinds: [places-of-worship, regional-food, architecture, monuments-and-memorials, parks-and-gardens, farms-and-workshops]
tier: regional
unit: { level: city, code: ID, name: Pontianak }
row:
  identity: "none seen: a destination is a card on a paged list (/pariwisata?page=N), a dish a card on /kuliner"
  wikidata_link: none
  coordinates: unknown
  languages: [id]
  signal: "being given a card on the city tourism office's list of destinations or dishes"
terms:
  licence: "none named; no terms page linked"
  database_right: unknown
  attribution: "DISPORAPAR Kota Pontianak"
  agent: allowed
  agent_rests_on: "site-access.md, disporapar.pontianak.go.id, read 2026-12-17: robots.txt answers 404, no terms page linked"
  program: unknown
  program_rests_on: "no sync is proposed from this record"
  model: none
access:
  mode: scrape
  format: html
  cadence: unknown
  volume: "23 destinations and 18 dishes or food products on the day"
  rate: none
scorecard:
  date: 2026-12-17
  completeness: unknown
  identity: 0
  coordinates: unknown
  names: 1
  signal: 1
  terms: unknown
  access: 1
  cadence: unknown
  total: unknown
  verdict: curator-list
status: looked-at
issue: none
looked_at: 2026-12-17
---

# DISPORAPAR Kota Pontianak

The site of Pontianak's city office for youth, sports and tourism, in Indonesian, run on the city's
own platform. Looked at on 2026-12-17 because the Pontianak survey read it as the source written
from inside the country: the national board's site, `www.indonesia.travel`, is refused
([the access table](../site-access.md)).

**What it sorts its places into.** A paged list of destinations (`/pariwisata`, 23 cards on two
pages), each tagged with one or more of Sejarah, Budaya, Religi, Alam, Kuliner, Hiburan, Rekreasi
and Buatan; a list of dishes and food products (`/kuliner`, 18 cards on two pages); and an event
calendar that showed no event on the day. The list is the office's own and short, but it is not a
traveller's selection alone: a skate park, a chess park and a university jogging track stand beside
the sultan's palace and the Equator Monument.

**Terms ([the access table](../site-access.md), 2026-12-17).** `disporapar.pontianak.go.id`:
`allowed`. `robots.txt` answers 404 to the fetch tool and an ordinary client alike, and no terms
page is linked. The city's portal `jepin.pontianak.go.id` keeps a list of the city's sights too,
but draws it by script, so nothing of it was counted.

**What decides it.** Identity 0, so the verdict is `curator-list`; the total is `unknown` because
the coordinates and the terms were not read.

**What the survey measured.** Four list pages by fetch, one at a time, and the home page. The
Pontianak survey of 2026-12-17 counted it on 26 of the 41 entries of
`db/catalogue-coverage/expectations/pontianak.jsonl` (by type: place 16, food 8, activity 1,
drink 1). The kinds in the front matter are those under which the survey filed two or more of the
entries it is named on. On 6 of them nothing else but the surveyor's own list names the entry.
