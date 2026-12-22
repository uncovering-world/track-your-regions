# ADR-0288: An object over fifteen times a part's own inscribed area is not the part's

**Date:** 2026-12-22
**Status:** Accepted
**Issue:** [#2812](https://github.com/uncovering-world/track-your-regions/issues/2812)
**Narrows:** [ADR-0242](0242-each-part-of-a-serial-site-holds-its-own-outline-and-the-site-holds-none.md)
decision 2 (which areas are a part's outline, at every tier, those of
[ADR-0243](0243-a-part-takes-the-ring-of-its-sites-relation-that-holds-its-pin-alone.md) and
[ADR-0286](0286-an-area-with-the-sites-number-and-the-parts-own-item-is-the-parts-at-any-distance.md)
included) and decision 4 (what is held for a person)

---

## Context

A part of a serial World Heritage site takes its outline from OpenStreetMap by an order of trust,
by ids and by position. ADR-0242 bounded an outline by the site's property and by the area the
part's own item draws, since the catalogue held no inscribed area of a component. It now holds one
for most sites whose figures Wikidata carries (#2811).

Measured on a copy of the development catalogue on 2026-12-22, 843 of 1,961 outlined parts have such
an area. An outline covers less than half of it for 317 parts, and is nearly always the right
building in its inscribed grounds: Villa Emo, the Reggia di Venaria. It covers over ten times of it
for 16:

| Part | Inscribed, ha | Outline, ha | Times | What the outline is |
|---|---:|---:|---:|---|
| Keutschacher See (1363-057) | 0.21 | 139.8 | 666 | the whole lake over one pile dwelling |
| Imperial Steel Works (1484-022) | 1.71 | 297.5 | 174 | the working Yawata plant around four old buildings |
| Kerripit Beech Flora Reserve (368-041) | 243 | 36,984 | 152 | another unit of the Gondwana rainforests |
| Cité du Rivage ancienne (1360-009) | 0.0547 | 7.2 | 132 | **the estate itself**; the figure is Château Dampierre's, the next line's |
| University of Virginia (442bis-001) | 11.33 | 485.9 | 43 | the whole campus around the Academical Village |
| Pueblo Pintado (353-004) | 65 | 2,734 | 42 | a census place, its centre 8 km from the great house |
| Maurel Frères Building (761-007) | 0.0191 | 0.75 | 39 | **the right museum**, with its yard |
| Tell Eridu (1481-007) | 33 | 1,048 | 32 | the buffer zone (1,069 ha) |
| Cité n°2 62 (1360-064) | 0.0825 | 2.5 | 31 | **the estate itself**; the figure is wrong |
| Fosse n°13 bis (1360-061) | 0.953 | 27.6 | 29 | a spoil heap, another component |
| Ogimachi Village 2 (734-002) | 0.2 | 3.8 | 19 | the open-air museum of moved houses |
| Sacro Monte of Ghiffa (1068-007) | 11 | 198.6 | 18 | the nature reserve, which is the buffer zone (210 ha) |
| Fenwicks Scrub (368-040) | 110 | 1,615 | 14.7 | another unit of the Gondwana rainforests |
| Marmolada (1237rev-002) | 2,208 | 30,768 | 13.9 | a mountain region, `place=region` |
| Nishinoshima (1362-021) | 30 | 379 | 12.6 | **the island itself**, which its volcano has enlarged since the inscription |
| Aztec Ruins (353-005) | 11 | 127.4 | 11.6 | **the national monument** the ruins stand in |

Six of the sixteen stand on sites whose areas do not add up (`areaFaultsSql`): the three of the
Nord-Pas de Calais, the two of Gondwana, and Nishinoshima. Three of those six outlines are right.

Two more faults were found beside them. The Brenta (1237rev-009) is a `place=region` too, 6.4 times
its inscribed area. And Dzordzor's chapel and its village (1262-007 and 1262-008) stand at one list
point under one item. Tier 4 gave the chapel's building to both; both then stood in it, so it held
another part's pin and was neither's; both went back to the list's point, and the next pass began again.

## Decision

**1. An object over fifteen times the part's own inscribed area is not the part's, at any tier**
(`PART_OVER_ITS_OWN_AREA`). A lower tier may still give the part an outline.

- *Fifteen, not ten.* On the sites whose areas add up, the widest right outline a traveller would
  miss is Aztec Ruins' at 11.6 times, and the narrowest wrong one that no other rule refuses is
  Ghiffa's at 18.1. Ten would take the monument away and catch nothing more.
- *Each object by itself*, not the tier's areas joined. A wide object says nothing against the one
  beside it: a park and the ruins in it may carry one item, and the ruins stay.
- *Only where the site's areas add up* (`areasAreYardstickSql`). A figure too small by a slip would
  otherwise take a right outline away, as the Cité du Rivage ancienne's and Nishinoshima's.

**2. A `place=region` is no part's outline, at any tier.** It names a stretch of country. It is not
held for a person either.

**3. An item two parts of one site carry names neither at tier 4,** as ADR-0286 decision 3 has it for
tier 1.

**4. An object refused by decision 1 is held for a person** where the part is left with no outline: the
check `part-outline-held` names it as `wide`.

**5. Nothing is refused or held for being narrow, for being a settlement, or for the part's name.**

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Hold an outline under half the inscribed area | 317 parts would lose it, and nearly every question has one answer: the building is the place. |
| Refuse every object tagged as a settlement | Most are the part: Olgino, Dayan Old Town, Berlin's Hufeisensiedlung. |
| Ask for a larger object where the name says *ensemble*, *centre* or *village* | It reaches 22 parts, and most are right: Säynätsalo's Town Hall, Hyde Park Barracks. A name does not tell what was inscribed. *Village of Prejmer*, *Câlnic* and *Valea Viilor* are drawn by the fortified church or citadel their own item or reference names, which is what the site is listed for. *Historical Centre of the Village of Strelna, including Strelninsky Palace* is drawn by the palace: too little by its name, but its item is the palace's, and the layer holds no larger object of the part. All four are under a hectare and drawn as pins, which stand on the monument. |
| Bound the outline by the areas joined | No part today is told apart by it, and it would drop a right object with a wrong one. |
| Judge parts of sites whose areas do not add up where no id of the part is on the object | It would take Kerripit's outline and the spoil heap's, and the Cité n°2's right one with them, on figures already known to be unsound. |
| Spare an object both ids name | The steel works carries both, and is a closed plant of 297 ha. |

## Consequences

Measured by the build's own code on that copy; a second build changes nothing:

- Decision 1 takes the outline of eight parts, and two of them get another. Pueblo
  Pintado takes the great house (2.2 ha), 8 km from where its pin stood, and Eridu the city's ruins
  (1.7 ha). Keutschacher See, the Imperial Steel Works, the University of Virginia, Ogimachi Village 2
  and Ghiffa become pins at the list's point.
- The Maurel Frères Building loses a right outline of 0.75 ha. Its pin does not move, and under a
  hectare it was drawn as a pin already.
- The steel works' pin moves 1.7 km, to a list point given to the arc minute, 504 m outside the plant.
- Marmolada and the Brenta become pins on their massifs, the Brenta's 6.4 km from where it stood.
- Decision 2 also takes 24 rows off `part-outline-held`: M'Zab's valley for its 19 ksour, mosques and
  tombs, and the Dolomites for five of their groups.
- Decision 3 settles Dzordzor. It costs the main church of St Stepanos (1262-004) its monastery's
  0.5 ha outline, since two chapels 2 and 9 km away carry the monastery's item. Its pin stays.
- `part-outline-held` names eight parts as `wide`. Two held no outline before: Kerkuane (332bis-001),
  whose 10 ha city is given 0.1 ha, and Taliesin (1496rev-003), whose item is on the whole estate.
- Kerripit and the Fosse n°13 bis keep a wrong outline until their sites' figures are mended, and
  Fenwicks Scrub, at 14.7 times, until OpenStreetMap draws the reserve.

## References

- ADR-0242, ADR-0243, ADR-0244, ADR-0286; #2811, #2823.
- `backend/src/services/sync/osm/partOutlines.ts`, `backend/src/db/inscription.ts`
  (`areaFaultsSql`), `docs/tech/experiences.md` § A serial site's parts' outlines.
