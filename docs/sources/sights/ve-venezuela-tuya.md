---
slug: ve-venezuela-tuya
name: Venezuela Tuya
publisher: "VENEZUELATUYA.COM, S.A., a Venezuelan travel guide and travel agency (RIF J-30713331-7)"
urls:
  home: https://www.venezuelatuya.com/
  dataset: none
  api: none
  terms: https://www.venezuelatuya.com/siteinfo/condicionesdeuso.htm
family: commercial
kinds: [beaches-and-swimming, towns-and-villages, natural-landmarks, markets, outdoor-activities, castles-and-fortresses, places-of-worship, national-parks-and-reserves]
tier: regional
unit: { level: country, code: VE, name: Venezuela }
row:
  identity: "a page per place or area, named by its file (<region>/<place>.htm); no identifier"
  wikidata_link: none
  coordinates: none
  languages: [es, en]
  signal: "being given a page, or named on one, in the guide's chapter on Margarita and Coche"
terms:
  licence: "none; § 2 of the conditions of use limits the site to personal use and forbids reproducing or copying it, § 7 allows its information in non-commercial articles with the URL credited"
  database_right: not-asserted
  attribution: "venezuelatuya.com, with the URL of the page used"
  agent: allowed
  agent_rests_on: "site-access.md, venezuelatuya.com, read 2026-12-17: robots.txt closes a few data paths to every agent and names no Anthropic agent; the conditions bar copying and are silent on robots, scraping, mining and AI"
  program: unknown
  program_rests_on: "no sync is proposed from this record"
  model: none
access:
  mode: scrape
  format: html
  cadence: "irregular; the pages read carry no date, and the footer reads 1997-2024"
  volume: "a chapter of some twenty-five pages for Margarita and Coche, beside hotel and package listings"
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
  cadence: 0
  total: unknown
  verdict: curator-list
status: looked-at
issue: none
looked_at: 2026-12-17
---

# Venezuela Tuya

A Venezuelan travel guide and agency, in Spanish with some pages in English, published since
1997. Looked at on 2026-12-17 because the Margarita Island survey read it as the source written
from inside the country. No state tourism portal for Nueva Esparta was found to read: a search for
the state's tourism corporation (Corpotur) turned up news of it and no site of its own.

**What it sorts its places into.** A chapter per region of the country. The Margarita chapter
("Margarita y Coche") is an index page with a page per town, beach and island, and a few pages on single
sights. Beside it the site
sells hotel stays, packages and tours, which were not read as recommendations.

**Terms ([the access table](../site-access.md), 2026-12-17).** `venezuelatuya.com`: `allowed`.
`robots.txt`, the same through the fetch tool and to an ordinary client, closes `/222/dat/`,
`/900/dat/`, `/902/dat/`, `/net/` and one page to every agent and names no Anthropic agent. The
conditions of use say in § 2 that the site is "único y exclusivamente para uso personal de los
Usuarios" and "Se prohíbe su modificación sin autorización previa, reproducción, duplicación,
copia", and in § 7 that its information may be used in non-commercial articles that cite the URL
it was taken from; nothing is said of robots, automated access, scraping, mining or AI. A bar on
copying is no bar on reading.

**What decides it.** Identity 0, so the verdict is `curator-list`: a place is a page's name, with
no coordinate and no identifier.

**What the survey measured.** Nine pages by fetch, one at a time: the chapter's index and eight town
or area pages.
The Margarita Island survey of 2026-12-17 counted it on 43 of the 56 entries of
`db/catalogue-coverage/expectations/margarita-island.jsonl` (by type: place 39, activity 3,
food 1), and on 8 of them it is one of only two sources. The kinds in the front matter are those
under which the survey filed three or more of the entries it is named on.
