# ADR-0309: A marker's address is read by the layer's build from the house it hangs on

**Date:** 2026-12-23
**Status:** Accepted
**Issue:** [#3462](https://github.com/uncovering-world/track-your-regions/issues/3462)

---

## Context

A list is to show a famous person once, with their places under them, and each place is to open with its
address: *Galernaya Street 53*. The catalogue holds no address of these places.

- **They are known by a marker.** A plaque or a stone in OpenStreetMap names the person (ADR-0277). It has no
  Wikidata item of its own, so the way #1189 found for other kinds, the item's street address, does not reach it.
- **The OpenStreetMap layer keeps no addresses** (ADR-0134). Nearly every house has one, and an address selects
  nothing on its own.
- **The layer's build reads the planet already.** One of its three cuts, for the lines of streets (ADR-0194), is an
  `osmium extract` around some 14,000 points. It reads the planet three times.

The map says the address of a house in three ways, and which one depends on the country. The building carries it, or
points inside the building do, or, in France, a point at the door holds the number alone.

Reading the nearest number is not enough. On the planet of 2026-12-22 it gave 468 of the catalogue's 612 markers a
number, and some of them were wrong:

| Marker | The nearest number | The address |
|---|---|---|
| José Rizal, Ghent | Henegouwenstraat 27-71, the building's | Henegouwenstraat 9, which the marker itself is tagged with |
| William Gladstone, London | The Mall 12, the building's | 11 Carlton House Terrace. The map draws the terrace and 12 The Mall as one building |
| Ernest Bevin, London | Oxford Street 373, the building's; South Molton Street 35, the nearest door's | 34 South Molton Street |
| Charles Dickens, Portsmouth | Mill Lane 393 | 393 Old Commercial Road. The two streets run 16.1 and 16.5 m from the plaque |
| Frédéric Chopin, Paris | Place Vendôme 10 | Place Vendôme 12. The map draws both as one building |
| Rosa Luxemburg, Berlin | Cranachstraße 59 | Cranachstraße 58. The plaque is mapped on the pavement, half a metre nearer to 59 |

## Decision

1. **The build of the OpenStreetMap layer reads the addresses.** It reads them for the markers of listed people the
   layer in place holds before the cut, and replaces `workbench.life_marker_addresses` whole once the new layer is in.
   A marker new in a build has its address from the next one.
2. **The planet is not read again for them.** The ground around the markers joins the ground of the streets' extract.
   What stands around the markers is cut out of that extract, and so are the streets, by their own polygon. The street
   lines therefore stay exactly what they were. A build that looks for no street has no such extract, and reads no
   address.
3. **The houses never enter the layer.** The build reads them, keeps the address and drops them.
4. **A number is kept only where the map leaves no doubt.** The street alone sends nobody to a wrong door, so a doubt
   costs the number and not the street.
   - The marker's own street and number come first.
   - The marker's house is the building it lies in, or the nearest wall within 7 m. Its number is the one the
     building's own number and all the address points at it agree on.
   - Where they do not agree, it may be a corner house. The points of the street plainly farther from the marker are
     then left out, unless the nearest point is one of them. The building's own number is never left out.
   - A number the map gives no street for takes the nearest street, where the next is at least a metre farther.
   - The point a number is read from stands within 25 m of the marker.
   - With no number, the address is the house's name with the street, or the street, or nothing.
5. **Each address names the object it was read from**, so it can carry OpenStreetMap's credit (ADR-0059). The map's
   English name of the street and of the house is kept beside the local one.
6. **A failure to read the addresses never fails a build.** It is a note, and the addresses of the last build stay.
   The extract shared with the streets is the streets' own: if it fails, the build fails, as it did without markers.

The distances were read off the 612 markers:

| Distance | What it rests on |
|---|---|
| The wall, 7 m | 560 markers lie in a building or within a metre of a wall. Eight farther off have a number, up to 6.7 m, and seven of the eight are not contradicted by anything the map says. Up to 11 m off, four more would have one. Alma-Tadema's 44 Grove End Road is right, and little on the map tells of the other three. |
| The next street, 1 m | Of the 55 numbers with no street, the wrong one had 0.4 m between the two nearest streets. Those with 1.3 m or more have the right street. |
| The point, 25 m | The farthest points with the right door are 23 m off. At 27 m the number was that of a door round the corner, on another street than the plaque in Nantes says. Two right numbers at 36 and 37 m are lost, as Residenzplatz 1 in Salzburg. |

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Ask Nominatim for the address nearest to each marker | It sends every place to a third party, and answers with the nearest address, which may be the neighbour's. On 20 places it gave 18 numbers. 16 of them are the same here, and two buildings, numbered on two streets, have none. |
| Keep the houses with an address in the layer | They are most of the world's mapped buildings. Even those near the markers would become objects that every reader of the layer meets and has to leave out. |
| A cut of its own around the markers | It reads the planet three more times: 18 min 43 s, for a file of 5.8 MB. |
| Two extracts out of one reading of the planet | osmium holds a record of every node for each extract, so the memory would double while two other cuts run beside it. The worker has 16 GB. |
| Load the joint extract's streets without cutting them again | A street of the same name that passes a marker, and whose box reaches a street item's point, would be loaded as that item's line. |
| The nearest number, where a building has several | Sully Prudhomme's plaque in Paris hangs 2 m from number 32 and 6 m from number 34, where he was born. Bevin's is 1.4 m from 35 and 7.8 m from 34. |
| The building's own number, where the points at it are on another street | Of 17 such buildings, the number is another house's for Gladstone and Bevin. For Mozart in Vienna and Florence Nightingale it is that of today's building on a street they did not live on. |
| The points' number in the same case | Nightingale lived at 10 South Street, and the building's one door there is 14. |

## Consequences

**Positive:**
- 428 of the 612 markers have a street and a number, 50 more the name of their house, and 125 the street.
- Letting the building's own number win gave 55 other answers. All 55 were read one by one. Of 30 numbers picked at
  random among the rest, none is contradicted by an inscription, a name or a point of the map.
- Nothing is asked of an outside service, and no place is sent to one.
- The addresses follow the map with every build.

**Negative / Trade-offs:**
- **Some right numbers are not shown.** Emmy Noether was born at 23 Hauptstraße in Erlangen, and the map has a door 21
  in the same building. Mozart's house at 5 Domgasse in Vienna also has a door on Schulerstraße, where its plaque
  hangs, and its address is the house's name on that street.
- **A house the map draws wrong, or not where the marker is, can still give a neighbour's number.** One is known. Lord
  Palmerston's plaque in London is mapped 1.6 m from 90-93 Piccadilly, and his house is number 94. No distance tells
  it from the seven right ones.
- **A building's number may be on its other street**, where it is the only one the map has. It is the marker's own
  house, but not the street the plaque looks at.
- **A plaque farther than 7 m from its house has the street alone**, as Alma-Tadema's at 44 Grove End Road in London.
- **The build reads the joint extract twice more**, three passes each. Its size was not measured on the planet, so
  neither was the time.
- A street in another script has an English name only where the map gives one. The rest need a transliteration, which
  is not decided here.

## References

- Related ADRs: ADR-0059 (OpenStreetMap's credit), ADR-0134 and ADR-0194 (the layer and its streets), ADR-0277 (the
  markers)
- Related docs: `docs/tech/dumps.md` § The OpenStreetMap layer, `docs/tech/experiences.md` § Famous people's places
- Research: `docs/research/2026-10-17-which-source-gives-a-place-its-street-address.md`
- Code: `backend/src/services/dumps/osm/layerMarkers.ts`, `backend/src/services/sync/lifeMarkers/address.ts`,
  `db/init/15-life-markers.sql`
