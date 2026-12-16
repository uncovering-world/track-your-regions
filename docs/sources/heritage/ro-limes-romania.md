---
slug: ro-limes-romania
name: Romania's table of the components of Frontiers of the Roman Empire – Dacia (Programul Național Limes, Situri arheologice)
publisher: Programul Național Limes (the site names no operator; its footer reads "Copyright © - 2026 Limes")
urls:
  home: https://www.limesromania.ro/
  dataset: https://www.limesromania.ro/ro/articole/situri-arheologice/
  api: none
  terms: none
family: registry
kinds: [world-heritage]
tier: regional
unit: { level: country, code: RO, name: Romania }
row:
  identity: "the row's number in its sector (1.2, 1.5.1) and, on most rows, its code in RAN, the national archaeological register (54519.01); no World Heritage reference"
  wikidata_link: none
  coordinates: all
  languages: [ro]
  signal: "the State Party's own list of the nomination's component parts, sub-areas included"
terms:
  licence: "none stated: no terms page, a copyright line in the footer"
  database_right: unknown
  attribution: "Programul Național Limes, Situri arheologice, limesromania.ro"
  agent: allowed
  agent_rests_on: "site-access.md, www.limesromania.ro, read 2026-12-16: no robots file, no terms page"
  program: allowed
  program_rests_on: "one page read once per pass of Find component items, after robots.txt (none) under the runs' User-Agent; the points are kept as hints a curator decides on, and the table is never served"
  model: "a matched row's name, RAN code and point, in Jev's question about the hint (pointHintSuggestionController.ts)"
access:
  mode: scrape
  format: "one HTML page holding one table: number, name, frontier element, buffer and nominated areas, municipality, county, a Google Maps link with the point, links to the RAN map and record"
  cadence: "unknown: the page carries no date"
  volume: "293 rows under eight sector headings, 163 kB (2026-12-16)"
  rate: none
scorecard:
  date: 2026-12-16
  completeness: 2
  identity: 1
  coordinates: 2
  names: 1
  signal: 2
  terms: 1
  access: 1
  cadence: 0
  total: 10
  verdict: adoptable
status: adopted
issue: 3110
looked_at: 2026-12-16
---

# Romania's table of Dacia's components

The State Party's own table of the 285 component parts of Frontiers of the Roman Empire – Dacia
(1718) and their sub-areas, published by the National Limes Programme. The World Heritage list gives
all 277 of Dacia's components a point rounded to the whole minute. The table gives each row its own
point, as a Google Maps link, and most rows a code in RAN, the national archaeological register
(`ran.cimec.ro`).

**What it gives the catalogue.** Read on 2026-12-16 against the development catalogue, the table's
293 rows match 256 of the 277 parts: 231 by name, 25 by the order of the two lists. Matched points
stand a median 1,237 m from the list's (p90 1,816 m), and two more than 3 km off. Lunca – La
Bolovani is 18.6 km off and Corabia – Sucidava 6.9 km. The other 21 parts are cut or named
differently in the two lists, such as the two lines of Vețel – Micia and the three Comărnicel
towers, and get no row.

**How it is read.** The *Find component items* pass reads the page once per pass, and only when a
part of Dacia is still asked about (`services/sync/componentTables/`, #3110). It matches the rows to
the parts and offers each matched row's point on the *Where is it?* card as a hint, the `party` hint
(`docs/tech/experiences.md`). A curator moves the part to it with *Move here*. The run writes no
coordinate itself (ADR-0046) and no `experience_sources` row, because the table is a hint source,
not a source of records.

**Terms.** The site has no `robots.txt` (404 on 2026-12-16) and no terms page. The footer reads
"Copyright © - 2026 Limes". Points are facts, and the catalogue keeps one per part as a proposal and
serves no part of the table.

**Why not the dossier.** The nomination dossier on whc.unesco.org would give the same points, but
that host is `refused` in `site-access.md` (#1731). This table makes the dossier unnecessary for
Dacia.
