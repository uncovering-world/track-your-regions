# ADR-0357: A place of any kind stands on its own object in OpenStreetMap where its source's point is off it

**Date:** 2026-12-30
**Status:** Accepted
**Issue:** [#3666](https://github.com/uncovering-world/track-your-regions/issues/3666)
**Extends:** [ADR-0352](0352-a-place-stands-on-the-outline-that-carries-its-name.md) to the kinds that held
no outline for its rule to read

---

## Context

A place stands on the outline that carries its name (ADR-0352), but only World Heritage sites, squares and
Archaeology hold outlines. A church, a museum, a monument or a house stands at the coordinate of its Wikidata
item, and some of those are wrong. Kurjey Lhakhang in Bhutan was pinned 4.4 km from its temples, and Neamț
Monastery in Romania 0.9 km from its walls. OpenStreetMap draws both where they are, with their names and
their Wikidata items.

On the development catalogue of 2026-12-30, 147 places of these kinds have an object of their own name and item
whose middle lies over 250 m from their point, with no other object of the item nearer.

## Decision

1. **A place of a kind that reads no outline of its own takes the area that carries its item and its name as
   its outline, where that area lies more than 250 m and at most 10 km from its source's point.** The names are
   compared as ADR-0352 decision 2 says, and the pin follows by its decision 1. Of several such areas the
   nearest is taken.
2. **Nothing is taken where any object of the item lies within 250 m of the point**, a bare point too: the
   source is then right. Nor where the layer holds a way or a relation of the item only as a point: a group
   (`type=site`), a route, an open line or an administrative boundary may reach the point, and the layer does not
   say. Pura Lempuyang Luhur in Bali is also the name of a group of temples, one of them 34 m from the point. Nor
   where a curator set the coordinate, chose the source that gives it or kept the one the place held, where another source draws the place, or
   from an administrative boundary.
3. **Past 10 km nothing moves.** There the item is often on another place's object: a Carlton House in Boston
   carries the item of the London palace, 5,265 km away.
4. **The OpenStreetMap layer keeps whole every area under the item of a place of these kinds**, near its point
   or not. Keeping only the far ones would turn on what the last build kept: an area kept whole is seen to reach
   near the point, the next build would drop it to a point, and the one after would keep it again.
5. **The distances and the test stand in one function** (`awaySql`, `services/sync/osm/namedOutlines.ts`), so
   that a rule for outlines near the point too (#3634) replaces it there.

## Alternatives Considered

30 places drawn by chance from the 127 nobody had read, and the five unread ones past 10 km, were read on
satellite pictures and in descriptions by readers who did not know which source gave which point. The rule and
the scoring were written down before. 20 more had been read earlier in the study, not by chance.

| Option | Why rejected |
|--------|-------------|
| The object's middle instead of its outline | It spoils two of the 46 places that could be told. Conception Abbey's object is its whole estate, whose middle is in the fields and whose edge is at the point |
| At any distance, as ADR-0352 | There an outline was chosen by the source that holds it. Here only the item finds it, and of the six places past 10 km two would go to another place of the name: Carlton House, and a church of Saint Elian 71 km off |
| Past 10 km where another source stands on the object | It would mend Matiabag Palace (59 km), by Wikivoyage's coordinate, which the catalogue does not hold where this could be read, and St James Old Cathedral (11.5 km), by English Wikipedia's |
| The point, where two separate sources stand with it | The sources the catalogue holds decide this for one place of the 147. Five Wikipedias would decide it for ten, and in the sample they save no pin that the outline does not |
| The spot most of the separate sources name, without OpenStreetMap | Read on 30 other places: it mends 5 pins and spoils 3. The maintainer dropped it |
| Outlines named in Wikimedia Commons | 73 places name one, and it mends one or two pins. The maintainer dropped it; a curator can still name one |

## Consequences

**Positive:**
- 90 places move onto their own object, counted on a copy of the development database. 30 of them were read:
  23 wrong pins land on the place and 7 are on it before and after. Of the 14 that were drawn by chance, 10 and
  4. None was spoilt.
- 26 of the 90 outlines cover a hectare or more and make their place an area (ADR-0239): the abbey of
  Port-du-Salut is drawn as its grounds.

**Negative / Trade-offs:**
- 60 of the 90 were not read. Three of them, parks the layer already drew whole, the study had not counted. Three of
  the 35 places given to the readers were not read blind, since a search result showed them a coordinate, and five
  were settled from an address without a picture.
- Matiabag Palace and St James Old Cathedral stay wrong, and so do the Pylons of Messina, whose item is also on
  the group of the two, one on either shore of the strait.
- A wrong item on an object of the same name within 10 km puts a pin on the wrong place. A curator sets the
  coordinate, or takes the outline off (ADR-0354).
- A place admitted after a layer build moves with the next one: until then the layer holds its object as a
  bare point.

## References

- Related ADRs: ADR-0136, ADR-0232, ADR-0239, ADR-0242, ADR-0352, ADR-0354
- Related docs: `docs/tech/experiences.md`, `docs/tech/dumps.md`
- PR / issue: #3666, #3634
