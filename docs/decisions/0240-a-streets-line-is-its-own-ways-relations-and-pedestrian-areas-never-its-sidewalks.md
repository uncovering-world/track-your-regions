# ADR-0240: A street's line is its own ways, relations and pedestrian areas, never its sidewalks

**Date:** 2026-12-03
**Status:** Accepted
**Issue:** [#2778](https://github.com/uncovering-world/track-your-regions/issues/2778), queue #2458
**Built by:** #2778
**Narrows:** [ADR-0212](0212-the-openstreetmap-layer-keeps-whole-the-objects-of-a-bridges-item-and-its-line-places-it.md)
decision 1 (which items the layer keeps whole for a line) and
[ADR-0194](0194-the-openstreetmap-layer-keeps-whole-the-lines-of-the-streets-squares-and-streets-reads.md)
decision 1 (a way carrying a street's item is kept whole only within 1 km of its point)

---

## Context

ADR-0218 decision 3 makes every street and promenade of Squares & streets a `line` (Nevsky
Prospect is its example). ADR-0232 decision 2 holds each source's line on its record, read from
the OpenStreetMap layer. Bridges have such a reader (`writeLines`, ADR-0212), and squares have one
for their outline (`writeSiteOutlines`, ADR-0237). Streets have none. So each of them stays a pin
at every zoom, even when it is selected.

Measured read-only on the development catalogue after layer build 84 (2026-12-03). Squares &
streets admits 896 streets and promenades: 774 waiting for a curator and 122 passed. Thirteen of
them are districts, which #2770 moves out of the kind (Akihabara, HafenCity, Puerto Madero and the
like), so 883 remain. These layer objects carry their item, by its `wikidata` tag or as their line
by name (`street_item`, ADR-0194):

| What carries the item | Streets |
|---|---:|
| Ways tagged with the item | 403 |
| of which some tagged ways lie past the street cut and are kept only as points (Fifth Avenue: 72 of its 95 ways) | 85 |
| Only ways matched by name | 331 |
| Only a `route`, `street` or `associatedStreet` relation, kept as a point (the Vienna Ring, the Rambla of Montevideo, Bloor Street, 16 streets of Paris) | 47 |
| Only a pedestrian area (Bohaterów Monte Cassino in Sopot, The Bund) | 4 |
| Nothing a line can be drawn from (Nanjing Road, Bond Street, Paseo de la Reforma: OpenStreetMap names them otherwise) | 91 |

Not every object carrying the item is the street:

- **La Rambla** (Q850593) is carried by 22 living-street ways (its two carriageways) and 10
  pedestrian ways (its middle), and by 39 sidewalks and 30 crossings. Some of those carry its
  item and the rest carry its name. A sidewalk is tagged `footway=sidewalk` whether or not it also
  carries the item.
- **Nevsky Prospect** (Q382500) carries its item only on its `type=street` relation. Its 120
  member ways span the whole 4.5 km. Its name reaches only the ways within 1 km of its point, which
  is 2.6 km of it.
- **Fifth Avenue**'s associatedStreet lists the avenue's ways and its houses, the houses as nodes
  and as closed building ways. A traveller's Fifth Avenue is 10 km, and the street cut keeps only
  2.4 km of it whole.
- **Národní** carries its item on 27 ways in another town 290 km from Prague. Floriańska Street
  carries it on one way 253 km from Kraków. On the other hand, Broadway's tagged ways run 39 km and
  State Street's 51 km, and both are one street on the ground.
- **Stradun** in Dubrovnik is a 3,451 m² pedestrian area and 13 m of ways.

Thirteen relations were read once from the OpenStreetMap API (2026-12-03, as a measurement; the code
reads only the layer). Their members are the carriageways with the role `street`, beside houses that
are nodes or closed ways. Two crossings were among Strøget's members.

## Decision

**A street's or a promenade's line is what the mapper drew as the street: its ways, the
carriageways its relations group, and the rings of its pedestrian areas. A sidewalk, a crossing, a
house or a namesake elsewhere is never part of it.**

1. **The layer keeps whole every object carrying the item of a street or a promenade Squares &
   streets admits**, passed or waiting for a curator (`streetLinedItems`, `STREET_LINED_ITEMS_SQL`,
   `services/sync/osm/streetLines.ts`), as it keeps a bridge's (ADR-0212, ADR-0235): a tagged way
   wherever it runs, a relation as the collection of its members, a pedestrian area as its area.
   The statement that chooses them is in the layer's digest, so the copy card asks for an update.
   A way matched only by name stays within ADR-0194's 1 km of the point.
2. **After each swap, one statement writes each such record's line** (`writeStreetLines`, through
   `db/recordGeometryWriter.ts`, role `line`) from these objects:
   - a way of a street's `highway` type (`STREET_HIGHWAYS`) carrying the item by its tag or drawn as
     its line by name, never a `footway=sidewalk`, `crossing` or `traffic_island`. A footway, path,
     cycleway, steps, bridleway or corridor counts by its name alone only where no carriageway of the
     street is found. Beside a road it is the road's pavement, while a lane such as The Shambles is
     its footway;
   - the open linear members of a `route`, `street` or `associatedStreet` relation carrying the item.
     A closed member is a house and a node is an address. A site or a multipolygon relation draws
     no line;
   - the outer ring of a highway area carrying the item (`highway=*` drawn as an area,
     `area:highway`), as a bridge's area gives its ring (ADR-0212 decision 2). Stradun is its area's
     ring, not 13 m of ways.
