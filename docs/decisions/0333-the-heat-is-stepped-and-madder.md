# ADR-0333: The heat is drawn in steps, in madder

**Date:** 2026-12-26
**Status:** Accepted

---

## Context

From afar a region's places are drawn as heat, a colour that says how many stand where. ADR-0314 decision 4 made it one blue. On the running app the maintainer saw smoke over the land, and asked for a heat in the style the map is going to: a printed atlas.

It also carries more than it did. A continent holds more places than one list takes, so from afar its map draws pins for none of them and the heat is what says where they are (#3658). A smooth ramp over Europe was one stain from Spain to Poland: most of its range went to the densest cities, and the rest looked alike.

## Decision

1. **The heat is drawn in six steps with an edge between them**, as an atlas prints how many people live where. Each step stands for about twice as many places as the one before, from one place alone to 32 on one spot.
2. **The steps are madder**: from sand to a deep red on the light ground, from olive to amber on the dark one, where the light end is the strong one.
3. **A place counts once**, however many parts it has. A frontier of hundreds of towers is one visit.

This replaces the last clause of ADR-0314 decision 4, "the heat is one blue". The rest of that decision stands: green still says only "I was here".

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| One blue, smooth (ADR-0314) | Reads as smoke, and as water beside the sea; its middle says the same of a town and of a province |
| Ochre steps | Close to the colours of dry land on a relief map, where the atlas is going |
| Green steps | Green says "I was here" |
| A count in a bubble, or a dot for so many places | A number per cluster moves with the zoom and says nothing of the land between; the dots of a continent run together |

## Consequences

**Positive:**
- Paris, Vienna and Rome are seen for themselves, and so is the empty land between them.
- One set of steps serves the world's map and a region's: a colour means the same count on both from zoom 3.6 in.

**Negative / Trade-offs:**
- Farther out than zoom 3.6 a step stands for more places than its number, since a pixel there holds more ground. A heat of few places, such as one kind's over the world, keeps the numbers at every zoom, so there the same colour says fewer places than it does for every kind at once.
- The dark red of the open place's line (ADR-0314 decision 4) is near the last step. The two meet only on a map zoomed far out.
- The basemap is still a picture of streets, so the heat of a port runs a little over the sea.
