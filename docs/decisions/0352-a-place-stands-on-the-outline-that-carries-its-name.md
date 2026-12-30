# ADR-0352: A place stands on the outline that carries its name, at any distance

**Date:** 2026-12-30
**Status:** Accepted
**Issue:** [#3666](https://github.com/uncovering-world/track-your-regions/issues/3666)
**Narrows:** [ADR-0207](0207-a-places-regions-come-from-its-own-geometry-and-a-point-no-region-holds-takes-its-nearest.md)
decision 1 (an outline over 1 km from the place's point is not its own) and
[ADR-0218](0218-a-record-states-its-shape-and-its-pin-is-derived-from-what-it-holds.md) decision 6
(the same test, by which an outline takes the coordinate away)

---

## Context

A place's pin stands at the coordinate a source reports, and an outline farther than 1 km from it was
taken for another object's. For many places it is the coordinate that is wrong. Ayla, the first Islamic
town of Aqaba, was pinned at a border crossing 4.4 km from its ruins on the waterfront, while the
catalogue held OpenStreetMap's outline of the ruins, named *Ayla*. Gerf Hussein was pinned in Lake
Nasser, 75 km from where its temple was carried.

A part of a serial site already leaves its list's point for the object that names it
([ADR-0242](0242-each-part-of-a-serial-site-holds-its-own-outline-and-the-site-holds-none.md),
[ADR-0244](0244-a-small-part-stands-on-its-own-outline-within-500-m-of-its-point.md),
[ADR-0286](0286-an-area-with-the-sites-number-and-the-parts-own-item-is-the-parts-at-any-distance.md)):
there two identifiers name it. A place of its own has one, its Wikidata item or its World Heritage
number, and that one is also put on objects that are not the place: a tower of the Limes Tripolitanus, a
temple of Metaponto under the item of the Tavole Palatine.

Two studies read places on satellite pictures without seeing which source gave which point. In 56 settled
cases where the point and the outline lay over 250 m apart, the outline was the place, or a piece of it,
in 49 and another place in 7. In 30 of the 56 the outline would put right a pin that was wrong.

## Decision

1. **A place stands on the outline it shows where the outline's object carries the place's own name, at any
   distance**, also where the object is only a piece of the place. A point on the outline or within 250 m of
   it stays where it is. Otherwise the pin goes to a point on the surface of the outline's piece nearest the
   source's point. The source's record keeps its own coordinate, and the pin returns there when the outline
   or its name goes.
2. **The names are compared by a whole name or by one telling word.** They are one name when they are equal
   once case, accents and punctuation are dropped, or when they share a word of four letters or more that
   says which place it is. A word that says only what a place is, how old or large it is, or where it lies
   by compass (*temple*, *national*, *old*, *northern*) does not count, in any language the names come in:
   the World Heritage list's six and the map's own. The list, `generic_name_words()` in
   `db/init/07-place-names.sql`, is read from the names the catalogue holds and stands on the shorter one of
   [ADR-0188](0188-a-ruin-mapped-near-a-site-under-its-name-shows-the-site.md), whose own search it leaves
   as it is. The object's name is read up to its first comma, since what follows says
   where the object is: *Umm Balad, Mons Porphyrites* is not Mons Porphyrites. The place's names are the one
   it shows, the ones accepted of its sources and its names in other languages. A name a source reports and
   nobody has accepted is none of them.
3. **An outline of another name, or of none, moves nothing.** A coordinate a curator set stays, and so does
   the point of a source a curator chose. A place that shows a line of its own stands on the line. An outline
   of a serial site's part is told by its identifiers, as before. A part whose site gives it no outline follows
   the name as any place does: Hvalsey, a part of Kujataa in Greenland, stands on the outline its Archaeology
   record holds.
   An outline a curator named for the place (ADR-0354) needs no name: the pin stands on it by the curator's
   word. Where a curator removed the outline, the pin goes back to the source's point.
4. **One mechanism.** `place_own_outline()` and `place_stands_at()` (`db/init/08-ground.sql`), which placed the
   parts, answer for every place, and each writer of a coordinate asks them. The object's names are kept with
   the outline when it is written (`record_geometries.object_names`), so the derivation reads no OpenStreetMap
   layer.
5. **A curator is not asked about a move the rule makes.** Where it puts the pin at a point on the outline, a
   run's change of the coordinate passes the gate as `named-object`. A source's own point on such an outline, or
   within 250 m of it, is that source's claim and meets the gate as any move does
   ([ADR-0140](0140-a-short-move-passes-the-gate.md)).
6. **An object at the source's point comes before a far one of the same item.** One Wikidata item is put on
   several ruins, and Archaeology draws the designated one, then the largest. Where that one lies over 1 km from
   the item's point and another ruin or protected area drawn as an area under the item lies within 1 km of it, the
   nearest is drawn. Llaqtapata held the outline of Patallacta, 17.8 km away, while its own ruins are mapped
   13 m from its point.
7. **The size rules stay.** With the point on it, an outline of a hectare or more makes the place an area
   ([ADR-0239](0239-a-place-holding-an-outline-of-a-hectare-or-more-is-an-area.md)), unless it covers over
   three times the inscribed area. A smaller one leaves the place a point.

## Alternatives Considered

The rules were compared on the 56 settled cases. A pin is *mended* where a wrong one lands on the place, and
*spoilt* where a right one leaves it. The first 42 cases were read before the rules were written, so only the
last 14 judge them.

| Option | Why rejected |
|--------|-------------|
| The outline always | 7 of the 56 outlines are another place's, and it spoils 7 right pins |
| The outline, within a distance (10 km) | It had no error on the 42 cases it was drawn from and failed on the 14 new ones: with the name test it mended 2 of 7 there. The worst errors are the farthest: Gerf Hussein 75 km, Gran Pajáten 34 km, Lalibela 24 km |
| The outline, where another source's point lies on it | On the 14 new cases it mended 5 of 7 and spoilt both right pins. Sources copy one another's coordinates |
| Another gazetteer (Pleiades, GeoNames) | Pleiades adds a right point where no source has one for 3 of the settled places, and there the outline is right already. GeoNames is over 250 m off at 19 of 61 |
| One shared word anywhere in the object's name, as the study tested it | It mends 27 of the 30 pins an outline can mend and spoils 3 right ones: Roman limes, Shimao and Mons Porphyrites. The test of decision 2 mends the same 27 and keeps Mons Porphyrites. It spoils Roman limes, Shimao and, by an alternative name on the object, Shaolin Monastery; of the three, the catalogue holds the outline of Shimao alone |
| No match where the object's name holds another telling word | It keeps Al-Hirah and loses four pins the rule mends: Porolissum (*Castrul Roman Porolissum*), Cahal Pech, Viroconium Cornoviorum and Hermopolis (*Hermopolis Magna*) |
| The outline, unless a clear majority of the separate sources names another spot | Tried on the 81 settled same-name moves in eight forms (copies within 5 or 40 m counted as one source, a lead of one or two, with and without Pleiades and GeoNames). Without the gazetteers it saves none of the 5 spoilt pins and loses 2 to 7 of the 53 mended. With them it saves Al-Hirah at best and loses 3 to 9 |
| The names on the Wikidata item too | They mend one place more (Vushtrri Stone Bridge) and spoil one more (Sepphoris), and the catalogue does not hold them |

## Consequences

**Positive:**
- On the development catalogue of 2026-12-30, 71 places move onto their outlines, 56 of them by more than
  1 km: Ayla, the catacombs of Kom el Shoqafa, the Ishibutai Kofun, Lalibela.
- A place's regions follow its pin in the same commit, since both are derived from its ground.
- The next outline that names its place moves the pin with nobody asked.

**Negative / Trade-offs:**
- An object of the same name may be another place. 53 of the 71 places were read on satellite pictures:
  38 wrong pins land on the place, 11 pins are on it before and after, and 4 go to another place. Three
  of those pins were right: Al-Hirah, whose object *Ruins of Al-Hirah Kingdom* lies 7.8 km off, Shimao
  (1.1 km) and Wadi al-Jarf (328 m). Samarra's goes from one wrong spot to another. The other 18 places
  were not read or could not be settled. A curator puts such a place right: they remove or replace the
  outline ([ADR-0354](0354-a-curators-outline-is-a-view-of-the-place-no-source-holds-kept-by-a-claim.md)), or set the coordinate.
- Two places whose names share the name of a town, a river or a saint pass the test against each other's
  object: the two Iguaçu parks, or Agra Fort and the Taj Mahal by *Агра*. An outline reaches a place only by
  its Wikidata item or its World Heritage number, so this matters only where one of those is on another
  place's object.
- An outline whose name the catalogue spells otherwise is not known for the place's: *El-Lahuun* for
  El-Lahun. It stays with the check `outline-away-from-its-place`, with outlines that carry no name.
- A piece of a hectare or more makes the place an area of that piece.

## References

- Related ADRs: ADR-0140, ADR-0188, ADR-0207, ADR-0218, ADR-0232, ADR-0239, ADR-0242, ADR-0244, ADR-0286, ADR-0287, ADR-0354
- Related docs: `docs/tech/experiences.md`, `docs/tech/geometry-columns.md`, `docs/tech/data-assertions.md`
- PR / issue: #3666, #2765
