# ADR-0300: An article about a house is read from Wikimedia's weekly search index

**Date:** 2026-12-23
**Status:** Accepted — decision 6 narrowed by [ADR-0332](0332-wikimedia-commons-is-read-whole-from-its-weekly-search-index.md)
**Narrows:** [ADR-0293](0293-a-famous-persons-place-is-found-by-their-life-or-by-the-house-that-keeps-it.md) decision 4, [ADR-0294](0294-a-photo-says-what-a-marker-without-words-marks-and-a-place-of-study-alone-is-out.md) decision 5

---

## Context

*Famous people's places* finds Finca Vigía near Havana by its Wikipedia article. ADR-0101 takes a read of more than 50
requests from a dump. ADR-0293 decision 4 made an exception for the articles, some 10,000 live requests, because no dump
was known to hold an article's text at a usable size. ADR-0294 decision 5 made one for the photos on Commons. The product
review stopped both reads on 2026-12-23, and repeated that nothing is looked for the first time by asking a live service
many times.

There is such a dump. Wikimedia publishes [its search indexes](https://dumps.wikimedia.org/other/cirrus_search_index/)
every week and keeps the last four. Each wiki has its own directory of bzip2 files with one JSON document a page. On
2026-12-23 the documents of Finca Vigía, the Frida Kahlo Museum and the Bulgakov Museum in Moscow were looked at. They
hold the opening, the whole text, the revision, the linked titles, the redirects and the Wikidata item.

| Read | Size | Candidate houses it covers, of 12,119 with an article |
|---|---:|---:|
| Ten Wikipedias: en, fr, de, ca, es, it, ru, pt, nl, pl | about 113 GB | 11,633 |
| Twenty more, among them ja, zh, uk, ar, fa | about 57 GB | 414 more |
| Commons' files | 152.5 GB | none; 27 places by a photo |

## Decision

1. **The articles are read from the search index and from nowhere else.** There is no live way in, not even where the
   copy is missing: the run then refuses to start and says so.
2. **Thirty editions are read,** those of the table. A house whose article is in none of them stays unread. Ten
   editions alone would leave out houses of Japan, China and the Arab countries.
3. **A build keeps only what the houses need:** of each candidate's article the opening, the first 4,000 characters, the
   revision and the titles it links and names there, each with its Wikidata item.
4. **A build is started by an admin, and keeps what it has read, file by file.** No schedule starts one. One the
   network cut goes on from the file it was at, with the run it began with, and does not read again an edition kept in
   the last four weeks. A handful of houses found since then waits for a later build. A file counts as whole by the host's
   size and a clean end of its bzip2 stream, since the host publishes no checksum. A run counts as whole by its
   `_SUCCESS` in every edition.
5. **Who is a person is read from the local Wikidata copy.** A linked item the copy does not hold is not asked about, and
   the run says how many there were. The copy's next build takes them in.
6. **The photos wait.** ADR-0294's reading of Commons is not started live. Whether 152 GB are worth it is decided from a
   sample, with a decision of its own.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Go on asking Wikipedia at a slow pace | About 10,000 requests to find things for the first time, against ADR-0101 and the maintainer's word. |
| The XML export of page contents | It holds wikitext, which has to be rendered before it reads as the text the question was measured on, and no item of the page. |
| Read ten editions | It covers 96 % of the houses and tilts the kind further towards Europe. |
| A list of English categories such as "1899 births" to tell a person | It would need a list for each language, and Wikidata says it once for all of them. |

## Consequences

**Positive:**
- No live requests, and an article is read again only with a new build.
- A run of the houses can be repeated without asking anybody but the model.

**Negative / Trade-offs:**
- About 170 GB are downloaded for some 12,000 articles, so a build is rare.
- An article edited since the build is read as it was.
- A house of a person the Wikidata copy does not hold is found only after that copy's next build. In a trial, 103 of 511
  linked people were not in it.
- The markers with no words stay unread until decision 6 is settled.

## References

- Related ADRs: ADR-0101, ADR-0106, ADR-0195, ADR-0299
- PR / issue: #3426, Epic #3332
