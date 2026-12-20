# ADR-0275: A monument built as one reads no later membership start

**Date:** 2026-12-20
**Status:** Accepted
**Narrows:** [ADR-0273](0273-a-kinds-membership-begins-at-its-opening-or-dedication-and-a-change-of-use-pauses-none.md)
decision 3 (a later start is asked, never filled)

---

## Context

ADR-0273 decision 1 has Monuments & memorials read a membership's start from an opening, a
dedication or a dated *memorial* class, where it comes a year or more after the place began.
Decision 3 asks a curator about every such start on a place readers see: "Did Mount Rushmore become
a memorial in 1941?".

The development catalogue of 2026-12-20 held 34 such questions, among its 1,293 Monuments &
memorials records. Read by hand, they fall into three groups:

- **A monument built as one, read from the start of its works to its dedication**, 26: Mount
  Rushmore (1925 to 1941), Christ the Redeemer (1920 to 1931), the Motherland Calls (1959 to 1967),
  the Gateway Arch (1965 to 1967), the Victoria Memorial in London (1901 to 1911).
- **A role in an older building or ground**, the case ADR-0273 is for, 6: the Valentin submarine
  pens, the Buddenbrookhaus, the Birthplace of Simón Bolívar, Cerro Fortress, the Auckland War
  Memorial Museum and the NS Documentation Centre in Cologne.
- **A reading that is wrong**, 2: Floyd Bennett Field's opening as an airport (1931) and the Big
  Roundabout of Palangka Raya's reopening after its rebuilding (2024).

For the first group the answer is always *No, since it was built*: a monument was a monument from
its first day of works, and that is what readers see until a curator answers. ADR-0273's Context
said *Yes* is a fair answer too. The maintainer decided on 2026-12-20 (#3133) that it is not worth a
question: the place is not asked when it became one.

The rule follows #3080: a run answers without a curator only where its criterion is never plainly
wrong.

## Decision

**1. A place plainly built as a monument reads no later membership start.** Monuments &
memorials reads none where all of these hold:

- one of its classes is under *monument*, *memorial*, *statue*, *sculpture* or *war memorial*,
  undated or dated the year the place began, by a start time or a point in time. A class dated
  later says the place became one, the change of use ADR-0273 decision 1 reads: a structure of 1980
  that is a *memorial* since 1995. A class is undated only where no statement of it states a time:
  one that states two starts, 1995 and 2000, is dated, and says nothing of the beginning;
- no class or use it states ended by the start: the Buddenbrookhaus was a residential building
  until 1942;
- none of its classes is of another use, under *building*, *fortification*, *aerodrome* or
  *organisation* (a museum, an institute): the Valentin pens are a bunker and a museum. A plain
  *building* does not count against it: Jam Gadang is a monument and a building;
- the start is at most 20 years after the place's beginning: Mount Rushmore's 1941 is 16 years
  after 1925, the Big Roundabout of Palangka Raya's 2024 is 74 years after 1950.

**2. The classes are read by the run's own class trees.** Whether a class is under a root is asked
of the classes the items carry, by the subset's class closure or the live service's
`wdt:P279*`, the same answer either way. No class is listed by hand.

**3. Every other later start is asked as ADR-0273 decision 3 says.** Measured on the development
catalogue and its Wikidata subset of 2026-12-20, read-only, the rule takes 21 of the 34 questions
away. The 13 left include all 6 changes of use and both wrong readings, and 5 monuments the rule
misses: Tsitsernakaberd and the War Memorial of Korea (a museum), the Russia-Bashkir Monument of
Friendship (a *built structure*), the Manila American Cemetery (a *cemetery*) and the Valley of
Cuelgamuros (a *building complex*, 19 years of works).

**4. A start a run no longer reads does not stand.** Where the kind alone offers the place, the
record's view of the membership is emptied and its question closes: "Did Mount Rushmore become a
memorial in 1941?" is no longer asked once the run reads none. A start its own source wrote with
an unseen arrival goes, and the membership follows the place from its beginning. A curator's start
stays.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Ask every later start (ADR-0273 decision 3 as it stood) | 21 questions whose answer is known. A curator's time goes to the 6 changes of use and the 2 wrong readings. |
| Read no later start on any Monuments & memorials record | It drops the case ADR-0273 is for: the Valentin pens were a bunker for 72 years before they became a memorial. |
| The role classes alone, with no bound on the years | It reads the Big Roundabout of Palangka Raya's reopening of 2024 as the end of works begun in 1950. |
| Other uses judged by a list of classes, by their labels | It names classes by hand, and misses a new class of another use. The trees read the same 6 changes of use. |
| Fill the start as *No, since it was built*, a curator's answer the run gives | It writes an answer nobody gave. Reading no start leaves nothing to answer, and the place stands in its kind from its beginning, as readers see it now. |

## Consequences

**Positive:**
- 21 fewer curator questions on the development catalogue, each with a known answer.
- A monument begun before 1900 and dedicated after it, or one whose works took years, is in its
  kind from its first day of works without anyone's word.

**Negative / Trade-offs:**
- A monument the rule misses is still asked, 5 on the development catalogue.
- A monument that took more than 20 years to build is asked: the Valley of Cuelgamuros took 19, so
  the bound is close to a real case.
- A monument built inside a building of another use that its item does not state is read as built
  as one. None was found on the development catalogue.

## References

- Related ADRs: ADR-0273 decision 3, ADR-0217, ADR-0267
- Related docs: `docs/tech/experiences.md` § A place's periods
- Issues: #3133, #3080
