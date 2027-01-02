# ADR-0303: A run asks an outside service only what was not read before, and at most fifty times

**Date:** 2026-12-23
**Status:** Accepted — decision 2 narrowed by [ADR-0362](0362-the-year-a-place-was-finished-is-read-from-its-wikipedia-article.md): the articles on when places were finished have an allotment of their own
**Narrows:** [ADR-0101](0101-bulk-reads-come-from-public-dumps-and-wikidata-is-kept-as-a-wide-subset.md)
decision 1 (what stays live, and what happens at fifty requests)

---

## Context

ADR-0101 takes a bulk read from a public dump and calls a read of more than 50 requests in one run
bulk. It leaves three kinds of question live: a small one, an interactive one, and one that has to be
fresh. Nothing held a run to the number.

On 2026-12-23 the runs' own code was run over the development catalogue with the network cut off, and
every request it would have sent was counted (#3439). One pass over the ten place kinds and World
Heritage asks about 2,300 times:

| What is asked | Requests a pass |
|---|---:|
| The openings of articles about monuments and public art, one article a request | about 1,760 |
| Who took each picture, asked of Commons, 50 pictures a request | 343 |
| Which Wikidata item an article is about | about 135 |
| `robots.txt`, once a day for each host | at most 62 |

Almost every answer was in the catalogue already. The pass asks Commons about some 17,000 pictures and
has the photographer of nearly every one of them.

No published file answers the question about pictures. Commons publishes the wikitext of its file pages
and, for a part of its files, structured data. `extmetadata` is what Commons computes from both with its
own templates: the photographer's name, the licence, and whether the licence asks for a credit. To
compute the same from a dump would mean running those templates here.

## Decision

1. **What a run read from an outside service is kept, and the next run asks only for the rest.** Kept
   answers include "there is none": a file Commons does not have is not asked about every time.
2. **A run asks Wikipedia, Commons and Wikidata's items at most 50 times.** The number is held at the one
   door to them (`services/wikimediaApi.ts`), and a request asked again after a refusal counts again. A
   run that has spent its share asks no further. It finishes with what the catalogue holds, and says so
   in its closing line. What it did not reach, the next run asks for first. One reading is of no use in
   part: the articles and categories of a whole kind, asked live only where a deployment has no copy of
   them. Cut short, it ends the run of that kind, and nothing is written from half of it. A source that
   needs more states its number in the code with the reason (`SyncServiceConfig.liveRequestsPerRun`).
3. **Other services are counted and not refused.** A run asks the Wikidata Query Service and the
   OpenStreetMap services only where a deployment has no copy of their data, and without their answers
   it has nothing to write. A file fetched whole and `robots.txt` are counted too. Every run writes to
   its log how often it asked each host.
4. **Who took a picture is kept in `workbench.commons_credits`, by the picture's address.** A run asks
   Commons about pictures it has no answer for, and then about at most 250 answers older than 90 days,
   the oldest first: five requests. A photographer can correct a name or a licence, seldom.
5. **A new picture whose credit is not read yet is credited by its file's page on Commons.** The line under
   it reads "Author on the file page" and links there. CC BY 4.0 § 3(a)(2) accepts a link to the page that
   states the author and the licence. The run that reads the credit replaces it. Both the link and the
   first credit read pass a gate unasked, as the same file's (ADR-0151).
6. **A curator's click is outside all this.** It asks one small question and its answer has to be fresh.

Only Archaeology states one today, 150: the sites the map names are found through their articles, in 49
Wikipedias, and that step has to finish. The number stays for a deployment with no copy of Wikidata.
Where there is one, those articles are to be read from it, and none is asked (#3439).

## Alternatives Considered

| Option | Why rejected |
|---|---|
| Compute the credits from the Commons dumps | The names and licences come out of thousands of Commons templates. The result would differ from what the file's page says, and a credit has to be right. |
| Use the credit a place or a work already holds, with no table of its own | A row holds the credit of the picture it shows today. When its picture goes to another place, or a file turns out to be missing, the answer is lost and asked for again. A run would also have to look through two tables for one answer. |
| Ask for every credit again once a month | 343 requests for answers that seldom change. |
| Fail a run that needs more than 50 requests | A failed run leaves the whole kind as it was, for a name that can be read a run later. |
| Hold a new picture back until its credit is read | The place stands without a picture for weeks, though a link is a credit the licence accepts. A marker of a famous person's life does wait: the map names its files, and some are gone from Commons. |
| Hold every host to the 50 | A deployment without local copies would spend them on the Wikidata Query Service and never read a credit. |

## Consequences

**Positive:**
- A pass over an unchanged catalogue asks Commons at most five times a kind.
- An outside service that is down costs a run only what is new.
- The log shows which host a run leans on, so a new reader that asks too much is seen on its first run.

**Negative / Trade-offs:**
- A correction on Commons reaches the catalogue within about 90 days of the last reading, where it took
  one run.
- Fifty requests cover 2,500 pictures. A kind filled from nothing with more of them links the rest to
  their file pages until later runs read the names.

## References

- #3439: the count and the three steps
- [ADR-0043](0043-a-picture-we-show-is-one-we-may-show.md), [ADR-0182](0182-a-pictures-credit-is-as-large-as-its-surface-and-none-where-the-licence-asks-none.md): why a picture carries its credit
- Code: `backend/src/services/liveRequests.ts`, `backend/src/services/sync/commonsCredits.ts`, `db/init/18-commons-credits.sql`
