# ADR-0238: An Iconic find under the pool's floor stays down to the finds door's exit

**Date:** 2026-12-03
**Status:** Accepted
**Issue:** [#2760](https://github.com/uncovering-world/track-your-regions/issues/2760), queue #2458
**Built by:** #2760

---

## Context

ADR-0165 decision 1 brings into the works pool the finds under its floor (10 sitelinks) that the
year reads at the finds door's bar. Its trade-offs accept that "a find read just under the bar on
a later year falls out, since the read asks the enter bar and not the stay bar, as ADR-0152
accepted for sites."

ADR-0152 decision 2 gives the reason for sites: "The exit only keeps a site the source already
holds, and a held site is asked for by id on every run whatever its sitelinks." Finds have no
such read. The works pool is collected from 10 sitelinks up, and a find under that floor reaches
it only through the read at the bar. So ADR-0164 decision 1's stay ("stays down to the 8th") and
ADR-0056 decision 2 never reach a find under the floor.

On dev, the readership build of 2026-11-01 moved the year on a month. The Golden Hat of
Schifferstadt (8 sitelinks, Iconic) then read 26,940 views, under the bar of 27,948 and over the
exit of 22,446. The Historical Museum of the Palatinate, admitted for it, was refused (#2760).

## Decision

**1. The read under the floor names, besides the finds at the bar, every find the catalogue marks
Iconic now that the year reads at the door's exit** (`readUnderFloor`, `readershipDoor.ts`). That
is the reach `doorOf` gives the exit above the floor: an Iconic work, and no other. A find the
door did not open for still enters at the bar.

**Narrows:** ADR-0165 decision 1 and its first trade-off. The rest of ADR-0165 holds.

**Settled (2026-12-03):** #2760 asked for the stay and ADR-0165's trade-off stated the opposite.
The maintainer decided that an Iconic find under the floor is held down to the exit, as any Iconic
work is; the decision is recorded on #2760.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep the trade-off | A museum leaves and comes back with each readership build while its find hovers near the bar. The reason ADR-0152 accepted the same for sites does not hold for finds |
| Read every find that joined the pool last time down to the exit | The door's stay is for a work it opened for, which it badges Iconic. `doorOf` reads the badge, and a second record of who was in last time would be a second owner of the same fact |
| Ask the pool for every held find by id, as it does for sites | It reads every held find in full on every run to keep a handful. The readership already names them |

## Consequences

**Positive:**
- The Golden Hat keeps the Historical Museum of the Palatinate in. On dev it is the only find the
  change keeps: the only other Iconic item between the bars, the Kedukan Bukit inscription, has
  14 sitelinks and is in the pool already.
- No extra scan: one read at the exit, narrowed to the bar for every item not Iconic.

**Negative / Trade-offs:**
- A find Iconic by another kind's line is held down to the exit too, as `doorOf` holds it above the
  floor.

## References

- Narrows: ADR-0165 decision 1
- Related ADRs: ADR-0056 (decision 2), ADR-0152 (decision 2), ADR-0164 (decision 1)
- Related docs: `docs/tech/experiences.md` § Archaeology
- Issues: #2760
