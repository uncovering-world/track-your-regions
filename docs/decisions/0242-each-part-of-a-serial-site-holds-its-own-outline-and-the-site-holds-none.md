# ADR-0242: Each part of a serial site holds its own outline, and the site holds none

**Date:** 2026-12-06
**Status:** Accepted — decision 2 narrowed by [ADR-0243](0243-a-part-takes-the-ring-of-its-sites-relation-that-holds-its-pin-alone.md): a fifth tier, the ring of the site's relation that holds the part's pin alone; decisions 2 and 3 narrowed by [ADR-0244](0244-a-small-part-stands-on-its-own-outline-within-500-m-of-its-point.md): a part stands on its own outline of any tier within 500 m of its point, and tier 2 takes no area its reference was copied to where the part's item draws one nearer; decision 2 narrowed by [ADR-0286](0286-an-area-with-the-sites-number-and-the-parts-own-item-is-the-parts-at-any-distance.md): tier 1 takes an area carrying the site's number and the part's own item too; decisions 2 and 4 narrowed by [ADR-0288](0288-an-object-over-fifteen-times-a-parts-own-inscribed-area-is-not-the-parts.md): at every tier an object over fifteen times the part's own inscribed area, and a `place=region`, is no part's outline, and an item two parts carry names neither
**Issue:** [#2652](https://github.com/uncovering-world/track-your-regions/issues/2652), queue #2458
**Narrows:** [ADR-0239](0239-a-place-holding-an-outline-of-a-hectare-or-more-is-an-area.md) decision 3 (a
serial object's outline drawn under its parts' pins), [ADR-0233](0233-an-outline-from-the-layer-is-read-only-from-an-area-object.md)
decisions 1 and 2 (which areas are a World Heritage site's outline) and
[ADR-0232](0232-a-place-holds-its-ground-each-sources-geometry-is-its-records-and-the-point-tables-go.md)
decision 2 (a World Heritage site's own outline is read by its `ref:whc` tag)

---

## Context

ADR-0233 reads a World Heritage site's outline from the OpenStreetMap areas tagged with its number,
joined into one outline on the site's record, and ADR-0239 decision 3 draws that outline under a
serial site's parts' pins. On the development catalogue on 2026-12-06, 152 serial sites held such
an outline and 111 of them were drawn under their parts. The Berlin Modernism Housing Estates
showed the flaw: the site is seven estates kilometres apart, and the map drew one outline of the
site with seven pins over it. A hover named the site, a click opened the site, and nothing said
which estate the pointer was on, though a traveller visits Britz or Siemensstadt, never "the
estates".

A serial site is its parts (ADR-0218 decisions 2 and 3): it is `none`, and each part is a place a
traveller goes to. Its ground is its parts' ground. A study of the layer against the 1,319 parts
of the serial sites that held an outline (`docs/local/research/2652-part-outlines/`, unpublished)
found where each part's own area is:

- **The areas tagged with the site's number.** Each polygon of those objects usually holds one
  part's pin. Trier's Cathedral and Liebfrauenkirche are two such areas that touch.
  Siemensstadt is three pieces of one relation. Some pieces lie near no part: two mine buildings
  in Germany tagged with Mount Wuyi's number lie 8,940 km away, and the Marquesas carry 566
  islets.
- **An area tagged with the component's own reference** (`ref:whc=456-007`), exact, never
  normalised across `bis`, `ter` and `quater`: normalised, 1133quinquies-027 lands 1,777 km from
  1133ter-027. A reference far from the part's point is one of two things. Either OpenStreetMap
  is wrong: 1273-007 is copied onto seven Slovak churches, the Nord-Pas de Calais numbering is
  off by one, and the Arc de Berà carries 874-014. Or the list's point is wrong: twelve
  Thessaloniki churches stand 1.3 to 1.8 km from the points the list gives them.
- **An area carrying the part's own Wikidata item.** Britz's Hufeisensiedlung is way 256541563,
  by Q644490, with no reference. An item is as often the park or the county around the part:
  Pingyao's county carries Pingyao's item, and Dorrigo's national park, 11,768 ha by its item,
  is larger than the 7,918 ha of Dorrigo the site's polygon draws.

The two ids agreeing on one object is the strongest evidence the layer gives. Each OpenStreetMap
error the study found breaks one of the two ids, never both. Every object that carries both and
lies over 1 km from the part's point is the right monument with the list's point off: Khor Rori
106 km, Suyab 5.5 km, Wandu Mountain City 4.4 km, Guonei City 2.0 km, and the Thessaloniki
churches.

## Decision

**1. A serial site holds no outline.** A World Heritage site the list gives components to, which
is shown by its parts, has no ground of its own. The layer no longer reads its own outline
(`siteOutlines.ts` leaves it out), the outline its record held goes (migration 292), and nothing
draws one under its parts (`whole_outline_zoom()` goes, and `shape_min_zoom` is set only where
`extent` is). This narrows ADR-0233 decisions 1 and 2 and ADR-0232 decision 2 to the sites that
are not serial, and replaces ADR-0239 decision 3.

**2. Each part takes its outline onto its record in the site, by an order of trust.** The layer
build reads each part's outline onto the part's record in its whole (World Heritage components,
ADR-0198) through `db/recordGeometryWriter.ts` (`partOutlines.ts`). The first of these that gives
the part an area wins, and every area that tier gives is joined into the outline:

1. **Its reference and its item agree.** An area tagged with the component's reference exactly
   that carries the part's own item too, at any distance.
2. **Its reference.** An area tagged with the component's reference exactly, within 1 km of the
   part's pin, with no other part's pin nearer to it.
3. **The site's own areas.** A polygon of the areas tagged with the site's number, each polygon of
   each object apart, never a cut of their union. The polygon goes to the one part whose pin it
   holds. Where it holds none, it goes to the part whose pin is nearest within 1 km, unless
   another part stands about as near (a tie: the second under 1.5 times the first plus 50 m).
   Two bounds keep a polygon of the site from being a part's ground when the part is known to be
   another size. The catalogue holds no inscribed area of a component, so the part's size is the
   area its own item draws in the layer, where one does:
   - a polygon over twice that area is not the part's (`PART_OVER_ITS_ITEM`). Relation 361693
     draws Werrikimbe with the parks beside it, 100,767 ha against the park's 35,066. Every other
     polygon holding a part's pin is under 1.6 times its item's;
   - a polygon the part is only nearest to is its own if it is a piece of an object another piece
     of which holds its pin (Siemensstadt's three blocks), or covers a quarter of the item's area
     at least (`PART_UNDER_ITS_ITEM`). Where no item draws an area, it must lie within its own
     reach of the pin: 100 m, or twice the radius of a disc of its area (`PART_PIECE_REACH_M`).
     Mount Wuyi's second part, a large natural component, is no 1.6 ha piece 794 m off, while a
     wooden church is its own building 9 m from the list's point.

   A part no item draws is bounded by the site's property alone. Kerripit Beech Flora Reserve
   takes a 36,984 ha polygon of Gondwana that holds no other pin.
4. **Its item.** An area carrying the part's item within 1 km of its pin, never an administrative
   or cadastral boundary (`boundary=administrative`, `boundary=cadastral`, `admin_level`).

At every tier an area holding another part's pin is no single part's, unless that part stands on
an outline of its own lying inside the area, drawn above it (decision 5). An outline covering over
three times the site's inscribed area is no part's (`outline_over_the_property()`, as for a site),
measured on a tier's areas joined, as the outline would be.
A polygon near no part is dropped. Once the part holds an outline, ADR-0239 decides its shape as
for any place: an outline of a hectare or more reaching its point makes it an area.

**3. Where the two ids agree, the part's point moves onto the object.** A part named by its
reference and its item (tier 1) stands on that object: its coordinate becomes a point on the
object's surface (`part_named_point()`, through `followTheirPoints` in `db/partFieldsWriter.ts`),
at any distance, with no curator's question. Three limits hold:

- a point a curator corrected stays where the curator put it;
- a part that holds a kind of its own takes its coordinate from that kind's source, as it already
  does, since a rough list point never beats a precise point of another source for the same
  place;
- once the object goes, the part goes back to the list's point.

**How the move stands to the gate's rule on moved points.** `@tyr/shared/moves` and
`db/shortMove.ts` (ADR-0140) say when a coordinate a source moved is a move, and when it is a move
that matters. Under 10 m it is no move. A move of a point a reader sees, by a run of a gated
source, passes without a curator only when three things hold: it is under 250 m, it stays in its
GADM leaf division, and it lands nearer to no other place than to its own point. Otherwise the new
point arrives unread and the old one stays until a curator publishes the new one
(`locationWriter.ts`, `shortMoveWriter.ts`). A part's point is written by the World Heritage run,
whose source is gated, so a run that moved the Panagia Chalkeon's point 1.5 km would ask a
curator.

This move does not pass through that rule, and does not claim to satisfy it:

- no source's point moves. The list's point of the part stays where the list puts it, verified
  or not, with no arrival, no withdrawal and no entry in the run's changes;
- what moves is the part's place's derived coordinate (`experiences.location`, written by
  `followTheirPoints` from `part_named_point()`), as ADR-0239 decision 1 moves an area's pin onto
  its outline with no curator, up to 136 km;
- the place takes the point of an object that two independent ids name, which the gate's
  question would have answered the same way every time (decision 3's alternative below).

Of the 443 parts named by both ids, 266 move: 52 of them over 250 m, so past the short move, and
23 over a kilometre. Neither the division nor the nearer-place condition is asked. The move is
visible in the place's coordinate and reversible: the part returns to the list's point once the
object no longer carries both ids (in the same build, even when only a tag changed), a curator's
corrected point stands over it, and a curator who judges the object wrong corrects the point as
any other. The spec `partOutlines.db.test.ts` holds a verified, published part moved 1.5 km with
its list point and its run's changes untouched.

**4. What no rule can decide is held for a person.** An area that holds the pins of several parts,
or that carries only one of the part's two ids and lies over 1 km from it, gives that part no
outline. The Catalogue Check `part-outline-held` lists each such part with the object and why: a
number to watch, as `outline-only-in-a-site-relation` is. A polygon refused for its size against
the part's item or the property (decision 2) is not listed: the part takes its item's area by
tier 4 where it can, as Werrikimbe would but for Fenwicks Scrub's pin inside the park, which holds
it as `several`. Pompeii's area holds the Villa dei
Misteri, a part of its own. The way 169651622, carrying one of Cité de Rimbert's ids, lies over a
kilometre from it. The card a curator answers such a question on belongs to the review card's
redesign (#2181); until it exists, a part held stays a pin.

**5. A part's outline is drawn as its own ground, the smaller above.** A region's batch keys each
ground by the place its pin is, the object's own or one of its places' (`groundsByExperience`,
`shapesByExperience`), so each part is hovered, chosen, opened and ticked as itself. Where one
part's outline lies inside another's, the smaller is drawn above. Once the Villa dei Misteri holds
its own outline, Pompeii's area is no longer held for it: a pin of a part standing on its own
outline inside the area no longer counts against the area. A tick on the Villa counts only the
Villa.

**6. The model holds no second form of a serial site.** ADR-0218 decision 2 knows a serial object,
shown by its parts, and an area holding its parts; every World Heritage site the list gives
components to is the first (decision 3). Eleven sites read in the study as one extended object
with its components inside it: Regensburg, the Côa Valley, Las Médulas, Cilento, Waterton-Glacier,
Ujung Kulon, Komi, the Wadden Sea, Gondwana, Pompeii and Wieliczka. No stored fact tells them from
the rest, and this ADR invents none: they hold no outline either. Whether the model should gain
that form is an open question, left to the maintainer.

## Alternatives Considered

| Option | Why rejected |
|---|---|
| Keep the site's outline and draw it under the parts (ADR-0239 decision 3) | It names the site where the pointer is on one estate, and a click opens the site rather than the place the traveller is at. |
| Cut the site's outline into its parts by the nearest pin | A piece near no part, a stray or an OpenStreetMap error, is then always some part's: the German mine buildings would be Mount Wuyi's. |
| Normalise the component reference across `bis`, `ter`, `quater` | 45 of the 108 matches found only by normalising lie far from their part, one 1,777 km. |
| Take the item before the site's areas | An item is as often the park or the island: Dorrigo would be its whole national park, Socotra A 359,000 ha. |
| Ask a curator before every tier-1 move | Two ids agreeing are the strongest evidence the layer holds; every such object beyond 1 km in the study was the right monument. The question would be asked hundreds of times with one answer. |
| Read the site relation's untagged member rings | They carry no tags or roles, and the layer does not keep them yet; left to a follow-up (about 417 parts). |

## Consequences

- On the development catalogue (layer build 85, 2026-12-06), 1,145 parts of 280 serial sites hold
  an outline: 443 by their reference and item, 180 by their reference, 250 by the site's own
  areas, 272 by their item. 644 of those outlines are a hectare or more. 266 parts move onto the
  object naming them, 52 by over 250 m and 23 by over a kilometre. The other 177 hold a kind of
  their own and keep its coordinate. 252 parts of 58 sites are held for a person: 186 under an
  area holding several parts' pins, 68 by an area over 1 km off.
- The size bounds of decision 2 change 21 parts against the rule without them: 12 lose a polygon
  and stay pins (Mount Wuyi's second part, the Maltepe Tumulus 979 m from an 18.95 ha piece,
  Werrikimbe), 2 take their item's area instead (Salins-les-Bains' saltworks, and Budapest's
  banks, whose item names Buda Castle, 1.98 ha, rather than the 35.67 ha piece), and 7 keep fewer
  of the site's polygons (Tel Hazor 168.72 to 15.55 ha, Bangaan 208.46 to 62.47 ha). Of the 99 polygons
  a part was only nearest to, 71 stay and 28 go.
- The 152 serial sites that held an outline hold none, and the 111 drawn under their parts are
  drawn by their parts alone.
- A part's point moves without a curator. A wrong move needs an object carrying both of a part's
  ids, which OpenStreetMap mappers set apart.
- Not in this decision, filed as follow-ups: the part items in the layer's `drawnItems` (about 384
  parts whose item is an object the layer keeps as a point, #2803), the site relation's
  untagged member rings (about 417 parts, #2804), and the curator's answer card for a held
  part (#2805, under #2181). The eleven extended-object candidates are a question to the
  maintainer.

## References

- #2652, queue #2458; ADR-0198 (a part's record in its whole), ADR-0212 and ADR-0232 (each
  source's geometry is its record's), ADR-0218 decisions 2, 3 and 11, ADR-0233, ADR-0235,
  ADR-0239, ADR-0241.
- `backend/src/services/sync/osm/partOutlines.ts`, `db/init/08-ground.sql` (`part_named_point()`,
  `place_reference_point()`), `backend/src/db/partFieldsWriter.ts` (`partFollowsSql`),
  `backend/src/controllers/experience/placeGrounds.ts`.

Amended while Draft, in the pull request that accepts it: decision 2 gained the size bounds of a
site's polygon against the part's own item, after the polygon relation 361693 gave Werrikimbe
100,767 ha and a 1.6 ha piece 794 m off gave Mount Wuyi's second part its ground; the property's
bound is measured on a tier's areas joined; decision 3 states how the move stands to the gate's
rule on moved points; the build follows a part whose object lost one of its ids in the same build.
