# ADR-0337: A famous person's place takes a photo that names them in full

**Date:** 2026-12-27
**Status:** Accepted
**Narrows:** [ADR-0332](0332-wikimedia-commons-is-read-whole-from-its-weekly-search-index.md) decisions 3 and 4

---

## Context

On 2026-12-27, 509 places in *Famous people's places* alone have no picture. Commons has photographs of many: the
plaque on the house in Ebury Street in London where Mozart wrote his first symphony, the house in Zürich where Lenin
lived. The catalogue holds a copy of what Commons says of its pictures. ADR-0332 decision 4 left open which of them a
place shows and who confirms it.

A trial rule chose a picture for the places without one, and the choices were looked at:

| Places | A picture is found | Looked at | Right |
|---|---:|---:|---:|
| Famous people's, by a surname | 234 of 509 | 15 | 14 |
| Famous people's, by the full name | 194 of 509 | 40 | 39 |
| All others | 235 of 406 | 27 | 13 |

The first wrong one was Scott Road, near the birthplace of Robert Falcon Scott. The second was a monument to István
Széchenyi in a park, 56 m from his marker in Vienna. The rule as built was then looked at on 47 of the 209 pictures it
takes. One was wrong: a portrait of a relative at the Johanna Spyri Museum, which is why portraits are left out.

## Decision

1. **A famous person's place with no picture takes a photograph from the copy, and no curator is asked.** It was taken
   within 60 m of the place, and its title or a category names one of the place's listed people in full.
2. **What names them and shows something else is left out:** a street or its sign, a statue, a monument, a grave, a
   portrait, a map or a drawing, a file whose author is long dead (*PD Old*: old prints, covers and portraits), and a
   picture under 400 pixels on its shorter side.
3. **Of several, the one that names the most of the place's people is taken,** then the nearest, then the first by
   title.
4. **It comes last.** The picture the map or Wikidata names stands before it, and so does a curator's own. One a
   curator refused is not offered again. A house that another kind holds by the same Wikidata item takes none.
5. **It says nothing of what the person did there.** Only the category of a plaque does (ADR-0294).
6. **A place keeps the photograph it was given.** The next build of the copy looks around that place again, and a run
   that finds the place not looked for leaves its picture.
7. **A photograph whose credit names neither an author nor a licence is not shown** (ADR-0043). A run asks Commons for
   the credits of the photographs it takes, and for nothing else.
8. **All other places take none by a rule.** Their pictures stay candidates for a curator (#745).

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Ask a curator about each | Some 200 questions, nearly all of which would be answered yes. |
| Match by surname | Finds 40 more, and takes a street named after somebody for their house. |
| Take a photograph for every kind | Half of them were wrong or poor: a crowd of policemen for the People Power Monument in Manila. |

## Consequences

**Positive:**
- 209 places more show the house or its plaque, 24 of them new.
- Those 24 enter the catalogue: the photograph beside each is filed as a plaque of where that person lived, worked,
  was born or died (ADR-0294).
- A rule that turns out wrong is changed and run again, with no request but for the credits.

**Negative / Trade-offs:**
- Some pictures will be wrong. With 39 of 40 right, up to about one in ten may be.
- A museum whose photographs name the house and not the person in full, as the Musée Ampère's do, takes none.
- Many of the pictures are of the plaque and not of the house.

## References

- Related ADRs: ADR-0043, ADR-0294, ADR-0332, ADR-0334
- Related docs: `docs/tech/experiences.md` § Famous people's places, `docs/tech/dumps.md` § The pictures of Wikimedia Commons
- PR / issue: #3463
