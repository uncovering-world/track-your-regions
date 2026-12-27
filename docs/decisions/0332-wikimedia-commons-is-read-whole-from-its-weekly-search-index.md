# ADR-0332: Wikimedia Commons is read whole from its weekly search index

**Date:** 2026-12-27
**Status:** Accepted — decisions 3 and 4 narrowed by [ADR-0337](0337-a-famous-persons-place-takes-a-photo-that-names-them-in-full.md): a famous person's place takes a photograph that names them in full, with no curator asked, and one given so is looked for again
**Narrows:** [ADR-0300](0300-an-article-about-a-house-is-read-from-wikimedias-weekly-search-index.md) decision 6, [ADR-0294](0294-a-photo-says-what-a-marker-without-words-marks-and-a-place-of-study-alone-is-out.md) decision 5

---

## Context

The catalogue's pictures come from Wikimedia Commons, and it holds no copy of what Commons says of them. On
2026-12-27 it shows 932 places without a picture. The Huguenot Monument in Franschhoek is one, while Commons has
photographs of it. Of the markers of famous people, 641 have no words on the map, and what Commons files their
photographs under would say what happened there.

ADR-0294 decision 5 asked Commons live, one marker a request. ADR-0300 stopped that, and its decision 6 left the
photographs waiting for a sample of the search index of Commons' files: 133 files, 152 GB, published every week.

One of the 133 files was read on 2026-12-27, of the run of 2026-12-20: 1,164,870 pages, 1.14 GB.

| In this one file | Files | Places without a picture they touch |
|---|---:|---:|
| Filed in the category of a place held | 7,730 | 38 |
| Depicts a place held | 6,738 | 9 |
| Taken within 60 m of a place without a picture | 151 | 95 |
| Filed or titled as a plaque, with or without a point | 3,909 | |

28 of the pictures were looked at. The ten taken beside a marker and naming its person were all right. Of the 18
picked at random among the files of a place's own category, or depicting it, about half would do: another was a
building site for Queen Street in Toronto.

## Decision

1. **The whole index of Commons' files is read,** all 133 files of one weekly run, by a build an admin starts.
   There is no live way in.
2. **Kept of a picture file:** its title, its categories, its point, what it depicts, its type, its width, height
   and size, and its licence with its copyright status, as the file's statements give them.
3. **A picture is kept for one or more of four reasons:**
   - it is filed in the Commons category of a place held, the one the local Wikidata copy links to the place's item;
   - it says it depicts a place held;
   - it was taken within 60 m of a place without a picture, or of a famous person's marker with no words;
   - it is filed or titled as a plaque, and says where it was taken.
4. **To keep a picture is not to choose it.** Being near is not enough: beside the Station of Ibrahim in Mecca the
   camera sees the whole Grand Mosque, and beside José Rizal's house in Wilhelmsfeld it sees a street sign with his
   name. A street sign is no plaque of a person either, though France files them so: "Plaque Rue Claude Bernard".
   Which picture a place shows, and who confirms it, stays with #745, #2208 and #2294.
5. **No picture is copied.** A file is shown from Commons. The index names who took it only in the free text of the
   file's page, as each uploader wrote it, so the credit of a picture chosen is asked for live, as before.
6. **A build looks for what the catalogue holds as it begins.** A place or a marker added later waits for the next
   one, and what was looked for is kept beside the copy, so "not looked for" is never read as "no picture". A build
   every three months is proposed, and no schedule starts it.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Walk the categories of plaques live | 51 requests, and they serve one need of the four. |
| Read one file of the index, or a sample | A random picture of a place's own category is right about half the time, so a choice needs all of its files, and they are spread over the 133. |
| The tables of the monthly dump | No table of Commons' dump says which category a file is in: neither `categorylinks` nor `linktarget` is published. |
| Go on asking Commons live for each place | A request for each of some 1,500 points, and the same again for the next need, against ADR-0101 decision 1. |

## Consequences

**Positive:**
- One read serves the places without a picture, the plaques, and the choice of a better picture.
- A rule of choosing can be changed and run again without asking Commons.

**Negative / Trade-offs:**
- 152 GB are downloaded for some two million rows of 1.3 GB, so a build is rare and takes hours.
- A picture uploaded since the build is not found, and one deleted since is still in the copy.
- A category Wikidata does not link to the place's item is not followed, nor are the categories under it.
- A plaque titled in a language the rule does not know is kept only for another of the reasons.

## References

- Related ADRs: ADR-0043, ADR-0101, ADR-0106, ADR-0195, ADR-0294, ADR-0300
- Related docs: `docs/tech/dumps.md` § The pictures of Wikimedia Commons, `docs/tech/external-services.md`
- PR / issue: #3463
