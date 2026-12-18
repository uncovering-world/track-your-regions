---
slug: cn-china-southern-airlines
name: "China Southern Airlines travel guides (旅游攻略)"
publisher: "中国南方航空股份有限公司 (China Southern Airlines Company Limited), Guangzhou"
urls:
  home: https://www.csair.com/h5/cn/tourism_strategy/guonei_lvyougonglve/Sanya2/1c1mq3rja8rrb.shtml
  dataset: none
  api: none
  terms: none
family: commercial
kinds: [beaches-and-swimming, natural-landmarks, outdoor-activities, viewpoints, public-art, theme-parks, national-parks-and-reserves]
tier: regional
unit: { level: country, code: CN, name: China }
row:
  identity: "none: a place is a numbered heading inside one city's page"
  wikidata_link: none
  coordinates: none
  languages: [zh]
  signal: "being one of the numbered sights of a city's page in the airline's domestic travel guides"
terms:
  licence: "none stated; the footer reads \"Copyright(C)1997- 中国南方航空股份有限公司 版权所有\""
  database_right: not-asserted
  attribution: "中国南方航空 (China Southern Airlines)"
  agent: allowed
  agent_rests_on: "site-access.md, www.csair.com, read 2026-12-18: robots.txt closes only /about/; no terms page linked, judged on robots.txt alone"
  program: unknown
  program_rests_on: "no sync is proposed from this record"
  model: none
access:
  mode: scrape
  format: html
  cadence: "unknown: the page read carries no date, and the publisher states no frequency"
  volume: "one page per city, a numbered list of sights"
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
  cadence: unknown
  total: unknown
  verdict: curator-list
status: looked-at
issue: none
looked_at: 2026-12-18
---

# China Southern Airlines travel guides

The domestic travel guides (国内旅游攻略) of a Chinese state-owned airline, written in Chinese for
Chinese travellers, on the airline's own site. Looked at on 2026-12-18 because the Sanya survey
read it as its source written from inside the country, in Chinese: the city's tourism board
(`www.visitsanya.com`, with a Chinese edition) is refused by its terms, the city government's host
did not answer, and the provincial tourism department's home page gave the fetch tool no data
(`site-access.md`).

**What it sorts its places into.** One page per city, a numbered list of sights,
each heading followed by a few paragraphs that name what to see and do inside the sight: its
halls, statues, shows, viewpoints and water sports. Names are given in Chinese only. No
coordinates, no identifiers, no date.

**Terms ([the access table](../site-access.md), 2026-12-18).** `www.csair.com`: `allowed`.
`robots.txt`, the same through the fetch tool and to an ordinary client: `User-agent: *` /
`Disallow: /about/`; no Anthropic agent named. The footer links no terms page, only a privacy
notice drawn by script, so the site is judged on `robots.txt` alone. Footer: "Copyright(C)1997-
中国南方航空股份有限公司 版权所有".

**What decides it.** Identity 0, so the verdict is `curator-list`. The page carries no date and
the publisher states no frequency, so cadence is `unknown` and the total with it.

**What the survey measured.** One page by fetch, the Sanya guide. The Sanya survey of 2026-12-18
counted it on 23 of the 57 entries of `db/catalogue-coverage/expectations/sanya.jsonl` (by type:
place 19, activity 3, work 1). On 1 of them nothing else but the surveyor's own list names the
entry. The kinds in the front matter are those under which the survey filed two or more of the
entries it is named on.
