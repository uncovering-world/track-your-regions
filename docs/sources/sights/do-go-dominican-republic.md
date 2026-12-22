---
slug: do-go-dominican-republic
name: "GoDominicanRepublic.com"
publisher: "Ministerio de Turismo de la República Dominicana (footer: \"© 2026 Dominican Republic Ministry of Tourism. All Rights Reserved\")"
urls:
  home: https://www.godominicanrepublic.com/
  dataset: none
  api: none
  terms: https://www.godominicanrepublic.com/privacy-policy
family: tourism-board
kinds: [festivals-and-events]
tier: regional
unit: { level: country, code: DO, name: Dominican Republic }
row:
  identity: "the site's own page per attraction (a slug under /things-to-do/) or blog post (/blog/post/)"
  wikidata_link: none
  coordinates: unknown
  languages: [en, es, fr, de, it, pt]
  signal: "the ministry's own attraction pages and its blog's lists of things to do"
terms:
  licence: "none named; the footer reserves all rights to the Ministry of Tourism"
  database_right: unknown
  attribution: "GoDominicanRepublic.com, Ministerio de Turismo de la República Dominicana"
  agent: allowed
  agent_rests_on: "site-access.md, www.godominicanrepublic.com, read 2026-12-18: robots.txt allows every agent and closes only /admin and /api/; no terms page is linked, and the privacy policy says nothing of automated reading"
  program: unknown
  program_rests_on: "no sync is proposed from this record"
  model: none
access:
  mode: scrape
  format: html
  cadence: "unknown: the blog post read is undated on its page; some attraction pages redirect to a generic page"
  volume: unknown
  rate: none
scorecard:
  date: 2026-12-18
  completeness: unknown
  identity: 1
  coordinates: unknown
  names: 1
  signal: 1
  terms: 1
  access: 1
  cadence: unknown
  total: unknown
  verdict: provisional
status: looked-at
issue: none
looked_at: 2026-12-18
---

# GoDominicanRepublic.com

The Dominican Ministry of Tourism's official site, with English, Spanish and four other
editions (`es.godominicanrepublic.com` and paths per language). Looked at on 2026-12-18 because
the Higüey survey read it as the source written from inside the country ([the access
table](../site-access.md)).

**What it sorts its places into.** Destinations, *Things to do* (one page per attraction, tagged
by theme such as museums or family activities), places to stay, and a blog of lists. It has no
page for Higüey itself: the town's sights stand as attraction pages of their own, and its
surroundings turn up in the blog's lists of things to do from Punta Cana.

**Terms ([the access table](../site-access.md), 2026-12-18).** `www.godominicanrepublic.com`:
`allowed`. `robots.txt` is one `User-agent: *` group, `Allow: /`, closing `/admin` and `/api/`,
the same through the fetch tool and to an ordinary client; `/.well-known/tdmrep.json` answers
404. No terms page is linked; the footer links a privacy policy, which says nothing of robots,
scraping, mining or AI.

**What decides it.** Not decided: completeness against the region's list of known places is measured by the
Higüey list, so the total is `unknown` and the verdict `provisional`.

**What the survey measured.** Three pages by fetch, one at a time: the basilica's page, the page
of the Museo Casa Fuerte Juan Ponce de León and the Spanish blog post of 25 things to do in Punta
Cana; the Museo de la Altagracia's page redirects to a generic page and was counted from the title
of its result in a search of the site for Higüey, as a partial reading. The Higüey survey of
2026-12-18 counted it on 10 of the 17 entries of
`db/catalogue-coverage/expectations/higuey.jsonl`: 6 places, 2 events, 1 work and 1 activity. The
kinds in the front matter are those under which the survey filed two or more of the entries it is
named on. It is the only second source of 3 entries: 1 also on the survey's own list, 1 also
named by Routard and 1 also named by Listín Diario.
