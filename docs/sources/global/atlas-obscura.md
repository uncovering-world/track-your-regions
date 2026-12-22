---
slug: atlas-obscura
name: Atlas Obscura's places, read as Wikidata's Atlas Obscura place ID
publisher: Atlas Obscura (the listing); the link to it is Wikidata's (P7772), under CC0
urls:
  home: https://www.atlasobscura.com/
  dataset: none (the links are read from the Wikidata JSON dump)
  api: none
  terms: https://www.atlasobscura.com/terms
family: commercial
kinds: [public-art, monuments-and-memorials, art-museums, archaeology, places-of-worship, bridges-and-engineering, towers, history-museums, science-and-nature-museums, specialty-museums]
tier: world
unit: { level: any, code: none, name: any }
row:
  identity: "Atlas Obscura's place slug (places/cadillac-ranch); Wikidata's P7772 carries it on 17,638 items in the dump of 2026-10-19, 16,334 of them with a coordinate"
  wikidata_link: P7772
  coordinates: most
  languages: [en]
  signal: "being listed: an editorial selection of curious and remarkable places, read as the presence of the identifier on an item"
terms:
  licence: "for the signal: Wikidata's CC0 statement; the site's own terms page answered 403 on 2026-10-25 and was not read"
  database_right: unknown
  attribution: "none needed for the Wikidata statement; nothing of the site is shown"
  agent: refused
  agent_rests_on: "site-access.md, www.atlasobscura.com, read again 2026-12-17: every page answers 403 to the fetch tool"
  program: allowed
  program_rests_on: "read only as Wikidata's P7772 statements, CC0, from the dump; the site itself is not called"
  model: none
access:
  mode: dump
  format: "the P7772 statements of the Wikidata JSON dump"
  cadence: "continuous on Wikidata; monthly in the dump"
  volume: "17,638 items"
  rate: none
scorecard:
  date: 2026-10-25
  completeness: 1
  identity: 2
  coordinates: 1
  names: 1
  signal: 1
  terms: 2
  access: 2
  cadence: 2
  total: 12
  verdict: adoptable
status: adopted
issue: 2034
looked_at: 2026-10-25
---

# Atlas Obscura, read through Wikidata

A guide to curious and remarkable places: odd museums, outsider art, follies, famous fountains
and murals, ruins and engineering. Looked at by #1977 as a signal of fame for the kinds where
Wikipedia's editions miss what a traveller goes to see. It is never read as a site. What the
catalogue would use is the fact that a Wikidata item carries an Atlas Obscura place ID. That
fact is a Wikidata statement under CC0, written by Wikidata's editors, and is read from the
dump.

**What was measured (2026-10-25)**, on the dump of 2026-10-19 and the calibration lists of #1864:

- **On the calibration lists.** Atlas Obscura marks 20 of the 34 Public art calibration entries under the 22-edition
  line, and no other travel platform marks one it does not. Among them are the Crown Fountain
  (13 editions), Cadillac Ranch (10), the Kelpies (17), Salvation Mountain (10), Spoonbridge and
  Cherry (2), Escadaria Selarón (11) and Puppy in Bilbao (9). It also marks 11 of the 29
  Monuments & memorials entries the kind does not offer, among them the Monument to the Battle
  of the Nations, Patuxai and the Canadian National Vimy Memorial, and 13 of the 49 Art Museums
  entries the kind does not offer.
- **On the catalogue.** It sits on 48 % of the admitted Public art and 34 % of the admitted
  Monuments & memorials.
- **How selective it is.** Of the 16,334 places with a coordinate that carry it, a Wikivoyage
  edition uses 43.9 %, against 2.0 % of all places. Of the 1,050 sculptures, statues, murals and
  fountains among them, 64 have 20 or more Wikipedia editions, so as a gate for Public art it
  brings about a thousand places, the calibration list's misses among them.

**Completeness.** It is a selection, not a register. It is strongest in the United States
(5,775 of the places) and the United Kingdom (1,846), and the link is as complete as
Wikidata's editors made it: a place Atlas Obscura lists may lack the statement.

**Terms.** `robots.txt` on www.atlasobscura.com closes `/search`, `/admin` and editing paths
to every agent and leaves `/places/` open. The terms page answered 403 to the fetch on
2026-10-25, as it is noted in `site-access.md`, so no page of the site is counted on. The
score of 2 for terms is the Wikidata statement's: nothing of Atlas Obscura's is copied or shown. Read again on 2026-12-17, every page of the site answered 403 to the fetch tool, and its line in `site-access.md` now refuses it. The Wikidata statement this record reads is not the site, so the program's verdict stands.

**Measured again for Public art (#1992, 2026-10-25)**, on a pool of 196,140 items in the closure
of the kind's classes, wider than the run's
([report](../../research/2026-10-25-how-public-art-enters-the-catalogue.md)):

- It marks 21 of the 30 calibration entries the kind's classes reach under the line. It also marks
  7 of the 16 street-art entries no class reaches, among them Leake Street, Balmy Alley and
  Djerbahood.
- Under the line it is on 744 pool items with one edition or more, and 510 with two or more.
- A sample of 40 of the 510 held about 24 sights, about 8 roadside giants and about 8 items
  that are not public art.

## Adopted (2026-10-31, #2034, ADR-0169)

Public art read it as one of the two marks of its marks door, superseded by [ADR-0175](../../decisions/0175-a-place-kind-admits-by-quantiles-of-its-own-pool.md): a work
that passes the kind's rule, that a Wikivoyage edition uses **or** whose item carries an Atlas
Obscura place ID, and that the latest year reads 20,000 times or over enters, whatever its count of
Wikipedia editions, for a curator — the maintainer's decision of 2026-10-30 on #2034, sized on the
#1997 report (20,000 readers reaches 15 of the calibration list's missing tops in 207 places; 25,000 only 9).
No `experience_sources` row is written from it: the mark enters Public art's own run (source 3), and
the arrival names it in the curator's question ("Atlas Obscura lists it"). The statement is read from
the subset's entity JSON as the street-art rule reads it (`fetchStreetArtMarks`, `subset/streetArt.ts`);
the site is never called, and nothing of it is shown. With no Wikivoyage usage build the guide's half
of the door is silent and this mark still speaks.

## The world bars (2026-11-02, #2251, ADR-0175)

Every place kind of the place pass now reads the listing as a guide's mark: a candidate that
carries an Atlas Obscura place ID, or that a Wikivoyage edition uses, enters at the kind's own
pool's 90th percentile of readers a year (`places/worldBars.ts`, `readAtlas`, read from the subset
through `fetchStreetArtMarks`). With the mark the review's point admitted 147 more places, among
them Florence's Porcellino, Munich's Glockenspiel, Chicago's Crown Fountain and Madrid's Fuente del
Ángel Caído, and calibration recall moved from 0.850 to 0.852 with the judged noise unchanged.
