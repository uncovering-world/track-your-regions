# ADR-0243: A part takes the ring of its site's relation that holds its pin alone

**Date:** 2026-12-06
**Status:** Accepted
**Issue:** [#2804](https://github.com/uncovering-world/track-your-regions/issues/2804), queue #2458
**Built by:** #2804, #2812, #2742
**Narrows:** [ADR-0242](0242-each-part-of-a-serial-site-holds-its-own-outline-and-the-site-holds-none.md)
decision 2 (the order of trust by which a part of a serial site takes its outline)

---

## Context

ADR-0242 decision 2 gives a part of a serial World Heritage site its outline by four tiers, each
reading area objects that carry a tag: the component's reference, the site's number, or the
part's item. It rejected the site relation's untagged member rings as an alternative, since they
carry no tags or roles, and left them to #2804.

Many serial sites are mapped instead as one `type=site` relation tagged with the site's number,
whose members are the components' areas and carry no tag of the site. The layer keeps such a
relation as the collection of its members' geometries (`layer.lua`): a member way as its line,
closed where the mapper closed it; a member relation is not there. On layer build 85, after the
four tiers, 236 parts of serial sites still had a closed member ring of their site's relation that
held their pin and no other part's: Kin Bineola, Chaco Culture's outlying great house, in its
567 ha unit of relation 9808426; Lake Nakuru in its 19,052 ha national park; Cité de Rimbert in
its 5.35 ha estate of relation 6356435, while the way carrying its reference lies over a kilometre
off.

## Decision

**A fifth tier, after the four of ADR-0242 decision 2: a ring of the site's relation.** A closed
member way of the `type=site` relation tagged with the site's number (or its `rev`), made an area
and valid, is a part's ground when it holds the part's pin and no other part's, as ADR-0242 counts
a pin (a part standing on an outline of its own inside it does not count). It is read only for a
part the first four tiers give no outline.

- Holding the pin alone is the only evidence a ring is the part's, so a ring holding no pin is no
  part's, however near: there is no "nearest within 1 km" here, as tier 3 has for the site's
  tagged polygons. The relation's members lie anywhere its mapper put them, and a stray ring, as
  Mount Wuyi's German mine buildings are for tier 3, holds no pin and is never attached.
- The bounds tier 3 puts on a polygon holding a pin hold: a ring over twice the area the part's
  own item draws is not its ground (`PART_OVER_ITS_ITEM`), and the tier's rings joined must not
  cover over three times the site's inscribed area (`outline_over_the_property()`).
- A ring holding several parts' pins gives none of them an outline and is held for a person, as
  any such area (`part-outline-held`, `several`, ADR-0242 decision 4).
- The outline credits the relation and its tags (`relation/9808426`, `type=site ref:whc=353rev`),
  "© OpenStreetMap contributors" as every outline from the layer.

The parts read the rings the layer holds today, not the members #2742 would keep whole. A ring is
a closed way the mapper drew, never a hull; what the layer lacks are the member relations, so the
tier misses a part a member multipolygon draws, and never gives a wrong one. Once #2742 keeps the
members whole, reading them is that issue's change to make.

## Alternatives Considered

| Option | Why rejected |
|---|---|
| Wait for #2742 to keep the members whole | It needs an osmium pass and a column on the layer; the rings already in the layer outline 235 parts now, and #2742 would add only the member relations. |
| Give a ring holding no pin to the nearest part within 1 km, as tier 3 does | Tier 3's polygons carry the site's number; a ring carries nothing, and a ring near a part but not around its pin is as often a neighbouring building of the group. |
| Read the rings before tier 3 or tier 4 | A tagged object is stronger evidence than an untagged ring; Casa Rinconada's own area tagged with the site's number stays its outline though a ring of the relation also holds it. |

## Consequences

- On layer build 85 (2026-12-06, a first read), 235 parts of 57 serial sites take a ring: 162 of
  them a hectare or more, median 3.9 ha. 44 are the Nord-Pas de Calais Mining Basin's estates and
  spoil tips, whose references OpenStreetMap numbers off by one.
- 11 parts of 4 sites are held under a ring holding several pins, as relation 8756343 rings the
  Colline Saint-Nicaise with the Champagne houses' cellars under it. The parts `part-outline-held`
  lists go from 252 to 241: 20 held under another area take a ring of their own (Cité de Rimbert
  among them), and 9 are newly held.
- One part loses its ring to the property's bound: Borobudur's 103 ha ring against a property of
  25.51 ha, so the temple stays a pin.

## References

- ADR-0242, ADR-0233 (an outline from the layer is area geometry, never a hull), #2742, #2652.
- `backend/src/services/sync/osm/partOutlines.ts` (`rings`, `ringed`, tier 5),
  `backend/src/services/dumps/osm/layer.lua` (`process_relation`).
