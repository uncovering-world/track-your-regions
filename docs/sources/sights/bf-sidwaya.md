---
slug: bf-sidwaya
name: Sidwaya
publisher: "Les Éditions Sidwaya, the state daily newspaper of Burkina Faso"
urls:
  home: https://www.sidwaya.info/
  dataset: none
  api: none
  terms: none
family: commercial
kinds: [history-museums, national-parks-and-reserves, beaches-and-swimming, tombs-and-mausoleums, famous-peoples-places, places-of-worship, natural-landmarks]
tier: regional
unit: { level: country, code: BF, name: Burkina Faso }
row:
  identity: "none: a place is a name inside one article"
  wikidata_link: none
  coordinates: none
  languages: [fr]
  signal: "being on the itinerary of a domestic-tourism visit the state daily reported"
terms:
  licence: "none stated; footer \"© Les Editions Sidwaya 2025\""
  database_right: not-asserted
  attribution: "Sidwaya, with a link to the article quoted"
  agent: allowed
  agent_rests_on: "site-access.md, www.sidwaya.info, read 2026-12-18: robots.txt closes only /wp-admin/ and names no Anthropic agent; no terms page is linked"
  program: unknown
  program_rests_on: "no sync is proposed from this record"
  model: none
access:
  mode: scrape
  format: html
  cadence: "continuous: a daily paper; the article read is dated 2024-05-06, more than two years before the survey"
  volume: "articles"
  rate: none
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

# Sidwaya

The state daily newspaper of Burkina Faso, in French. Looked at on 2026-12-18 because the
Bobo-Dioulasso survey read it as a second source written from inside the country, beside
[LeFaso.net](bf-lefaso.md). It is filed as `commercial` for want of a family for a state
newspaper: it is not a tourism board.

**What it sorts its places into.** Nothing: it is a newspaper. The article read reports a
domestic-tourism visit of retired people to sites of Bobo-Dioulasso and its surroundings, named
in the running text, with no coordinate and no identifier.

**Terms ([the access table](../site-access.md), 2026-12-18).** `www.sidwaya.info`: `allowed`.
`robots.txt` closes only `/wp-admin/` to every agent and names no Anthropic agent. No terms page
is linked; the footer carries a copyright line only.

**What decides it.** Identity 0, so the verdict is `curator-list`.

**What the survey measured.** One article by fetch (2024-05-06). The Bobo-Dioulasso survey of
2026-12-18 counted it on 4 of the 43 entries of
`db/catalogue-coverage/expectations/bobo-dioulasso.jsonl` (by type: place 4), and on 1 of them
it is one of only two sources. Each kind in the front matter holds one of those entries.