3. **Only the street itself.** The pieces are grouped where they lie within about 1 km of each
   other (`STREET_GAP_DEG`, 0.01° of latitude, the longitudes scaled by the cosine of the street's
   latitude so the gap is the same east–west at 60° as at the equator), and only the groups that come within 1 km of the place's point
   (`STREET_REACH_M`) are kept. That point is its coordinate, else the point it would take back.
   Broadway stays whole, and Národní's namesake 290 km away is no part of it. The pieces are merged
   (`ST_UnaryUnion`, `ST_LineMerge`) into one `MultiLineString`. The view names the objects for the
   ODbL credit (ADR-0059).
4. A refused record is read for none. It keeps the line already read while another kind admits
   its place (ADR-0236), as a bridge's does. The place shows its line by the source order
   (`shown_view()`), gives up its coordinate for it where it passes within 5 km
   (`line_reaches_place()`), and is placed by it in every world view (`placedByLines`, ADR-0212
   decision 4).

A district in the kind (#2770) is not singled out here. Four of the thirteen get a line until #2770
moves them out: Baščaršija, Lipscani, Xita and Brumleby. A test that refused an item carried by a
`place=neighbourhood` or a `suburb` would also refuse Arbat Street, Gediminas Avenue, Gorokhovaya
Street, Hatton Garden and Canal Street, whose items OpenStreetMap also puts on their quarter.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Read the tagged ways only, and the named ways only where none is tagged | A stray tagged piece hides the street: Avenida da Liberdade would be its two tagged pieces of 111 m, where its named carriageways span 1.2 km |
| Every way carrying the item or its name | La Rambla would be drawn with its 39 sidewalks and 30 crossings, and a namesake in another town would be part of it |
| A fixed reach from the point, as a bridge's 5 km | It cuts a long street where the reach ends: Broadway at 5 km of its 39, State Street, Sheikh Zayed Road |
| Read a relation's members by their role, in a second stage of the load | It changes the flex style for the houses alone, which the closed rings and the nodes already tell apart |
| A pedestrian area is the street's outline, not its line | A street is a line (ADR-0218 decision 3), and an outline on a line record is only drawn on hover. Stradun would be 13 m of ways |
| Leave out the districts #2770 lists by a tag test | The test refuses real streets whose quarter carries their item, and #2770 settles the districts by admission |

## Consequences

**Positive:**

- On the layer in place, before the next build keeps the relations and the far ways whole, 733 of
  the 883 streets and promenades hold a line. The median spans 789 m end to end and the 90th
  percentile 2.3 km. The pin moves a median 55 m, the 90th percentile 354 m and at most 1.4 km, and
  the lines hold 53,800 vertices in all. La Rambla spans 1,260 m, Nevsky Prospect 1,351 m, Khaosan
  Road 412 m, the Promenade des Anglais 3.2 km and The Shambles 122 m.
- After the next build, the 47 streets only a relation carries are lined, as are the 4 only a
  pedestrian area carries, and the 85 streets cut at the street cut are lined whole: about 782 in
  all. About 101 stay pins.
- A street is placed by its line, as a bridge is, in every region of every world view it runs
  through. A long avenue on a border between two regions is in both.

**Negative / Trade-offs:**

- The layer grows by the objects carrying those items: about 4,000 ways and 280 relations, and
  the houses of the associatedStreets with them. It is measured at the keeper's rebuild.
- A street OpenStreetMap names otherwise than Wikidata and does not tag stays a pin: Nanjing Road,
  Bond Street.
- A street OpenStreetMap names as such only on a few short pieces is drawn short: Laisvės alėja in
  Kaunas is 36 m of its 1.6 km. Until the next build keeps their relations whole, Pennsylvania
  Avenue is 45 m of paths of its name 632 m from its point, and Rodeo Drive and the Corso Vittorio
  Emanuele II under 100 m.
- A street whose tagging leaves a gap of over a kilometre near its end loses the part past the gap.
- A pedestrian area's ring draws the street's edge as well as its middle where both are mapped:
  Khaosan Road and La Rambla.
- Four districts are drawn as a street until #2770 moves them out.

## References

- Related ADRs: ADR-0212 (decision 1 narrowed), ADR-0194 (decision 1 narrowed), ADR-0218 decisions
  3, 5 and 11, ADR-0232 decision 2, ADR-0235, ADR-0236, ADR-0237, ADR-0239, ADR-0059 decision 3
- Related docs: `docs/tech/experiences.md` (**A street's and a promenade's line**),
  `docs/tech/dumps.md` § The OpenStreetMap layer
- Issue: #2778, queue #2458, #2770 (the districts)
