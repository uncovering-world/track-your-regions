---
slug: wikipedia-famous-people-houses
name: Wikipedia's articles of houses that were part of a famous person's life
publisher: Wikipedia's editors (the articles); Wikidata's editors (the items); the Wikimedia Foundation (hosting)
urls:
  home: https://www.wikipedia.org/
  dataset: https://dumps.wikimedia.org/other/cirrus_search_index/
  api: https://en.wikipedia.org/w/api.php
  terms: https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use
family: global
kinds: [famous-peoples-places]
tier: world
unit: { level: any, code: none, name: "the world, read from the local Wikidata subset and each place's article" }
row:
  identity: "a Wikidata item (Q2663377), stable"
  wikidata_link: qid
  coordinates: all
  languages: [every language with a Wikipedia]
  signal: "whose life the house was part of: the person's own statements, and what the house's article says, with three Wikipedias where the person is on no list (ADR-0293)"
terms:
  licence: "CC BY-SA 4.0 (Wikipedia's text), CC0 (Wikidata)"
  database_right: none
  attribution: "none owed: no text of an article is shown, and the card links the article"
  agent: unknown
  agent_rests_on: "site-access.md has the wikis' pages; the articles come from the published dumps"
  program: allowed
  program_rests_on: "dumps.wikimedia.org is published for download, three connections a client (external-services.md)"
  model: "up to 4,000 characters of an article about a house, or five passages of the articles about a person, are sent to Jev"
access:
  mode: dump
  format: "Wikimedia's weekly search indexes, `<wiki>_content`: JSON lines in bzip2 files"
  cadence: "weekly at the host; read when an admin starts the build"
  volume: "about 170 GB in thirty editions, which hold the article of 12,047 of 12,119 houses (2026-12-23)"
  rate: "none stated; three connections a client"
scorecard:
  date: 2026-12-22
  completeness: 1
  identity: 2
  coordinates: 2
  names: 2
  signal: 2
  terms: 2
  access: 1
  cadence: 2
  total: 14
  verdict: adoptable
status: adopted
issue: 3349
looked_at: 2026-12-22
---

# Wikipedia's articles of houses that were part of a famous person's life

The second source of Famous people's places (`experience_sources` id 15, *Famous people's houses*),
beside [`openstreetmap-famous-people-markers.md`](openstreetmap-famous-people-markers.md). The rule is
ADR-0293 and the code is `docs/tech/experiences.md` § Famous people's houses.

**What was measured** (2026-12-22, read-only, with the run's own code). 11,840 places may be a home: 507 that
a listed person's statement names, and the rest by a category, a class or a name. 4,721 of the 11,776 with an
article have one in three or more Wikipedias, which is where the people an article links are asked about too.
Of the 52 places the surveys name it finds 26, and of the 58 it admitted among those read by hand one was
wrong: Harvington Hall, named by a chancellor whose family took its name from the place. ADR-0293 § Context has
what the reading was measured on.

**Scorecard notes.**
- **Completeness: 1.** About half of the places guides name are found. A house with no article is not, nor
  one whose article does not say that the person lived there, as Jan Matejko's manor in Kraków.
- **Access: 1.** The articles come in about 170 GB of files, so the copy cut from them is renewed rarely
  ([ADR-0300](../../decisions/0300-an-article-about-a-house-is-read-from-wikimedias-weekly-search-index.md)).

**The articles about the people** are read too, for the places they link
([ADR-0336](../../decisions/0336-where-a-famous-person-lived-and-worked-is-read-in-their-biographies.md)): the two longest of each
person of the world list, from Wikimedia's monthly dumps, under the same terms. Of 43 right places among 300 read by hand, 28 were
news to the catalogue. A place a biography names and never links is not found.

## What the reading settles

- A house Wikidata names no picture of is shown by a photo of Commons taken within 60 m that names its person in full,
  read from the kept copy of Commons' search index (ADR-0332, `docs/tech/dumps.md` § The pictures of Wikimedia Commons).
- An article is read in English where there is one, else in the first of the thirty editions of
  `HOUSE_EDITIONS` (`services/dumps/houseArticles/editions.ts`) that has one. 72 houses have one in none of them.
- A category says less than the article. *Historic house museums* holds town houses, manors and a cave
  dwelling besides: about half of those read were nobody's home.
- An item's own statements name whom a museum is about (`P547`, `P138`) and not that they lived there, so
  only the person's own (`P19`, `P20`, `P551`, `P937`) admit a building without its article.
- An item gives the house's address (`P6375`, else `P669` with `P670`), CC0, so it owes no credit. On the dump of
  2026-12-21, of 2,040 houses 1,033 state one and 857 give a line with a street, five
  of them World Heritage sites, which show none. Of the rest most name only a town
  or a district, a street with no number, or the house itself. A few are of another place: Villa Atma in Zakopane states
  an address in Kraków. The rule is `docs/tech/experiences.md` § The address of a house.
