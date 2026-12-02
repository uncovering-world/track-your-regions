# ADR-0229: A museum of archaeology keeps the old sculpture the find rule refuses

**Date:** 2026-12-02
**Status:** Accepted
**Built by:** #2723
**Narrows:** [ADR-0058](0058-archaeology-is-one-kind-of-sites-and-museums.md) decision 3

---

## Context

ADR-0058 decision 3 says what an Archaeology museum's treasures are: a find, which is something
dug up. A work is a find through the `archaeological artefact` tree, a find class, a discovery
place (`P189`), or, the narrowest way in, being an object of the art pool made before AD 500. The
rule is the same at every museum.

After the works refill of 2026-12-01 (#2713), four works a reader used to see were gone (#2723).
The Art Museums kind had placed them at museums it later refused, and Archaeology's find rule
refuses each of them:

| Work | Museum | Date | Editions |
|---|---|---|---:|
| Chimera of Arezzo | National Archaeological Museum, Florence | none | 30 |
| Sphinx of Taharqo | British Museum | none | 11 |
| Statue of Tara | British Museum | about 800 | 12 |
| Coatlicue | National Museum of Anthropology, Mexico City | about 1487 | 10 |

None carries a find class or a discovery place, and none is dated before AD 500. Yet the
Chimera is what a traveller goes to the Florence museum to see, and the Coatlicue is one of the
two great Aztec sculptures in Mexico City. Wikidata calls them `sculpture` and `statue`, and it does
not say they were dug up, though they were.

Measured on the local Wikidata subset of 2026-12-01: a work at 10 or more editions, held by a
standing `P195` or `P276` on the item of a museum Archaeology admits for its archaeological nature
(98 such museums), typed under sculpture, statue or relief, and a find by no other road.

| Reading | Works added | What else comes in |
|---|---:|---|
| Undated only | 7 | Nothing wrong. The Coatlicue, the Statue of Tara and the Sultanganj Buddha stay out |
| Undated or before 1500 | 10 | Nothing wrong. The 7, plus the Coatlicue, the Statue of Tara and the Sultanganj Buddha |
| Any date | 19 | Duchamp's *Fountain* and *Bicycle Wheel* at the Israel Museum, and Bernini at the Galleria Borghese. Both museums read as archaeological |
| Prints and drawings at the British Museum as well | 11 more | Ten prints and a drawing. None of them was dug up |

The seven undated works are the Benin Bronzes, the Chimera of Arezzo, the Torslunda helmet plate
patrices, the Lead Plaque of Magliano, the Sphinx of Taharqo, the MacGregor plaque and the Hermes
Ludovisi. Nearest above the cut is the Aztec sun stone (1510), which already shows at Mexico City
through Public art's hand-over.

## Decision

**1. A museum admitted for its archaeological nature keeps the old sculpture it holds.** A
sculpture, statue or relief is kept as that museum's treasure, even though the find rule refuses
it, when all of these hold:

- the work is in the closure of the art roots, sculpture and statue (`ANCIENT_ART_ROOTS`), as the
  pool walked it;
- it is undated, or made before 1500 (`KEPT_IN_ITS_MUSEUM_BEFORE_YEAR`);
- it is no natural history (the `NOT_A_FIND` veto);
- it stands at 10 or more Wikipedia editions, the pool's floor;
- the museum is admitted for its nature (`archaeological`: by its class, its category or the
  map), not for an antiquities department and not for a find.

The work is placed only at such a museum, where its own statements put it. It is not a find
anywhere else, and since it lands only in a museum already in, it admits no museum
(`keptInAnArchaeologyMuseum`, `VenueSideOptions.keptAt`).

The other three roads of decision 3 and its date cut stand unchanged. Outside a museum of
archaeology, a medieval sculpture is still not a find.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Undated only | Loses the Coatlicue, the Statue of Tara and the Sultanganj Buddha, which stand in the same rooms as the Chimera. Whether a sculpture is dated says nothing about whether it belongs there. |
| Any date | Brings Duchamp's *Fountain* (1917) into the Israel Museum and Bernini's *David* (1624) into the Galleria Borghese as archaeology. Both museums carry an archaeological nature, so the date is what tells an antiquity from the modern art beside it. |
| Prints and drawings too | Ten British Museum prints and a drawing, none of them dug up. A print is an edition, and this kind asks for no edition class (`findsWorks`). |
| Move the date cut of decision 3 from AD 500 to 1500 everywhere | That makes every medieval statue a find at any museum, the department museums included. It would bring back the Eurocentric reading ADR-0058 rejected, where the date decides archaeology. Here the museum's nature vouches for the work, and the date only bounds it. |
| Ask a curator for each such work | Ten works on the present subset, each a fact the museum and the date already settle. The curation queue is for what a person can add. |

## Consequences

**Positive:**
- On the present subset, measured over the full subclass tree, 10 works come back to their museums, among them the Chimera, the Sphinx
  of Taharqo, the Statue of Tara, the Coatlicue and the Benin Bronzes. The Duchamps and the Borghese
  baroque stay out.
- Decision 3's reasoning is unchanged: what makes a find is still that it was dug up. The
  museum's nature is a second witness, and it is read only where it is the museum's own.

**Negative / Trade-offs:**
- A museum's nature can be wrong. The Galleria Borghese carries `archaeological museum` on
  Wikidata, so its Roman sculpture (undated, or before 1500) is kept there too. The date cut is
  what keeps its Bernini out.
- The closure is the bounded one the pool walks. A sculpture whose class lies beyond its bound is
  not kept, as it would not be collected at all.

## References

- Related ADRs: ADR-0058 decision 3 (narrowed here), ADR-0102 (a work another kind hands over,
  which this does not use), ADR-0104 (a department is no nature), ADR-0165 (the read under the
  floor)
- Related docs: `docs/tech/experiences.md` § Archaeology (`archaeologySyncService.ts`, `archaeology/*.ts`)
- PR / issue: #2723
