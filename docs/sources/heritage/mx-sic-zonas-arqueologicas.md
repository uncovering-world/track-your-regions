---
slug: mx-sic-zonas-arqueologicas
name: Zonas arqueológicas abiertas al público (Sistema de Información Cultural)
publisher: Secretaría de Cultura, Gobierno de México (Sistema de Información Cultural, from INAH's records)
urls:
  home: https://sic.cultura.gob.mx/
  dataset: https://sic.cultura.gob.mx/datos.php
  api: none
  terms: https://sic.cultura.gob.mx/datos.php
family: registry
kinds: [archaeology]
tier: regional
unit: { level: country, code: MX, name: Mexico }
row:
  identity: "zona_arqueologica_id, the system's own number; no Wikidata property carries it (P13690 is the system's museums only)"
  wikidata_link: none
  coordinates: all
  languages: [es]
  signal: "the zone is open to the public: the register is of the zones INAH opens to visitors"
terms:
  licence: "no named licence; the page's 'Uso de los Datos' allows use 'siempre y cuando su uso sea legítimo y legal' and requires credit"
  database_right: unknown
  attribution: "Secretaría de Cultura, Sistema de Información Cultural, <date of the file>"
  agent: allowed
  agent_rests_on: "site-access.md, sic.cultura.gob.mx, read 2026-12-13"
  program: allowed
  program_rests_on: "a published dump under its publisher's rules (ADR-0148): the CSV the data page offers, with its use clause"
  model: none
access:
  mode: dump
  format: "CSV (and JSON, XML), Latin-1"
  cadence: "rows carry their date of change (fecha_mod)"
  volume: "195 rows (2026-12-13)"
  rate: none
scorecard:
  date: 2026-12-13
  completeness: 2
  identity: 1
  coordinates: 2
  names: 1
  signal: 2
  terms: 1
  access: 2
  cadence: 1
  total: 12
  verdict: adoptable
status: looked-at
issue: 1337
looked_at: 2026-12-13
---

# Mexico's archaeological zones open to the public

The archaeological zones INAH opens to visitors, as the Secretaría de Cultura's Sistema de
Información Cultural publishes them. #1337 looked at it as a candidate for the first register
outside Europe (ADR-0256), and it was the runner-up to Brazil's IPHAN register (`br-iphan-sicg`).

**What was measured (2026-12-13).** The CSV was read whole:
- 195 rows, every one with a point and a link to its page on the system (`link_sic`).
- Each row has the INEGI state, municipality and locality codes, an address, a telephone, a web
  page and an e-mail, and its date of change.
- There is no protection class, no picture and no description.
- 36 zones have no archaeological site on Wikidata within 3 km, and 52 within 1 km. So the
  register adds about three dozen places to what Wikidata holds.

**Why it is not the first.** Its terms pass, but it is shallow, and the connector's shape would be
tested on a register that holds almost no rows Wikidata lacks. Its one strength is the signal: a
zone in it is open to visitors. That is the field Brazil's archaeological records lack, and why
ADR-0256 decision 6 keeps those records out.

**The fuller registers were not readable.**
- INAH's register of monuments and archaeological zones is not published.
- Its open-data portal (`datos.inah.gob.mx`) has, under no stated licence, only the catalogue's
  additions of 2023 to 2025, with no coordinates.
- The national portal `www.datos.gob.mx` answers 403 to `robots.txt`.
