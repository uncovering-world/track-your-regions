# ADR-0339: A find Archaeology's own rule refuses leaves a museum the run no longer admits

**Date:** 2026-12-27
**Status:** Accepted
**Issue:** [#3252](https://github.com/uncovering-world/track-your-regions/issues/3252)
**Narrows:** [ADR-0110](0110-a-works-floor-counts-the-sources-own-works-less-its-fame-decisions.md) decision, *A fame decision*

---

## Context

A run withdraws works only where it placed at least 90 % of the works its source holds there again: a
run that saw too little must not empty museums (ADR-0044). ADR-0110 takes out of that count the works
Art Museums' own fame line refuses, since the run decided them and did not miss them. It leaves every
work of Archaeology and Places of worship in the count: "their lines differ by what a work is, and
each adopts the exemption with its own line when it needs it".

Since #3252 the Archaeology run also answers the museums it holds a record of and no longer admits,
and measures a floor over those alone, as Art Museums does since #3236. On 2026-12-27 they were five
museums with six finds. The run places five of them again. The sixth is Michelangelo's *Brutus* at the
Bargello, of 1538, which the find rule refuses. Five of six is 83 %, so the floor would hold the
withdrawal back on every run, and every run would end `partial`, for a find no run will ever place.

At the museums the run admits nothing asks for the exemption: it places 324 of 324 finds again there.

## Decision

**At the floor over the museums the Archaeology run holds a record of and does not admit, a stored find
the run places nowhere leaves the base where the run read it, with its classes, and its own rule
refuses it.** Its rule is the find rule, or the pools' fame floor where the readership does not name
the find.

- **The floor over the museums the run admits counts every find**, as ADR-0110 has it.
- **What was not read stays in the base.** A find with no row or no class read, a deleted item or one
  the local copy of Wikidata does not hold, is one the run may have missed.
- **So does what an admitted museum would keep all the same**: a work handed over there (ADR-0102), or a
  sculpture in a museum of archaeology (ADR-0229).

Places of worship stays as ADR-0110 left it.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Every find stays in the base there too | One refused find among six holds every withdrawal at these museums for good, and each run ends `partial`. |
| No floor over so few finds | A run whose pool came back thin would empty these museums, where the floor over the admitted ones does not look. |
| The exemption at both floors | Nothing needs it at the admitted museums, and there it would let a changed find rule withdraw any number of finds unread. |
| The exemption at both floors, off where the rule refuses more than a tenth of the finds at once | The limit stops nothing. Read on the 329 stored finds, the rule by itself refuses 15 today, most of them kept by their museum; with the tree of artefact classes lost whole it refuses 25, and with half of its classes lost 22 at the median of 40 draws. A tenth is 33. |

## Consequences

**Positive:**
- A find that is none leaves such a museum by the run, without a question to a curator.

**Negative / Trade-offs:**
- A tree of classes read short may mark a real find at these museums as gone, six finds at most today.
  The next run that places it gives it back (ADR-0044).

## References

- Related ADRs: ADR-0044 (the floor), ADR-0058 (what a find is), ADR-0084 (each source's own placement), ADR-0110 (the source's own works)
- Related docs: `docs/tech/experiences.md` § Archaeology
- PR / issue: #3252, #3715, #3236
