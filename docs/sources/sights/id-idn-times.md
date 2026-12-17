---
slug: id-idn-times
name: "IDN Times (with its Kalimantan edition)"
publisher: "PT Media Putra Nusantara (IDN Media)"
urls:
  home: https://www.idntimes.com/
  dataset: none
  api: none
  terms: https://www.idntimes.com/info/terms-of-services
family: commercial
kinds: [monuments-and-memorials, parks-and-gardens, regional-food, historic-hotels-and-restaurants]
tier: regional
unit: { level: country, code: ID, name: Indonesia }
row:
  identity: "none: a place is an item of a list article; the article has a slug in its address"
  wikidata_link: none
  coordinates: none
  languages: [id]
  signal: "being an item of one of its list articles"
terms:
  licence: "none; the terms reserve the platform's content to the publisher, bar copying it without written leave, and bar automated collection of its login and paid articles"
  database_right: not-asserted
  attribution: "IDN Times"
  agent: allowed
  agent_rests_on: "site-access.md, www.idntimes.com and kaltim.idntimes.com, read 2026-12-17: the bar on scraping reaches only login and paid articles; free articles only, a few pages, one at a time"
  program: unknown
  program_rests_on: "no sync is proposed from this record"
  model: none
access:
  mode: scrape
  format: html
  cadence: "continuous: a daily news site with regional editions"
  volume: unknown
  rate: unknown
scorecard:
  date: 2026-12-17
  completeness: 1
  identity: 0
  coordinates: 0
  names: 1
  signal: 1
  terms: 1
  access: 1
  cadence: 2
  total: 7
  verdict: curator-list
status: looked-at
issue: none
looked_at: 2026-12-17
---

# IDN Times

An Indonesian news and lifestyle site, in Indonesian, with regional editions; its Kalimantan
edition, `kaltim.idntimes.com`, writes on Pontianak. Looked at on 2026-12-17 because the Pontianak
survey read it as a guide in the language most of the region's visitors read.

**What it sorts its places into.** Sections (Travel with Destination, Food with Dining Guide), each
a stream of list articles: so many places to visit, so many dishes to try.

**Terms ([the access table](../site-access.md), 2026-12-17).** `allowed`. `robots.txt` closes
query strings and search, and names no Anthropic agent. The terms, § 10, bar "pengambilan data
secara otomatis (scraping, crawling, harvesting) terhadap Artikel Login", for the training of AI
models among other ends, and the use of bots to obtain IDN Gold or promotions; § 3 bars copying the
platform's content without written leave. The free articles the survey read are none of those, and a
bar on copying is no bar on reading.

**What decides it.** Identity 0, so the verdict is `curator-list`.

**What the survey measured.** Three free articles by fetch, one at a time: ten places to visit
(2021), five places for an evening (2024) and twelve dishes and eateries (2026). The Pontianak
survey of 2026-12-17 counted it on 13 of the 41 entries of
`db/catalogue-coverage/expectations/pontianak.jsonl` (by type: place 10, food 3). The kinds in the
front matter are those under which the survey filed two or more of the entries it is named on. On
none of them is it the only source beside the surveyor's own list.
