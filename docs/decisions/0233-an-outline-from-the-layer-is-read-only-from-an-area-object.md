# ADR-0233: An outline from the layer is read only from area geometry, never a hull

**Date:** 2026-12-02
**Status:** Accepted — decision 1 narrowed by [ADR-0237](0237-a-squares-outline-is-its-own-ground-not-the-zone-or-building-that-shares-its-item.md): a square's outline is its own ground, not the zone, district or building that shares its item; decisions 1 and 2 narrowed by [ADR-0242](0242-each-part-of-a-serial-site-holds-its-own-outline-and-the-site-holds-none.md): a serial site's areas are its parts' outlines, never its own
**Issue:** [#2652](https://github.com/uncovering-world/track-your-regions/issues/2652), queue #2458
**Built by:** #2652, #2742
**Narrows:** [ADR-0232](0232-a-place-holds-its-ground-each-sources-geometry-is-its-records-and-the-point-tables-go.md)
decision 2 (which OpenStreetMap objects give a site's outline, and its list of the places that
hold one)

---

## Context

ADR-0232 decision 2 reads a World Heritage site's own outline from the OpenStreetMap layer by its
`ref:whc` tag, and a square's surface by its item, and names four places that then hold an
outline: Museum Island, Naqsh-e Jahan Square, Bremen's Marketplace and the Qutb complex. It does
not say which objects carrying the tag are an outline.

The objects behind the four, read on the development layer and on OpenStreetMap on 2026-12-02:

- The Qutb complex is way 818709474, a closed way tagged `ref:whc=233`. Museum Island is way
  330840129, a closed way of 86 nodes tagged `ref:whc=896` and `heritage=1`, about 490 m across;
  relation 7392626 is Berlin's monument ensemble, another object. Naqsh-e Jahan Square is
  relation 15540548, a `type=multipolygon` tagged `ref:whc=115` and `place=square`. Each is an
  area a mapper drew around the property.
- Bremen's Town Hall and Roland carry the number only on relation 16138006, of `type=site`. A
  site relation draws nothing itself: it groups objects as members, here the Roland (way
  111389011) and the Town Hall (relation 2190791, a building multipolygon). Its members that are
  areas are real geometry; a hull around its members is not, since it covers whatever lies between
  them.

A square's own area often carries no item: Plaza de España in Madrid, Union Square in San
Francisco and Nuremberg's Hauptmarkt (way 136698909, `place=square`) are drawn as an area that
carries only the square's name. The layer already knows such an area as the square's own line
(`street_item`, ADR-0194), and on the development layer 38 squares have an area only that way,
beside 366 whose area carries their item.

On the development layer, 656 World Heritage sites have an area object tagged with their number,
and 180 carry it only on a site relation, Bremen's among them. The layer keeps a member of a site
relation as a point: its style writes a way or a relation before it reads the relation that
groups it, so drawing the members whole takes a pass over the cut before osm2pgsql that lists
them, and a column on the layer that records which relation they belong to.

## Decision

**An outline from the OpenStreetMap layer is read only from area geometry, never from a hull.**

1. An outline is an area object: a closed way, or a relation of type `multipolygon` or
   `boundary`, tagged with the World Heritage site's number (`ref:whc`, or its `rev` form), or,
   for a square, within 1 km of it and either carrying the square's item or drawn as its own line
   (`street_item`, ADR-0194: the item, or the square's name within the street reach). A World Heritage site's areas are
   not read by its Wikidata item, which is as often on the park or the town around it.
2. The area members of a `type=site` relation tagged with the site's number are area geometry
   too, and are the site's outline when the layer keeps them whole. Until it does, such a site
   holds no outline from the layer and stays a pin, and the check
   `outline-only-in-a-site-relation` names it, so the number is watched rather than forgotten.
3. A hull around a relation's members, or around anything else, is never an outline.

So the Qutb complex, Museum Island and Naqsh-e Jahan Square hold an outline, and Bremen's Town
Hall and Roland stays a pin until the layer keeps a site relation's members whole. The rest of
ADR-0232 decision 2 stands.

Amended before this ADR's pull request merged: decision 1 first admitted a square's area only by
its item; the review of #2744 found that the code also reads a square's own area matched by name,
and the 38 squares above are why that stays.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| A hull around a site relation's members | Invented geometry: no mapper drew it, it covers what lies between the members, and a reader would read it as the site's extent |
| Reading a site relation's members in this slice | It changes how the layer is built (a pass over the cut before osm2pgsql, and a column of members on the layer), which the slice that moves the outlines onto their records does not need to carry; the check keeps the 180 sites in view |
| Reading a World Heritage site's outline by its Wikidata item as well | 570 sites have an area carrying their item on the development layer, and those areas are as often the park or the town around the property; the number is a heritage tag on the property itself |

## Consequences

**Positive:**

- Every outline the layer gives is an area a mapper drew, and its credit names that object.
- `outline-over-the-inscribed-area` and `outlines-disagree` compare drawn ground, never a hull.

**Negative / Trade-offs:**

- The 180 sites OpenStreetMap only groups hold no outline from the layer until it keeps a site
  relation's members whole (#2742).

## References

- Related ADRs: ADR-0232 decision 2, ADR-0059 decision 3 (the credit), ADR-0218 decision 6
- Related docs: `docs/tech/experiences.md` § Archaeology, `docs/tech/dumps.md` § The OpenStreetMap
  layer, `docs/tech/data-assertions.md`
- Issue: #2652 (the maintainer's ruling of 2026-12-02)
