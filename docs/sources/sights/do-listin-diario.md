---
slug: do-listin-diario
name: Listín Diario
publisher: "Editora Listín Diario, S.A., a private daily newspaper of Santo Domingo"
urls:
  home: https://listindiario.com/
  dataset: none
  api: none
  terms: https://listindiario.com/aviso-legal.html
family: commercial
kinds: [places-of-worship]
tier: regional
unit: { level: country, code: DO, name: Dominican Republic }
row:
  identity: "none: a place is a name inside one article"
  wikidata_link: none
  coordinates: none
  languages: [es]
  signal: "being named by a national newspaper's feature on what a town offers visitors"
terms:
  licence: "none; § 3.4 of the legal notice forbids copying, reusing or reproducing the portal's content without written leave"
  database_right: not-asserted
  attribution: "Listín Diario, with a link to the article quoted"
  agent: allowed
  agent_rests_on: "site-access.md, listindiario.com, read 2026-12-18: robots.txt allows every agent and closes only search, tag and print paths; the legal notice bars copying and is silent on robots, scraping, mining and AI"
  program: unknown
  program_rests_on: "no sync is proposed from this record"
  model: none
access:
  mode: scrape
  format: html
  cadence: "continuous: a daily paper; the article read is dated 2023-02-04, more than two years before the survey"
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
  cadence: 0
  total: unknown
  verdict: curator-list
status: looked-at
issue: none
looked_at: 2026-12-18
---

# Listín Diario

The oldest national daily of the Dominican Republic, in Spanish. Looked at on 2026-12-18 because
the Higüey survey read it as a source written from inside the country and as its guide in
Spanish, the language the region's visitors from the rest of the country and from Latin America
read.

**What it sorts its places into.** Nothing: it is a newspaper. Its features on a town name the
sights in running text, with no coordinate and no identifier.

**Terms ([the access table](../site-access.md), 2026-12-18).** `listindiario.com`: `allowed`.
`robots.txt`, the same through the fetch tool and to an ordinary client, allows every agent and
closes search, tag and print paths; `/.well-known/tdmrep.json` answers 404. The legal notice
says in § 3.4 "está prohibido modificar, copiar, reutilizar, explotar, reproducir … si no se
cuenta con la autorización expresa y por escrito de LISTÍN DIARIO"; nothing is said of robots,
automated access, scraping, mining or AI. A bar on copying is no bar on reading.

**What decides it.** Identity 0, so the verdict is `curator-list`.

**What the survey measured.** One article by fetch, on what the town offers beyond religious
tourism (2023-02-04). The Higüey survey of 2026-12-18 counted it on 8 of the 17 entries of
`db/catalogue-coverage/expectations/higuey.jsonl` (by type: place 6, work 1, food 1), and on 4 of
them it is one of only two sources. The kinds in the front matter are those under which the
survey filed two or more of the entries it is named on.
