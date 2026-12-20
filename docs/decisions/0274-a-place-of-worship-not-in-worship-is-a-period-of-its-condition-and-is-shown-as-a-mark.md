# ADR-0274: A place of worship not in worship is a period of its condition, and is shown as a mark

**Date:** 2026-12-20
**Status:** Accepted
**Narrows:** [ADR-0217](0217-time-in-the-catalogue-is-held-as-periods-and-the-catalogue-is-read-as-of-a-date.md)
decision 2 (a seventh thing a period says, and a span not in worship is a condition of the place,
not one of its named uses) and decision 3 (a span read from a dated class is written as a fill)

---

## Context

A traveller visits a working mosque by its prayer times, its dress code and the hours it is shut
to tourists. A mosque that is not in worship is visited as a museum is. The worse error is a
working cathedral marked "not in worship": the traveller arrives for a museum and walks into a
service. Leaving a closed church unmarked is the milder one.

On 2026-12-20 the maintainer decided on #3133 that "not in worship" is a dated condition of a place
of worship, held apart from its kind and its type and shown as a mark, as a ruin is (ADR-0267). A
place keeps Places of worship either way (ADR-0273 decision 4). Hagia Sophia is a mosque that was
not in worship from 1935 until 2020, not "a museum".

#3133's reader (`places/uses.ts`) already reads such a span: a dated use of no class of worship that
no use of worship overlaps, the spans that follow one another joined. It holds the span as a named
use (`used`, `what = not-in-worship`), which only a curator's answer writes (ADR-0217 decision 2).

What the readings find was measured read-only on the development catalogue and its Wikidata subset
of 2026-12-20, by the run's own reader, over the 8,457 offered places of worship:

| Reading | Places | In force today |
|---|---|---|
| A span read from a dated class (`P31`) | 13 | 9 |
| A span read from a use statement alone (`P366`) | 11 | 8 |
| A *former*, *secularized* or *desecrated* class of the place's own faith | 27 | — |
| A museum class with no class of a worship type | 23 | — |
| A museum class beside a worship class | 204 | — |
| A place of worship in ruins today, with no span | 329 | — |

Read by hand:
- **The spans in force today from a dated class** mark no working place: the Old Synagogue in
  Kraków since 1958, the Sacré-Cœur in Oran since 1984 (a library).
- **Those from a use statement alone** mark two: I Gesuiti in Venice, stated as a hospital since
  1154, and the Kerman Fire Temple, stated as a museum since 2005.
- **The former and secularized classes** are mostly closed buildings: Sainte-Chapelle, Cappella
  Sansevero, the synagogues of Toledo.
- **A museum class beside a worship class** is mixed. About half of the top 40 hold services, among
  them the cathedrals of Florence, Pisa and Antwerp, Melk and Santa Croce.
- **The ruins** hold working places: Angkor Wat, and Santi Cosma e Damiano in Rome's Forum.

Rome's reference gold (#3257, #3260) holds six places not in worship among its 50 places of
worship. They are the temples of Saturn, of Castor and Pollux, of Caesar and of Hadrian, the
Mithraeum of San Clemente, and San Francesco a Ripa from 1873 until 1943. No span and no question
finds any of them, and none marks a working Roman church. Four are ruins the catalogue holds.

## Decision

**1. Not in worship is a period of the place.** It is held in `place_periods` with
`says = 'secular'`.
- It runs from a date, or from one not known, until a date, or it is open.
- It names no kind, no ending, no words and no point.
- A place may hold several. They do not overlap, none begins or ends ahead, and each lies within
  one of the place's own standing periods.
- A ruin's rule is made the rule of a condition, and it holds both (`conditionsFault`,
  `@tyr/shared/lifetime`). The one writer asks it (`writeConditions`, ADR-0069).
- Unlike a ruin, it closes no gap in the place's standing. That a church was not in worship says
  nothing of whether it stood.

**2. A condition starts and ends no role, and it is no use.**
- The place stays in Places of worship, and its type stays.
- The span #3133 reads is this condition. A place's named uses hold the types of its kinds alone.
  The card's dates line reads the two in time order: "A mosque 1453–1931. Not in worship
  1935–2020. A mosque since 2020."
- It is independent of a ruin. A ruin may be in worship: the old cathedral of Coventry holds
  services. A place not in worship need not be a ruin: the Tykocin synagogue.

