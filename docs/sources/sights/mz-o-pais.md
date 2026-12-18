---
slug: mz-o-pais
name: O País
publisher: "SOICO, a private media group of Maputo (O País, STV, SFM)"
urls:
  home: https://opais.co.mz/
  dataset: none
  api: none
  terms: https://opais.co.mz/termos-e-condicoes/
family: commercial
kinds: [world-heritage, castles-and-fortresses, palaces-and-residences, history-museums, neighbourhoods, regional-food]
tier: regional
unit: { level: country, code: MZ, name: Mozambique }
row:
  identity: "none: a place is a name inside one article"
  wikidata_link: none
  coordinates: none
  languages: [pt]
  signal: "being named by a Mozambican writer's column on the island in a national daily"
terms:
  licence: "none; clause 4.2 of the terms forbids any copy, reproduction, diffusion or use of the content outside personal use"
  database_right: not-asserted
  attribution: "O País, with the author and a link to the article quoted"
  agent: allowed
  agent_rests_on: "site-access.md, opais.co.mz, read 2026-12-18: robots.txt closes only /wp-admin/; the terms bar copying and are silent on robots, scraping, mining and AI"
  program: unknown
  program_rests_on: "no sync is proposed from this record"
  model: none
access:
  mode: scrape
  format: html
  cadence: "continuous: a daily paper; the article read is dated 2024-09-20, older than two years on the survey's date"
  volume: articles
  rate: unknown
scorecard:
  date: 2026-12-18
  completeness: unknown
  identity: 0
  coordinates: 0
  names: 2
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

# O País

A national daily of Mozambique, in Portuguese, published in Maputo. Looked at on 2026-12-18
because the Ilha de Moçambique survey read it as a source written from inside the country.

**What it sorts its places into.** Nothing: it is a newspaper. The article read is a column on
the island by a Mozambican writer, which names its fort, its museum, its reed-roofed quarter and
the dish it holds as the island's own. Its news pages on the island's conservation were found by
search and not read.

**Terms ([the access table](../site-access.md), 2026-12-18).** `opais.co.mz`: `allowed`.
`robots.txt`, the same through the fetch tool and to an ordinary client, closes only `/wp-admin/`.
The terms say in clause 4.2 "sendo expressamente interdita qualquer cópia, reprodução, difusão ou
transmissão, utilização, modificação", and allow personal use with the source credited (4.4);
nothing is said of robots, automated access, scraping, mining or AI. A bar on copying is no bar
on reading.

**What decides it.** Identity 0, so the verdict is `curator-list`. The page read is dated
2024-09-20, more than two years before the survey, so cadence scores 0 although the paper
publishes daily.

**What the survey measured.** One article by fetch (2024-09-20). The Ilha de Moçambique survey of
2026-12-18 counted it on 5 of the 51 entries of
`db/catalogue-coverage/expectations/ilha-de-mocambique.jsonl` (by type: place 4, food 1), and on 1
of them, matapa de siri-siri, it is one of only two sources. No kind holds two of the entries it
is named on, so the kinds in the front matter are those of every entry it is named on.
