---
slug: openstreetmap-famous-people-markers
name: OpenStreetMap's plaques and stones that name a famous person
publisher: OpenStreetMap contributors (data); the OpenStreetMap Foundation (the planet file)
urls:
  home: https://www.openstreetmap.org/
  dataset: https://planet.openstreetmap.org/
  api: none
  terms: https://opendatacommons.org/licenses/odbl/1-0/
family: global
kinds: [famous-peoples-places]
tier: world
unit: { level: any, code: none, name: "the world, read from the catalogue's OpenStreetMap layer (ADR-0134)" }
row:
  identity: "an OSM object (node/12853567920), unstable across re-mapping"
  wikidata_link: tag
  coordinates: all
  languages: [the inscription's own]
  signal: "the person's fame: the lists of db/famous-people/, and what the inscription says the person did there (ADR-0277)"
terms:
  licence: "ODbL 1.0"
  database_right: share-alike
  attribution: "© OpenStreetMap contributors, ODbL"
  agent: unknown
  agent_rests_on: "no line in site-access.md: not judged for an agent reading pages"
  program: allowed
  program_rests_on: "read from the layer cut from the planet file, a published dump (openstreetmap-planet.md); no request of its own"
  model: "a listed person's name and the marker's inscription, up to 900 characters, asked of Jev; ODbL places no bar on that use"
access:
  mode: dump
  format: "the osm_objects table of the layer"
  cadence: "as the layer is built"
  volume: "1,763 markers naming a listed person, 1,134 of their 1,782 pairs with an inscription (layer of 2026-12-14)"
  rate: none
scorecard:
  date: 2026-12-22
  completeness: 1
  identity: 1
  coordinates: 2
  names: 1
  signal: 2
  terms: 1
  access: 2
  cadence: 2
  total: 12
  verdict: adoptable
status: adopted
issue: 1884
looked_at: 2026-12-22
---

# OpenStreetMap's plaques and stones that name a famous person

The source of Famous people's places (`experience_sources` id 14, *Famous people's markers*).
It is read from the layer [`openstreetmap-planet.md`](openstreetmap-planet.md) describes, whose terms
are that record's. The rule is ADR-0277, what the places are called is ADR-0281, and the code is
`docs/tech/experiences.md` § Famous people's places.

**What was measured** (2026-12-22, read-only, the layer current to 2026-12-14). 1,763 markers name a
listed person, 1,782 pairs of a marker and a person. 1,134 pairs have an inscription. Jev reads 628
of them as a place of the person's life at 0.6 or more, and one place per person within 150 m leaves
609 places: 126 of people on the world list (76 people) and 483 of the local one (381 people). 143
name a picture on Commons.

**Who the people are** (#3363, ADR-0290) is not on the map. The run reads it from two kept copies, of whose
sources the terms hold there: Wikidata's English description (CC0) and the article English Wikipedia's structure ties to
the item. On 2026-12-22, 457 of the 459 people held had a description, and all 459 an English article.

**Scorecard notes.**
- **Completeness: 1.** 641 of the 1,763 markers have no inscription, and a photo on Commons speaks for 34 of them
  (ADR-0294, [`wikimedia-commons-geosearch.md`](wikimedia-commons-geosearch.md)). A run reads those photos, and
  the photo of a place whose object names none, from the kept copy of Commons' search index (ADR-0332). The one at Einstein's
  home on Haberlandstraße in Berlin is among these (`node/671785382`): a transparent board of 2013, tagged
  `plaque`, with an older stone beside it. The genre is European: 124 of the study's 127 places of the world
  list are in or around Europe.
- **Identity: 1.** An object re-mapped under another id is another place to the run.
- **Names: 1.** Few markers carry a name; the catalogue names the place by the person and what they did
  there. 123 of the 610 held share a name with another: five are "Maurice Ravel: lived here".
- **Terms: 1.** Share-alike, met by the provenance each place keeps (`metadata.markerObject`, ADR-0059).

## The tagging docs (read on 2026-12-22, #1884)

Read on the OpenStreetMap wiki, whose `/wiki/` pages are open to every agent
([`site-access.md`](../site-access.md)) and whose text is under CC BY-SA 2.0.

- **`memorial=*`** (<https://wiki.openstreetmap.org/wiki/Key:memorial>): "Type of a memorial." A
  `plaque` is "a plate of metal, ceramic, stone, wood, or other material, typically attached to a
  wall", a `stone` "A stone with an inscription, picture, or similar", a `blue_plaque` a sign put up
  in the United Kingdom and elsewhere, a `stele` a stele. The page does not document `tablet`, which
  mappers use.
- **`subject:wikidata=*`** (<https://wiki.openstreetmap.org/wiki/Key:subject:wikidata>): "The
  Wikidata ID of the subject that the feature is about (explains, commemorates, symbolizes, etc.)".
  Several are parted by a semicolon. So the tag says whom a marker is about and not that they lived
  there, which is why the inscription is read.
- **`inscription=*`** (<https://wiki.openstreetmap.org/wiki/Key:inscription>): "Text which is written
  on an object." A value holds at most 255 characters, so some mappers go on in `inscription:1` and
  `inscription:2`; a line break is a newline, `|` or a spaced slash.

What the reading settles: the run reads `inscription`, else `inscription:en`. It does not join the
numbered keys and reads no other language's key, and twelve markers of listed people have only those.
Viscount Slim's birthplace in Bristol ("Born here on 6th August 1891") and Bertha von Suttner's house
in Georgia are two of them.
