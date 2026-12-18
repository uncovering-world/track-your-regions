---
slug: bf-lefaso
name: LeFaso.net
publisher: "LeFaso.net, a private news site of Burkina Faso"
urls:
  home: https://lefaso.net/
  dataset: none
  api: none
  terms: none
family: commercial
kinds: [places-of-worship, markets, towns-and-villages, national-parks-and-reserves, squares-and-streets, entertainment-venues, regional-food, festivals-and-events]
tier: regional
unit: { level: region, code: BF, name: Hauts-Bassins }
row:
  identity: "none: a place is a name inside one article"
  wikidata_link: none
  coordinates: none
  languages: [fr]
  signal: "being photographed and named in a Burkinabè photographer's photobook of the region's tourist sites, as the national news site presented it"
terms:
  licence: "none; the footer reads \"Droits de reproduction et de diffusion réservés\""
  database_right: not-asserted
  attribution: "LeFaso.net, with a link to the article quoted"
  agent: allowed
  agent_rests_on: "site-access.md, lefaso.net, read 2026-12-18: robots.txt allows articles with a crawl delay of 5 s and names no Anthropic agent; the footer reserves reproduction and is silent on robots, scraping, mining and AI"
  program: unknown
  program_rests_on: "no sync is proposed from this record"
  model: none
access:
  mode: scrape
  format: html
  cadence: "continuous: a daily news site; the article read is dated 2024-01-30, more than two years before the survey"
  volume: "articles"
  rate: "Crawl-delay: 5"
scorecard:
  date: 2026-12-18
  completeness: unknown
  identity: 0
  coordinates: 0
  names: 1
  signal: 1
  terms: 1
  access: 1
  cadence: 0
  total: unknown
  verdict: curator-list
status: looked-at
issue: none
looked_at: 2026-12-18
---

# LeFaso.net

The main private news site of Burkina Faso, in French. Looked at on 2026-12-18 because the
Bobo-Dioulasso survey read it as the source written from inside the country. No site of the
national tourism office was found.

**What it sorts its places into.** Nothing: it is a news site. The article read presents a
Burkinabè photographer's photobook of the tourist sites of the Hauts-Bassins region, sorted by
the region's three provinces (Houet, Tuy, Kénédougou), with sites, crafts, dishes, feasts and
people named in the running text, with no coordinate and no identifier. Its tourism subdomain
(`tourisme.lefaso.net`) answered a software error and was not read.

**Terms ([the access table](../site-access.md), 2026-12-18).** `lefaso.net`: `allowed`.
`robots.txt` opens the site with `Allow: /` under a group headed `User-agents: *`, closes
`/spip.php/`, the search and the login, asks a crawl delay of 5 seconds and names no Anthropic
agent. The footer says "Droits de reproduction et de diffusion réservés"; its links to the terms
of use point nowhere. A bar on copying is no bar on reading.

**What decides it.** Identity 0, so the verdict is `curator-list`. An article is read once by a
person; it is not a list anyone would sync.

**What the survey measured.** One article by fetch (2024-01-30), of which only the Houet part,
the province of Bobo-Dioulasso, was counted, and one village 16 km from the city that the
photobook files under the Kénédougou. The Bobo-Dioulasso survey of 2026-12-18 counted it on 25 of the 43 entries of
`db/catalogue-coverage/expectations/bobo-dioulasso.jsonl` (by type: place 18, food 3, drink 1,
event 2, object 1), and on 9 of them it is one of only two sources. The kinds in the front matter
are those under which the survey filed two or more of the entries it is named on. The photobook
names far more than a guide's chapter would, which is why it is so often one of two sources.
