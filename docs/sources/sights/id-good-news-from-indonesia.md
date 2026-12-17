---
slug: id-good-news-from-indonesia
name: "Good News From Indonesia (GNFI), with its readers' column Cerita Kawan"
publisher: "Good News From Indonesia"
urls:
  home: https://www.goodnewsfromindonesia.id/
  dataset: none
  api: none
  terms: https://www.goodnewsfromindonesia.id/page/terms
family: commercial
kinds: [festivals-and-events]
tier: regional
unit: { level: country, code: ID, name: Indonesia }
row:
  identity: "none: a place is an item of an article; the article has a slug in its address"
  wikidata_link: none
  coordinates: none
  languages: [id]
  signal: "being an item of an article a reader wrote and the site's editors passed"
terms:
  licence: "the terms page: content for personal, non-commercial use; quoting in part with a link back; republishing needs written leave"
  database_right: not-asserted
  attribution: "Good News From Indonesia"
  agent: allowed
  agent_rests_on: "site-access.md, www.goodnewsfromindonesia.id and ceritakawan.goodnewsfromindonesia.id, read 2026-12-17: robots.txt refuses only training and signals ai-input=yes; the terms bar commercial use and republishing, not reading"
  program: unknown
  program_rests_on: "no sync is proposed from this record"
  model: none
access:
  mode: scrape
  format: html
  cadence: "continuous: a daily site of articles"
  volume: unknown
  rate: unknown
scorecard:
  date: 2026-12-17
  completeness: 0
  identity: 0
  coordinates: 0
  names: 1
  signal: 0
  terms: 1
  access: 1
  cadence: 2
  total: 5
  verdict: curator-list
status: looked-at
issue: none
looked_at: 2026-12-17
---

# Good News From Indonesia

An Indonesian site of good news about the country, in Indonesian, whose readers write a column of
their own, Cerita Kawan, that its editors pass. Looked at on 2026-12-17 because the Pontianak survey
read it as a guide written by residents.

**What it sorts its places into.** Topics (Wisata, Kuliner, Budaya among them), each a stream of
articles. What the survey read are two readers' articles on what to see in Pontianak, now served
from `ceritakawan.goodnewsfromindonesia.id`, to which the old addresses redirect.

**Terms ([the access table](../site-access.md), 2026-12-17).** `allowed`. `robots.txt` names
`anthropic-ai` and `ClaudeBot` among the crawlers under `Disallow: /`, which refuses training only,
and its `*` group keeps articles open with `Content-Signal: ai-train=no, search=yes, ai-input=yes`.
The terms: "Situs ini dan seluruh isi di dalamnya hanya boleh digunakan untuk keperluan pribadi,
bukan untuk keperluan komersil"; quoting in part is allowed with a link back, and republishing needs
the publisher's written leave. Nothing on robots, scraping, mining or AI.

**What decides it.** Identity 0, so the verdict is `curator-list`. A reader's article is not
checked as a guide's is: one of the two read placed a West Java beach among Pontianak's sights, and
what it named outside the region was not counted. Signal 0 for that reason.

**What the survey measured.** Two articles by fetch, one at a time. The Pontianak survey of
2026-12-17 counted it on 11 of the 41 entries of
`db/catalogue-coverage/expectations/pontianak.jsonl` (by type: place 6, event 3, food 1,
activity 1). The kinds in the front matter are those under which the survey filed two or more of the
entries it is named on. On 1 of them nothing else but the surveyor's own list names the entry.
