# ADR-0237: A square's outline is its own ground, not the zone, district or building that shares its item

**Date:** 2026-12-03
**Status:** Accepted
**Issue:** [#2750](https://github.com/uncovering-world/track-your-regions/issues/2750), queue #2458
**Built by:** #2750
**Narrows:** [ADR-0233](0233-an-outline-from-the-layer-is-read-only-from-an-area-object.md) decision 1
(which areas carrying a square's item are its outline)

---

## Context

ADR-0233 decision 1 outlines a square by the areas within 1 km of it that carry its item or are
drawn as its line, and unites them. It does not say which of those areas are the square's own.
OpenStreetMap often puts a square's item on more than the square:

- **Grand-Place in Brussels** (Q215429) is way 3517898, `place=square`, `highway=pedestrian`,
  0.64 ha, the open square; and way 991425177, `boundary=protected_area`, `ref:whc=857`, 1.49
  ha, the World Heritage zone around it with the guild houses. The union is 1.49 ha.
- **Union Square in Manhattan** is its park (relation 7095444, 2.61 ha) and the neighbourhood's
  place boundary (relation 8398106, 14.80 ha); **Columbus Circle** the circle (way 109269254, 0.33
  ha) and a neighbourhood of 15.85 ha; **Dupont Circle** only a neighbourhood of 128 ha
  (relation 4638652).
- **Plaza de España in Seville** is its pedestrian areas and the semicircular building (relation
  4468922, `building=civic`, 1.86 ha); **Nelson Mandela Square** only the mall around it (way
  223648937, `building=yes`, `shop=mall`).

Measured on the development catalogue after OpenStreetMap layer build 84 (2026-12-03,
read-only): 718 squares hold an outline, waiting ones included (ADR-0235), and 79 of them join two
objects or more. Grouped by tag, the objects are the square's own surface (`place=square`,
`highway=pedestrian`, `area:highway=*`, a fountain, a grass patch or a market on it), a park or a
garden, a zone (`boundary=protected_area`, `boundary=place`, `boundary=neighborhood`), a district
(`place=neighbourhood`) or a building. Of the 639 single-object outlines, 534 are tagged as a
square or a pedestrian area, and 105 are something else, mostly the square's own ground drawn as a
park or a garden: Russell Square, Madison Square Park, Lustgarten, Plaza de Mayo, Bedford Square,
Place Dauphine; or as a market, a recreation ground or a parade ground: Viktualienmarkt,
Theresienwiese, Horse Guards Parade.

## Decision

**A square's outline is the ground a traveller stands on in it. An area carrying its item that is
a zone, a district or a building around it is not part of it.**

1. An area within the reach that carries the square's item or is drawn as its line is the
   square's ground (`squareGroundSql`, `services/sync/osm/siteOutlines.ts`) unless it is:
   - a **zone**: tagged `boundary=*` and not a park or garden (`leisure=*`): Grand-Place's World
     Heritage zone, Union Square's place boundary, Dupont Circle's neighbourhood;
   - a **district**: `place=neighbourhood`, `quarter`, `suburb`, `city_block` or `borough`:
     Monastiraki's neighbourhood of 13.94 ha, drawn under the square's name;
   - a **building**: `building=*`: Seville's semicircle, the Palazzo del Belvedere beside the
     Cortile del Belvedere, Nelson Mandela Square's mall.
2. An area the mapper drew as the square (`place=square`) is its ground whatever else it carries:
   Pisa's Piazza del Duomo is way 975284945, `place=square` and the World Heritage zone at once,
   8.94 ha, the walled lawn the cathedral and the tower stand on.
3. A park or a garden carrying the square's item is its ground: a garden square's garden is the
   square (Union Square, Russell Square, Leicester Square's garden), and the National Mall is drawn
   as a park and a protected area at once. On the development layer no park carrying a square's
   item lies around the square rather than on it.
4. A square whose item only a zone, a district or a building carries holds no outline and stays a
   pin. A pin says where the square is; the zone's outline would say the square takes in what lies
   around it. A World Heritage site's own outline is read by its number (ADR-0233 decision 1), so
   Grand-Place's zone stays the World Heritage site's outline, which its place shows.

The rest of ADR-0233 stands.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Read only the square-surface tags (`place=square`, a pedestrian area, `area=yes`) | 112 of the 718 outlined squares would lose their outline on the development layer, nearly all of them garden squares, markets and parade grounds drawn as what they are: Russell Square, Plaza de Mayo, Viktualienmarkt, Horse Guards Parade |
| Keep the union and leave the zone to the World Heritage record | The square's record would still claim 1.49 ha for Grand-Place, and Union Square would be 14.80 ha of Manhattan; the square's view is what its place shows where no World Heritage outline outranks it |
| Take a zone's or a building's area when nothing else carries the item | Dupont Circle would be a neighbourhood of 128 ha and Nelson Mandela Square a shopping mall; a pin is the truer claim |

## Consequences

**Positive:**

- On the development layer after build 84, 10 square outlines narrow to their own ground (Grand-Place
  from 1.49 to 0.64 ha, Union Square from 14.80 to 2.61 ha, Columbus Circle from 15.86 to 0.33 ha)
  and 4 squares become pins (Dupont Circle, Monastiraki, National Flag Square, Nelson Mandela
  Square). The other 69 joined outlines keep every object, since all are ground.

**Negative / Trade-offs:**

- A square whose ground is drawn as a building by mistake stays a pin: Baku's National Flag Square
  is way 152301644, 4.96 ha, tagged `building=public`. A mapper who fixes the tag gives it back
  its outline at the next read.
- The reader reads tags, so an area tagged both as a zone and as the square's surface without
  `place=square` (a protected area that is also a pedestrian area) is left out. None is among the
  objects the 718 outlines were read from on the development layer.
- A square its kind refuses while another kind admits its place is not read again (ADR-0236), so
  it keeps the outline last read, union and all, until it is admitted again and read under this
  rule. On the development catalogue on 2026-12-03 no refused square holds an outline.

## References

- Related ADRs: ADR-0233 (decision 1 narrowed), ADR-0232 decision 2, ADR-0194 (a square's line),
  ADR-0235, ADR-0059 decision 3
- Related docs: `docs/tech/experiences.md` (**A World Heritage site's and a square's outline**),
  `docs/tech/dumps.md` § The OpenStreetMap layer
- Issue: #2750, queue #2458
