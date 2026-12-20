# ADR-0273: A kind's membership begins at its opening or dedication, and a change of use pauses none

**Date:** 2026-12-20
**Status:** Accepted — decision 3 narrowed by [ADR-0275](0275-a-monument-built-as-one-reads-no-later-membership-start.md): a monument built as one reads no later start, so none is asked
**Narrows:** [ADR-0217](0217-time-in-the-catalogue-is-held-as-periods-and-the-catalogue-is-read-as-of-a-date.md)
decision 2 (a membership's own standing may begin later than the place, and that says nothing of
the building) and decision 3 (a membership's start later than what it stands as is never a fill)

---

## Context

The catalogue holds a place's time as periods (ADR-0217). A membership holds a standing of its own
only where its kind reads the place otherwise than the place's own list (#3093). Until now the one
such reading a run made was a museum's closing: Frick Madison closed as a museum on 3 March 2024
while its building stands.

The other end was not read. A memorial in an older building was offered from the building's
beginning. Named places of the development catalogue of 2026-12-20:

- **The Valentin submarine pens in Bremen** were built from February 1943 as a bunker. They have
  been a memorial since 2015 (`P1619`). Monuments & memorials offered them as a memorial of 2000.
- **The Buddenbrookhaus in Lübeck** was built in 1758. It has been a *memorial* since 1993 (a dated
  class statement).
- **The Ulysses S. Grant Memorial** in Washington states 1919, and its unveiling on 27 April 1922.

ADR-0267 decision 3 already says that a memorial in a ruin begins at its dedication, and names this
issue for it.

The issue also asked that a change of use pause a membership: Places of worship would pause while
Hagia Sophia was a museum, from 1935 to 2020. ADR-0217 decision 2 says otherwise: "A building whose
use changed is not affected." The maintainer decided on 2026-12-20 that a change of use pauses no
membership. Places of worship admits a structure built for worship, working or not (ADR-0052), as it
admits the Parthenon in ruins (ADR-0267 decision 3), and a museum's years are a line on the card.

What the reader proposes was measured on the development catalogue and its Wikidata subset of
2026-12-20, read-only, by the run's own reader:

| Kind | Records read | Starts proposed | On offered places |
|---|---|---|---|
| Monuments & memorials | 1,293 | 34 | 34 |
| Art Museums | 178 | 3 | 2 |

Read by hand, the 37 fall into three groups:

- **A role in an older building or ground**, the case this decision is for, nine: the Valentin pens
  (2015), the Buddenbrookhaus (1993), the Birthplace of Simón Bolívar (1912), Cerro Fortress (1939),
  the Auckland War Memorial Museum (1929), the NS Documentation Centre in Cologne (1988), the
  Forbidden City as a museum (1923), the Detroit Institute of Arts in its building (1927) and the
  Pio Monte della Misericordia (2005).
- **A monument read from the start of its works to its dedication**: Christ the Redeemer
  (1920 to 1931), Mount Rushmore (1925 to 1941), the Motherland Calls (1959 to 1967), the Grant
  Memorial (1919 to 1922) and 22 others. The item's inception is the first day of works, and
  the monument was not there to visit as one until it was unveiled. *Yes* is a fair answer, and so
  is *No, since it was built*.
- **A reading that is wrong**, two: Floyd Bennett Field's opening as an airport (1931) and the Big
  Roundabout of Palangka Raya's reopening after its rebuilding (2024). A curator answers *No, since
  it was built*.

## Decision

**1. A membership may begin later than its place.** A run of a kind that reads it reports the
membership's own standing as one open period from its start. The place keeps its own beginning.
- Monuments & memorials reads the earliest of these:
  - an official opening (`P1619`);
  - a dated *dedication*, *inauguration*, *opening*, *opening ceremony* or *unveiling* (`P793`);
  - the start of a dated class under *memorial* that has no end time and is no designation's.
- Art Museums reads only the official opening, and only on a building's item. An institution's
  item dates its founding, and its opening is a founding or a reopening: the Musée Rodin's 2018.
- The earliest is read because a later opening is often a part's or a reopening. The National
  September 11 Memorial opened on 12 September 2011, and its museum on 21 May 2014.
- A consecration is not read. In a church it most often dates the end of works on a building that
  was in use before: St. Vitus Cathedral in 1929, the Sagrada Família in 2010.
- A start is read only where it says something the place's beginning does not:
  - a year or more after the place began, so the Genbaku Dome, begun in April 1915 and opened in
    August 1915, reads none;
  - after 1900, the first year a trip is recorded in (ADR-0202), so the Washington Monument's
    dedication of 1885 is not read;
  - not ahead, and within the place's last standing period, which is still open.

**2. A membership's start says nothing of the building.** The place stands while any kind offers
it as something still there (#3093), and a kind's standing that begins later takes part in that
union from the place's beginning.
- The Valentin pens stand from 1943, whether or not another kind that reads the bunker offers them.
- This is the mirror of a closing, which ends a use and not the building.

**3. A later start is asked, never filled.** It takes the place off its kind's lists for the years
before.
- On a place readers see, it is asked whatever the source, on the held-period card: "Did Valentin
  submarine pens become a memorial in 2015?".
- The answers are *No, since it was built*, *Yes, in 2015*, *Another year…* and *Not sure*. The no
  comes first, since it is what readers see until the answer.
- On a place no reader sees yet, it is written with the arrival.

**4. A change of use pauses no membership.** A use moves only a membership whose kind is that
use: Art Museums by a museum's opening and closing, Monuments & memorials by a dedication.
- Hagia Sophia stays in Places of worship from 537, and its years as a museum are one of its uses.
- Places of worship's definition names a structure built for worship that is now a museum or a ruin
  (`db/catalogue-coverage/kinds.jsonl`).

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| The latest opening, as the first measurement read it | A later opening is often a part's or a reopening. The 9/11 Memorial would be a memorial from 2014, when its museum opened, not from 2011. |
| A start written as a fill, as a place's first date is | It removes the place from its kind's lists for the years before, as an end does. Three of six museum end dates read on 2026-11-17 were the building's, and an opening is as easily the building's. |
| The membership's start as the place's beginning | The bunker of 1943 would not stand in 2000. A trip of 2000 would be refused, though the bunker was there to see. |
| A change of use that pauses Places of worship (the issue's first wording) | ADR-0217 decision 2 and ADR-0052. Hagia Sophia would be on no list from 1935 to 2020, while the Parthenon in ruins stays on one. The classes alone would also end Places of worship for working churches such as St. Martin's in Utrecht. |
| Read every dated class of the kind's role, designations included | A *National Memorial of the United States* is dated by its listing, not by the memorial's dedication: the National World War I Memorial was opened in 1926 and listed in 2006. |

## Consequences

**Positive:**
- A memorial in an older building is counted as a memorial from its dedication, and the building
  stands throughout.
- What is asked is asked once per reading, and a no stays a no until the source says something else.

**Negative / Trade-offs:**
- A curator answers each start on a place readers see.
- A start an item does not state is not read. The Kaiser-Wilhelm-Gedächtniskirche's memorial of 1961
  is not, and a curator's own edit of a kind's start is a later slice of #3133.
- A list read as of a year before a 20th-century dedication no longer offers that memorial in its
  kind. No visit changes by it: a trip is held to the place's standing (ADR-0225 decision 41).

## References

- Related ADRs: ADR-0217, ADR-0267 decision 3, ADR-0052, ADR-0202, ADR-0225 decision 41, ADR-0069
- Related docs: `docs/tech/experiences.md` § A place's periods, § The held-period card;
  `docs/vision/vision.md`
- Issues: #3133, #3093, #3105, #3135
