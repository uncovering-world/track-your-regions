---
slug: do-diario-libre
name: Diario Libre
publisher: "Grupo Diario Libre, a private daily newspaper of Santo Domingo"
urls:
  home: https://www.diariolibre.com/
  dataset: none
  api: none
  terms: https://www.diariolibre.com/aviso-legal
family: commercial
kinds: [places-of-worship]
tier: regional
unit: { level: country, code: DO, name: Dominican Republic }
row:
  identity: "none: a place is a name inside one article"
  wikidata_link: none
  coordinates: none
  languages: [es]
  signal: "being named by a national newspaper's report on a town's tourism"
terms:
  licence: "none; § II.2 of the legal notice forbids modifying, transmitting or using the content without the publisher's formal leave"
  database_right: not-asserted
  attribution: "Diario Libre, with a link to the article quoted"
  agent: allowed
  agent_rests_on: "site-access.md, www.diariolibre.com, read 2026-12-18: robots.txt closes only /xstatic/; the legal notice bars copying and is silent on robots, scraping, mining and AI"
  program: unknown
  program_rests_on: "no sync is proposed from this record"
  model: none
access:
  mode: scrape
  format: html
  cadence: "continuous: a daily paper; the article read is dated 2026-11-18"
  volume: articles
  rate: unknown
scorecard:
  date: 2026-12-18
  completeness: unknown
  identity: 0
  coordinates: 0
  names: 1
  signal: 1
  terms: 1
  access: 1
  cadence: 2
  total: unknown
  verdict: curator-list
status: looked-at
issue: none
looked_at: 2026-12-18
---

# Diario Libre

A national daily of the Dominican Republic, in Spanish. Looked at on 2026-12-18 because the
Higüey survey read it as a source written from inside the country.

**What it sorts its places into.** Nothing: it is a newspaper. The article read reports a
circuit the Ministry of Tourism promotes in the town; it names more than the ministry's own site
does for the town and repeats none of that site's pages item for item, so the two are counted
apart. Other dailies carried the same announcement and were not read.

**Terms ([the access table](../site-access.md), 2026-12-18).** `www.diariolibre.com`: `allowed`.
`robots.txt`, the same through the fetch tool and to an ordinary client, closes only `/xstatic/`;
`/.well-known/tdmrep.json` answers 404. The legal notice says in § II.2 "Se prohíbe expresamente,
sin autorización formal de "GDL", modificar, transmitir o usar los contenidos de esta página";
nothing is said of robots, automated access, scraping, mining or AI. A bar on copying is no bar
on reading.

**What decides it.** Identity 0, so the verdict is `curator-list`.

**What the survey measured.** One article by fetch (2026-11-18). The Higüey survey of 2026-12-18
counted it on 5 of the 17 entries of `db/catalogue-coverage/expectations/higuey.jsonl` (by type:
place 4, event 1), and on 1 of them it is one of only two sources. The kinds in the front matter
are those under which the survey filed two or more of the entries it is named on.
