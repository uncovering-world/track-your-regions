---
slug: tt-visit-trinbago
name: "visitTrinbago"
publisher: "Tourism Trinidad Limited (the site's footer links its company page; the terms say only \"we\")"
urls:
  home: https://visittrinbago.tt/
  dataset: none
  api: none
  terms: https://visittrinbago.tt/terms-of-use/
family: tourism-board
kinds: [architecture, festivals-and-events, national-parks-and-reserves, regional-food, intangible-heritage, parks-and-gardens, beaches-and-swimming, wildlife-encounters, natural-landmarks]
tier: regional
unit: { level: region, code: TT, name: Trinidad }
row:
  identity: "the site's own page per attraction, tour or article (a slug under /things-to-do/, /attractions/ or /blog/)"
  wikidata_link: none
  coordinates: unknown
  languages: [en]
  signal: "the board's own theme pages (nature and wildlife, beaches, cuisine, hiking, Carnival, festivals), its tours and its blog; the attractions directory is a directory and is not counted"
terms:
  licence: "none named; the terms reserve the site's material to the publisher and its licensors, and bar republishing and reproducing it without permission"
  database_right: unknown
  attribution: "visitTrinbago, Tourism Trinidad Limited"
  agent: allowed
  agent_rests_on: "site-access.md, visittrinbago.tt, read 2026-12-17: robots.txt closes only WordPress paths, and the terms bar republishing and reproducing and say nothing of robots, scraping, mining or AI"
  program: unknown
  program_rests_on: "no sync is proposed from this record"
  model: none
access:
  mode: scrape
  format: html
  cadence: "unknown: the blog read carried a long-weekend list for March 2026"
  volume: "unknown: the attractions directory loads its entries by script and shows none to a fetch"
  rate: none
scorecard:
  date: 2026-12-17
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
looked_at: 2026-12-17
---

# visitTrinbago

The tourism board's site for Trinidad, published by Tourism Trinidad Limited in English; the
older address `www.visittrinidad.tt` redirects to it. Looked at on 2026-12-17 because the Port
of Spain survey read it as the source written from inside the country
([the access table](../site-access.md)). The National Trust of Trinidad and Tobago, whose pages
Wikivoyage links for the city's buildings, answers 403 and is refused.

**What it sorts its places into.** Theme pages under *Things to do* (Carnival, festivals and
culture, cuisine, hiking, nature and wildlife, beaches, tours, sports, yachting), tour pages,
a blog, and an attractions directory filtered by category and place. The theme pages are the
board's own choice, short and leaning to nature, food and festivals; it has no page for Port
of Spain itself, whose buildings it names in a tour of the "heritage city", a page on the
Savannah and an article on the Magnificent Seven. The directory loads its entries by script and
shows none to a fetch, and a directory of every attraction is not a recommendation, so none of
its pages was counted.

**Terms ([the access table](../site-access.md), 2026-12-17).** `visittrinbago.tt`: `allowed`.
`robots.txt` is a single `User-Agent: *` group closing `/wp-admin/` and `/wp-content/plugins/`,
the same through the fetch tool and to an ordinary client. The terms of use reserve the
material: "The material on this website must not be republished online or offline without our
permission" (1.1), and "must not be reproduced without our prior consent" (1.2); they name no
robot, scraping, mining or AI use.

**What decides it.** Not decided: completeness against the region's list of known places is measured by the
Port of Spain list, so the total is `unknown` and the verdict `provisional`.

**What the survey measured.** Sixteen pages by fetch, one at a time: the home page, the *Things
to do* overview, seven theme pages (tours, nature and wildlife, cuisine, beaches, festivals,
hiking, Carnival), the directory's front page, two tour pages, the Savannah's page, the
Magnificent Seven article, one long-weekend article and the terms. The Port of Spain survey of 2026-12-17 counted it on 44
of the 78 entries of `db/catalogue-coverage/expectations/port-of-spain.jsonl`: 27 places, 7
activities, 5 events, 4 foods and 1 drink. The kinds in the front matter are those under which
the survey filed two or more of the entries it is named on. It is the only second source of 14
entries: 11 also on the survey's own list (four of the Magnificent Seven among them) and 3 also
named by Rough Guides.