**3. A run sets it from a dated class, and asks the rest**, on Places of worship only.
- **Set, as a fill:** a span read from a dated class of no worship that no use of worship
  overlaps. The Old Synagogue in Kraków reads "Not in worship since 1958".
- **Asked**, once, on a place readers see, and a no stays:
  - a span read from a use statement alone (I Gesuiti);
  - an undated *former*, *secularized* or *desecrated* class of the place's own faith, which is a
    class under *former entity* and under *church building*, *mosque* or *synagogue*, and not under
    *ruins* or *destroyed building or structure* (Sainte-Chapelle);
  - a museum class with no class of a worship type.
- **Neither:**
  - a museum class beside a worship class;
  - *former cathedral*, which says a lost see (St Paul outside the Walls);
  - a former class of another faith, which says a conversion (Hagia Sophia's *former church*);
  - a place whose dated use of worship holds today.
- **Not read from a ruin.** "In ruins since 391" already tells a traveller there is no service to
  dress for. A ruin read wrongly would become the worse error: Angkor Wat and Santi Cosma e
  Damiano hold services.
- No run reads it from age.

**4. A curator's word is kept.** A curator sets, dates, ends and takes it back in the Dates section
of the curate dialog, beside the ruins, and the act is logged with its before and after. Their list
claims the field, so a run keeps it.

**5. It is shown as a mark, and corrected where it is shown.**
- The card's dates line says "Not in worship since 1941", "Not in worship 1935–2020" or "Not in
  worship".
- The mark "Not in worship since 1941" sits on a list's row, a Discover card and a hover, beside
  "In ruins since …", in every kind the place is offered in.
- It is not greyed: a place not in worship is open to visit, as a museum or a ruin is.
- A list read as of a year shows the condition that held in it. Hagia Sophia as of 1950 reads "Not
  in worship since 1935", and today it shows no mark.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep it a named use (`used`, `what = not-in-worship`) and let a run write that one | A named use is a curator's answer (ADR-0217 decision 2). The run's fill and the curator's uses would share one list, which the gate decides whole, and the mark would read a use where every other mark reads a condition. |
| A condition table, or a second writer, endpoint and row beside the ruin's | ADR-0267 rejected a `place_conditions` table: the period's shape, its checks, the writer, the gate, the question and the card exist. A copy of the ruin's machinery is two of everything for one word. |
| One `says = 'condition'`, with the condition in `what` | It rewrites every ruin row and reader for no reader's gain. Two words share one rule and one writer as well. |
| Set every span the reader reads, from a use statement too | Two of the eight in force today mark working places: I Gesuiti and the Kerman Fire Temple. |
| Read it from a ruin with no use of worship after it | It finds four of Rome's six, but marks Angkor Wat and Santi Cosma e Damiano, whose ruins are held from a stale map tag. |
| Ask a museum class beside a worship class, or *former cathedral* | About half the first are working cathedrals, and the second says a lost see. A question on each would mostly be answered "in worship". |

## Consequences

**Positive:**
- A traveller is told how a place of worship is visited before going.
- What #3133 read as a use not in worship is held once, as the condition it is.
- A ruin and a span not in worship share one rule, one writer and one row.

**Negative / Trade-offs:**
- Until a curator answers, a place asked shows no mark: the Tykocin synagogue and the Tzistarakis
  Mosque, both right, wait for a yes.
- Rome's ruined temples and the Mithraeum show "In ruins" and no mark of their own until a curator
  sets it. A later filter by the mark misses them.
- About 56 questions are asked once against the catalogue of 2026-12-20.

## Notes

Decision 3 departs from #3254's first wording, which set a span from a use statement as well.
The maintainer chose to ask it (2026-12-20, #3254), after the measurement found I Gesuiti, a working
church in Venice, stated as a hospital since 1154. Nothing is read from a ruin: among the ruins held
are working places, Angkor Wat and Santi Cosma e Damiano, each a ruin only by a stale tag (#3254,
comment of 2026-12-20).

## References

- Related ADRs: ADR-0217, ADR-0267, ADR-0273 decision 4, ADR-0052, ADR-0069, ADR-0270
- Related docs: `docs/tech/experiences.md` § A place's periods; `docs/vision/vision.md`
- Issues: #3254, #3133, #3135, #3255, #3080, #3257, #3260
