---
slug: ml-studio-tamani
name: Studio Tamani
publisher: "Fondation Hirondelle (Studio Tamani, a Malian news radio and site)"
urls:
  home: https://www.studiotamani.org/
  dataset: none
  api: none
  terms: https://www.studiotamani.org/mentions-legales
family: commercial
kinds: []
tier: regional
unit: { level: country, code: ML, name: Mali }
row:
  identity: "none: a place is a name inside one article"
  wikidata_link: none
  coordinates: none
  languages: [fr]
  signal: "being the subject of a news report from the town, which is not a recommendation"
terms:
  licence: "none; the legal notice reserves reproduction and representation"
  database_right: not-asserted
  attribution: "Studio Tamani, with a link to the article quoted"
  agent: allowed
  agent_rests_on: "site-access.md, www.studiotamani.org, read 2026-12-18: robots.txt is open to every agent; the legal notice reserves reproduction and is silent on robots, scraping, mining and AI"
  program: unknown
  program_rests_on: "no sync is proposed from this record"
  model: none
access:
  mode: scrape
  format: html
  cadence: "continuous: a daily news site; the articles read are dated 2024-10-01 and 2025-05-25, within two years of the survey"
  volume: "articles"
  rate: none
scorecard:
  date: 2026-12-18
  completeness: unknown
  identity: 0
  coordinates: 0
  names: 1
  signal: 0
  terms: 1
  access: 1
  cadence: 2
  total: unknown
  verdict: curator-list
status: looked-at
issue: none
looked_at: 2026-12-18
---

# Studio Tamani

A news radio and site of Mali, in French and in four national languages, run by the Fondation
Hirondelle. Looked at on 2026-12-18 because the Mopti survey read it as the source written from
inside the country. The government's portal of the regions (`fuga.gouv.ml`) could not be read:
its certificate names another host, so its `robots.txt` is unreachable (the access table). No
site of the national tourism office was found.

**What it sorts its places into.** Nothing: it is a news site. Its reports from Mopti name the
town's events and trades in the running text, with no coordinate and no identifier.

**Terms ([the access table](../site-access.md), 2026-12-18).** `www.studiotamani.org`: `allowed`.
`robots.txt` is `User-agent: *` with an empty `Disallow:` and names no Anthropic agent. The
legal notice says no information on the site may be "reproduite, représentée, modifiée,
rediffusée" without the foundation's consent. A bar on copying is no bar on reading.

**What decides it.** Identity 0, so the verdict is `curator-list`. A report is read once by a
person; it is not a list anyone would sync.

**What the survey measured.** Two articles by fetch: the yearly replastering of Mopti's Grand
Mosque (2025-05-25) and the pinasse as the river transport between Mopti, Timbuktu and Gao
(2024-10-01). The Mopti survey of 2026-12-18 counted it on 0 of the 23 entries of
`db/catalogue-coverage/expectations/mopti.jsonl`: the replastering was named by no second
source, and a report on how people travel is not a recommendation to a visitor, so the pinasse
journey was not counted to it. The `kinds` are empty for that reason. With foreign governments
advising against all travel to the region (the guides read carry such a notice), no tourism page written in Mali
was found, and the list rests on foreign guides and the own list.
