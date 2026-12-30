# ADR-0353: The map shows towns from afar, dots in a town and photographs by the streets

**Date:** 2026-12-30
**Status:** Accepted

---

## Context

A region's map drew a dot for every place, all of one size inside a town. In the old centres of Rome and Vienna the dots lay on each other in one dark heap, and over Italy more than a thousand ran together, none of them saying what it stands for (#3843). Smaller dots, a line between them and a count in a bubble were drawn on the same maps and turned down: they were still a heap, or said little.

Printed atlases never face this, because a sheet of a country carries towns, a sheet of a town carries buildings, and neither carries the other's marks. The maintainer chose the same way from sketches of Italy, Lazio, Rome and the streets round the Pantheon.

## Decision

1. **What stands on the map changes with the distance, in three stages.** Over a country the towns carry the places: a town's circle grows with the number of places in it, and the town is named. The best known places away from any town have a small mark of their own. Inside a town every place is a dot. By the streets a place that has room round it shows its photograph.
2. **Inside a town no place is left out and no full dot lies on another.** The best known, in the list's order, take their room first and are full dots. The rest are small ones. A dot becomes full at the zoom that gives it room, and stays full closer by.
3. **A dot is as easy to press whatever its size.** It answers within 12 pixels of its middle, and of several the nearest answers.
4. **A photograph never covers a name or another place**, and is drawn only by the streets. Where there is no room the place stays a dot.
5. **A place the traveller has been to is always a full green dot.** Green still says only that (ADR-0314).

The stages are built one at a time, the dots of a town first. Until the towns carry the places, a country keeps the best known of each neighbourhood over small grey dots and the heat (ADR-0333).

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Smaller dots, all alike | Still a heap in an old centre, and a lone place is hard to find |
| Photographs at every distance | Over Italy they cover the land and leave no room for the names of regions and towns |
| A count in a bubble | Moves with the zoom, stands on no real place, and says nothing of what is best there |
| A wash of colour under the dots of a town, for the places left out | Lies on streets and buildings of the same browns, needs explaining, and is not needed once every place has a dot |

## Consequences

**Positive:**
- A crowded centre says how much is there and what is best in it, and each place can be pressed.
- One rule in place of two: the leading places of a country and the full dots of a town are worked out together.

**Negative / Trade-offs:**
- Two places on one spot stay one full dot and one small under it at every zoom. The list has both.
- A place already visited may lie over a neighbour's dot, since it is never small.
