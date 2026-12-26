# ADR-0294: A photo says what a marker without words marks, and a place of study alone is out

**Date:** 2026-12-23
**Status:** Accepted — decision 5 narrowed by [ADR-0300](0300-an-article-about-a-house-is-read-from-wikimedias-weekly-search-index.md) and [ADR-0332](0332-wikimedia-commons-is-read-whole-from-its-weekly-search-index.md)
**Narrows:** [ADR-0277](0277-a-marker-of-a-famous-persons-life-enters-on-the-persons-fame.md) decision 5, [ADR-0281](0281-famous-peoples-places-are-a-kind-named-by-what-happened-there.md) decision 1

---

## Context

Famous people's places reads the inscription of a marker to learn whether the person's life touched the
place (ADR-0277). Of the 1,763 markers that name a listed person, 641 have no inscription on OpenStreetMap
and are left out. The one at Haberlandstraße 8 in Berlin is among them (`node/671785382`), where Albert
Einstein lived.

Commons knows more. Its volunteers file photos of commemorative plaques by what the plaque says:
"Here-lived plaques in Berlin", "Here-was-born plaques in Kraków". London files each blue plaque by its own
sentence: "William Blake lived here (blue plaque), Lambeth".

What was measured on 2026-12-22 (#3349), over the photos taken within 60 m of 640 of the 641 markers:

- **Nearness says nothing.** The photo of Rudolf Breitscheid's plaque was taken 9.5 m from Einstein's marker.
- **The full name and the act together say it.** Photos that name the person in full and are filed by what
  happened speak for 34 markers, 35 pairs of a marker and a person. Each pair was read by eye. In 32 the
  act happened at that spot. The other three, at two places, are in Consequences.
- **The dumps do not hold it.** The Commons runs of 2026-11-01 and 2026-12-01 publish the coordinates of files
  (`geo_tags`, 0.79 GB) and the pages (`page`, 7.47 GB), and no table of categories: neither `categorylinks`
  nor `linktarget` is in them. A file's categories are only in the text of every page, 126 GB.

A second question came up on the same list. Twelve of the 612 places held are where the person only studied:
the school Roald Dahl went to, a gymnasium of Stefan Zweig's. A traveller finds nothing of the person there.

## Decision

1. **A marker without an inscription enters by a photo beside it.** The photo was taken within 60 m of the marker, names
   the person in full, and is filed under a category that says what they did there. A marker with an
   inscription is read by it alone, as before.
2. **A name in full** is one the person's list, Wikidata's labels or the titles of their Wikipedia articles give,
   found as whole words in the photo's title or in a category. A surname alone is never enough. A name of one
   word, "Voltaire", counts only where a category is that word alone.
3. **The act is the category's own,** said in one of two ways:
   - of the plaque: "Here-lived plaques in Berlin", "Here-was-born", "Here-studied", "Here-worked", "Here-died".
     It is then the act of everybody the photo names in full;
   - of one person in one phrase, their full name and the act right after it: "Noël Coward lived here (blue
     plaque), Belgravia". It is then that person's alone. "Lived near here" says nothing of this spot.

   Any other category, "Here-stayed" among them, says nothing. The acts of several photos are joined.
4. **The place is as any other of the kind.** Its title, types and card are made from the acts. Where the map
   names no picture, it shows the photo, with its credit. The subject's `read_from` is `photo`, so a curator
   sees that a photo said it. The words on the plaque are not typed off the photo.
5. **Commons is asked live,** one marker a request, one request in five seconds. This is an exception to
   ADR-0101 decision 1, which takes a read of more than 50 requests from a dump: no dump of a usable size holds
   the categories. What Commons answered is kept whole and asked again after 90 days, or when the marker moves.
   **An answer that did not come is never "no photo":** a held place stands, and a new one waits. The
   Action API refuses under HTTP 200 with an `error` in the body, and that is no answer either.
6. **A place where the person only studied is not in the kind** (the maintainer, 2026-12-22). It stays where
   somebody else the place names was born, lived, worked or died there, or where the person's own museum
   stands. Birthplaces stay. A place whose acts are not known is not such a place. The rule is the kind's
   and holds for every source. "Studied" beside another act stays in the title, and the type *Place of study*
   holds those places.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Admit every marker without words, since the map ties it to the person | The tag says whom a marker is about, and not that they lived there. Of the 1,134 inscriptions read, 506 are not of the person's life. |
| Take the nearest photo | It gives Einstein's marker to Breitscheid. |
| Accept the surname | "Schild Einstein.JPG" would add a photo here, and a street or a namesake elsewhere. Asking for the full name loses none of these markers. |
| Let a model read the plaque off the photo | It would send pictures to a model for 34 answers that the filing already gives. |
| Read the categories from the page texts of the dump | 126 GB for the files beside 641 points. |
| Drop *Place of study* from the types | Six places keep it beside another act: Mendeleev lived, studied and worked at one. |
| Take the twelve places of study out by hand | The next run would bring them back, and the next list of people others like them. |

## Consequences

**Positive:**
- 27 places enter, Einstein's and Kafka's in Berlin, Blake's and Coward's in London among them.
- One read of Commons serves a change of the rule or of the lists, since the photos are kept whole.

**Negative / Trade-offs:**
- The first run asks Commons about 641 markers, which takes about an hour. Later runs ask about the new ones and
  those 90 days old.
- The rule reads two forms of category that English-speaking volunteers use. A plaque filed only as "Plaques to
  Franz Kafka" stays silent, and so do most markers outside Germany, Czechia, Hungary, Poland, France and Britain.
- **A stay may read as "lived".** Commons files the plaque of a hotel in Santiago de Compostela, where Ernest
  Hemingway was a guest, under "Here-lived", so the place says that he lived there. A curator corrects it.
- **A house may have been moved.** "In this house Apolinario Mabini died" is true of the house, which was carried
  to the campus in Manila where it stands now. The spot is not where he died. A curator corrects this too.
- **A photo of a street or a school named after the person** would mislead only if it were also filed by what
  happened there. None of the 35 pairs is such a one.

## References

- Related ADRs: ADR-0101, ADR-0148, ADR-0277, ADR-0279, ADR-0281, ADR-0289, ADR-0293
- Related docs: `docs/tech/experiences.md` § Famous people's places, `docs/tech/external-services.md`
- PR / issue: #3349, Epic #3332
