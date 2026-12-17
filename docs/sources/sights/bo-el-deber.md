---
slug: bo-el-deber
name: EL DEBER
publisher: "EL DEBER, a private daily newspaper of Santa Cruz de la Sierra"
urls:
  home: https://eldeber.com.bo/
  dataset: none
  api: none
  terms: https://eldeber.com.bo/terminos
family: commercial
kinds: [world-heritage, national-parks-and-reserves, towns-and-villages, parks-and-gardens, natural-landmarks, places-of-worship, regional-food, historic-hotels-and-restaurants]
tier: regional
unit: { level: region, code: BO, name: Santa Cruz Department }
row:
  identity: "none: a place is a name inside one article"
  wikidata_link: none
  coordinates: none
  languages: [es]
  signal: "being named by the city's own newsroom in its articles on where to go on a long weekend and what cruceño food is"
terms:
  licence: "none; clause 4.1 of the terms forbids reproducing, distributing or otherwise exploiting the site's content commercially"
  database_right: not-asserted
  attribution: "EL DEBER, with a link to the article quoted"
  agent: allowed
  agent_rests_on: "site-access.md, eldeber.com.bo, read 2026-12-17: robots.txt closes search, front pages, PDFs and service paths to every agent and names no Anthropic agent; the terms bar copying and are silent on robots, scraping, mining and AI"
  program: unknown
  program_rests_on: "no sync is proposed from this record"
  model: none
access:
  mode: scrape
  format: html
  cadence: "continuous: a daily paper; the articles read are dated 2021 to 2026"
  volume: "articles; a meter allows a reader twenty notes a month before a subscription"
  rate: unknown
scorecard:
  date: 2026-12-17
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
looked_at: 2026-12-17
---

# EL DEBER

The daily newspaper of Santa Cruz de la Sierra, in Spanish. Looked at on 2026-12-17 because the
Santa Cruz de la Sierra survey read it as the source written from inside the country. The state's
tourism portal, Conoce Bolivia (`conocebolivia.produccion.gob.bo`), was tried first and did not
answer, its `robots.txt` included, so it is refused as unreachable and nothing of it is counted.

**What it sorts its places into.** Nothing: it is a newspaper. Its sections publish, a few times a
year, articles on where to go around the city on a long weekend, sorted by the department's
macro-regions (the metropolitan area, the Valles cruceños, the Chiquitania, the south-east and the
Pantanal, the Chaco, Guarayos), and articles on cruceño cooking and where to eat it. Places are
named in the running text, with no coordinate and no identifier.

**Terms ([the access table](../site-access.md), 2026-12-17).** `eldeber.com.bo`: `allowed`.
`robots.txt`, the same through the fetch tool and to an ordinary client, last updated 14/10/2025,
closes `/partido_detalle/`, `/portadas/`, `/buscar/`, `/service/`, PDFs and `utm_` query strings
to every agent and names no Anthropic agent. The terms, last updated 06/12/2024, say in clause
4.1 "queda prohibida la reproducción total o parcial, distribución o cualquier otra forma de
explotación comercial", and in 5.5 that the services are for personal use; nothing is said of
robots, automated access, scraping, mining or AI. A bar on copying is no bar on reading.

**What decides it.** Identity 0, so the verdict is `curator-list`. An article is read once by a
person; it is not a list anyone would sync.

**What the survey measured.** Eight articles by fetch, one at a time: what to visit around Santa
Cruz on a long weekend (2025-10-30); escapes for the Easter weekend (2025-04-17); ten places to
visit in the department (2021-09-12); Santa Cruz, much still to discover (2026-09-24); a journey
through traditional camba cooking (2024-09-04); eating in Santa Cruz (2023-05-17); a riverside
eating area and the city's food heritage (2024-09-13); and the official agenda of the 2026 carnival
(2025-12-09). The Santa Cruz de la Sierra survey of 2026-12-17 counted it on 33 of the 55 entries of
`db/catalogue-coverage/expectations/santa-cruz-de-la-sierra.jsonl` (by type: place 23, food 9,
event 1), and on 14 of them it is one of only two sources. The kinds in the front matter are those
under which the survey filed two or more of the entries it is named on.
