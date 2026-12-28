# ADR-0313: A famous person's portrait is their picture in Wikidata, held once for all their places

**Date:** 2026-12-24
**Status:** Accepted — decision 5, and what decision 3 says of taking a portrait away, narrowed by [ADR-0316](0316-a-curator-chooses-a-persons-portrait-for-all-their-places-and-no-run-changes-it.md): a curator chooses another portrait or none, and no run changes it; the item's own order in decision 2 narrowed by [ADR-0341](0341-a-run-keeps-the-value-accepted-before-while-its-item-states-it-as-equally-good.md): the portrait held stays while the item states it as equally good
**Issue:** [#3462](https://github.com/uncovering-world/track-your-regions/issues/3462)
**Built on:** [ADR-0290](0290-a-famous-persons-place-says-who-they-were-in-wikidatas-words.md), [ADR-0303](0303-a-run-asks-an-outside-service-only-what-was-not-read-before.md)

---

## Context

The list of Famous people's places names each person once over their places, with who they were. A face is what many readers know a
person by, before the name. The catalogue holds pictures of places only, and most plaques have none.

Wikidata states an image (P18) for 458 of the 459 people the catalogue names on 2026-12-24, and the kept copy holds them all. An item may
state several: 108 of these people have more than one. Nothing in the statement says what a picture shows, and ten of the files are named for something
else than a face from life. One of Bernardo O'Higgins's two is his monument, one of Galina Ulanova's a stamp, and Jacob Gade's only one is a
detail of his memorial plate.

## Decision

1. **The portrait is the image the person's Wikidata item states.** It is a file on Wikimedia Commons, as every picture of the catalogue is
   (ADR-0043), and shown at a size Commons serves.
2. **Which of several is told by rank, by order and by the file's name.** Preferred statements come before normal ones, each in the item's own
   order, and deprecated ones never count. A file named for another thing than the person is no portrait: a grave, a tomb, a signature, a plaque, a
   plate, a coat of arms, a birthplace, a house. One named for a likeness, a statue, a bust, a monument, a memorial or a stamp, is taken only where
   no other is there, so a face of a lower rank goes before a statue of the best one. The words are read whole: Christian Dietrich Grabbe is no
   grave.
3. **It is held once a person** (`person_portraits`), by their item, with its credit and the statement it was read from. A run of
   either source of Famous people's places brings the portraits of everybody a place names up to date at its end, whichever source named them.
   A person whose item states no portrait any more loses it, and so does one no place names. A person the kept copy does not hold keeps what they
   have. The table is where the facts of a person go: another one, as the years of their life or their name in a language, becomes a column of
   this row and not a second table beside it. Who they were (ADR-0290) stays on `experience_subjects` for now.
4. **Nothing is asked of Wikidata.** The pictures are read from the kept copy. Whose they are is read as every run reads it: Commons is
   asked once about each file, and one it has not answered about is credited by its file page (ADR-0303 decision 5).
5. **It waits for no curator and is no change of a place.** Nothing about the place follows from it, as with who the person was (ADR-0290
   decision 4). A wrong picture is corrected as those words are: on Wikidata, or by naming another person. A poor picture of the
   right person, as Yulii Khariton's stamp is, asks for a curator's own choice, which #3462 holds as a requirement of its own.
6. **A region's list carries each portrait once**, beside its rows and by the person's item. A place's own read carries it with the person.
7. **Where there is no portrait, or it does not load, the person's initials stand in its place**, and a portrait whose licence asks for it
   carries its credit wherever it is shown (ADR-0182).

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| A column on `experience_subjects`, as who they were is kept | A picture with its credit is ten times the words, and would be written once for each of a person's places and could differ between them |
| Read it from the kept copy when the list is read | The copy is a working table a crash of the database empties, and a reader's page would depend on it. The credit is not in it |
| The lead picture of the person's Wikipedia article | It may be a file with no free licence, and an edition would be asked about every person |
| Ask a model whether a picture shows a face | Ten files of 598 are told by their names, at no cost |

## Consequences

**Positive:**
- A reader finds a person by the face, in the list and on the card.
- Another list of people can show them with nothing new to read.

**Negative / Trade-offs:**
- A file that shows a statue and is not named for it is taken for a face. A portrait of a person whose surname is Plate or House would be passed
  over, which happens to none of the 458.
- In the copy of that day rank and order alone would choose the same pictures, but for Jacob Gade's plate. The names matter as items change.
- A person a curator names gets a portrait with the next run and not at once.
- The first run asks Commons about every portrait, about ten questions of the fifty a run may ask.

## References

- Related ADRs: ADR-0043 and ADR-0182 (pictures and their credit), ADR-0290 (who the person was), ADR-0303 (what a run asks)
- Issues: #3462
