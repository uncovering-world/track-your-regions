---
slug: tw-tourism-administration
name: "Taiwan Tourism Information (臺灣觀光資訊網)"
publisher: "Tourism Administration, Ministry of Transportation and Communications (交通部觀光署), Taiwan"
urls:
  home: https://www.taiwan.net.tw/
  dataset: none
  api: none
  terms: https://www.taiwan.net.tw/m1.aspx?sNo=0042509
family: tourism-board
kinds: [places-of-worship, squares-and-streets, markets, natural-landmarks, architecture, parks-and-gardens, monuments-and-memorials, art-museums, towns-and-villages, national-parks-and-reserves, neighbourhoods, history-museums, science-and-nature-museums, historic-houses, mines-and-industrial-heritage, iconic-transport, beaches-and-swimming, specialty-museums, lighthouses]
tier: regional
unit: { level: country, code: TW, name: Taiwan }
row:
  identity: "the site's own page per attraction (m1.aspx?sNo=…&id=<number>); the number is the site's own"
  wikidata_link: none
  coordinates: unknown
  languages: [zh-TW, en, ja, ko]
  signal: "the Administration's own list of attractions per city or county, with a count shown on the page"
terms:
  licence: "none named; the copyright notice reserves text, charts and images to the Administration under Taiwan's copyright law; images carry one-time use rights, media files may not be edited or redistributed"
  database_right: unknown
  attribution: "Tourism Administration, M.O.T.C. Republic of China (Taiwan)"
  agent: allowed
  agent_rests_on: "site-access.md, www.taiwan.net.tw and eng.taiwan.net.tw, read 2026-12-16: robots.txt holds no rule, the copyright notice bars copying and says nothing of robots, scraping, mining or AI"
  program: unknown
  program_rests_on: "no sync is proposed from this record"
  model: none
access:
  mode: scrape
  format: html
  cadence: "unknown: the pages read carried 2026 events"
  volume: "77 attractions listed for Taipei City and 113 for New Taipei City on the day"
  rate: none
scorecard:
  date: 2026-12-16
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
looked_at: 2026-12-16
---

# Taiwan Tourism Information

The national tourism board's site, published by the Tourism Administration in Traditional
Chinese, English, Japanese and Korean. Looked at on 2026-12-16 because the Taipei survey read it as
the source written from inside the country ([the access table](../site-access.md)). Its sister
site for the capital, `www.travel.taipei`, answers 403 to the fetch tool and is refused.

**What it sorts its places into.** Per city or county, a list of attractions (Taipei City 77, New
Taipei City 113 on the day) beside events and ready-made day tours ("a day in Beitou's hot
springs", "Wanhua's temples and monuments", "the north coast", "the Pingxi line"). The list is
long and the board's own, not a directory of every sight: Elephant Mountain, a hike every guide
names, is not on Taipei's. It mixes what a traveller goes for (the National Palace Museum, Shilin
Night Market, Jiufen) with what a city keeps (a concert hall, a science museum, parks and
lighthouses of the north coast).

**Terms ([the access table](../site-access.md), 2026-12-16).** `www.taiwan.net.tw`:
`allowed`. `robots.txt` is a single `User-agent: *` group with no rule. The copyright notice
(版權聲明) reserves the site's text, charts and images to the Administration, gives its images one-time
use rights and asks that media files not be edited, reproduced or redistributed; it names no robot,
scraping, mining or AI use. The English edition `eng.taiwan.net.tw` answers its `/robots.txt` with an
error page that holds no rules and carries the same kind of copyright notice; it counts with the
Chinese edition as one source.

**What decides it.** Not decided: completeness against the region's list of known places is measured by the
Taipei list, so the total is `unknown` and the verdict `provisional`.

**What the survey measured.** Two list pages by fetch, one at a time (Taipei City and New Taipei
City), plus the English edition's home page and the copyright notices. The Taipei survey of
2026-12-16 counted it on 83 of the 145 entries of `db/catalogue-coverage/expectations/taipei.jsonl`:
80 places, 2 activities and 1 event. The kinds in the front matter are those under which the survey
filed two or more of the entries it is named on. It is the only second source of 2 entries, both
also on the survey's own list.
