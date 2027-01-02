# ADR-0252: A record with ground is placed by its ground alone, and no source's country places, asks about or checks it

**Date:** 2026-12-12
**Status:** Accepted — decision 3 narrowed by [ADR-0361](0361-countries-and-counted-regions-are-read-from-one-release-assembled-of-both-sets.md): a place's country is read from the political territories its ground lies in
**Issue:** [#2973](https://github.com/uncovering-world/track-your-regions/issues/2973), queue #2458
**Supersedes:** [ADR-0251](0251-a-point-only-place-is-in-every-country-its-sources-agree-on-and-a-minority-share-is-held-to-its-sources.md)
**Narrows:** [ADR-0225](0225-the-catalogue-has-one-model-of-records-sources-time-relations-works-regions-and-visits.md)
decisions 14 and 38 (a source's country placing a record whose own ground lies in no region, and
the codes kept on a record with ground); [ADR-0218](0218-a-record-states-its-shape-and-its-pin-is-derived-from-what-it-holds.md)
decision 10 ("a region a source or a person names" placing an area no land region holds);
[ADR-0232](0232-a-place-holds-its-ground-each-sources-geometry-is-its-records-and-the-point-tables-go.md)
decision 5 (its sentence on a source's own country list); [ADR-0207](0207-a-places-regions-come-from-its-own-geometry-and-a-point-no-region-holds-takes-its-nearest.md)
decision 1 (an outline no leaf holds 1 % of, a line's ends, and the ground the nearest leaf is
measured from); and the reference model's placement
(`docs/research/2026-11-28-catalogue-target-model/concepts.md` § 2.8.8): step 2's filter by a
country a source names, and step 4

---

## Context

ADR-0251 placed a place its coordinate alone placed in the nearest leaf of each country its sources
agreed on, held a minority share of an outline or a line to the countries its sources named, and
left the rest to a curator: a question in the review queue and a Countries field in the curate
dialog. It stored each source's countries on its record (`source_records.reported_countries`), and
a catalogue check listed a place placed in a country none of its sources named.

On 2026-12-12 the maintainer reversed it (#2135, comment of 20:53Z): "a place has only its
coordinates, or its geometry, and is tied to regions by them. Everything else follows from the
regions: how they sit in the hierarchy, and which canon object they belong to." Asked whether a
source's countries should stay as a signal for an admin check, the maintainer answered: remove them
entirely. #2135 and the two issues built on its rule, #2968 and #2963, were closed as not planned.

The maintainer then scoped the rule: it is for a record that has ground, a point, an outline or a
line. A record with no ground, a dish such as thieboudienne, may be placed through a source's
country, resolved to that country's regions under a point of view, as a coarse fallback; how fine a
truthful placement is gets researched with the food kind (#1677: posikunchiki belong to the Urals,
not to all of Russia). Nothing on main builds such a record or kind today.

The country of a region stays a reading of the canon: a canon region carries its country under each
point of view (the canon's D038 and contract C2). Until the first canon release GADM's attribution
stands in for it as the point of view `gadm` (`attributions`, `place_countries()`, `neutralPovSql`).
The registry of countries keeps its shape, its de facto and historical states among its entries
(`countries.kind`, `countries.item`): they are what a canon release, a past or a backfill one,
attributes regions to. What goes is only the reading of a source's country for a record with ground.

Measured on the development catalogue on 2026-12-12, read only, the base-layer world view
(*Administrative*, id 5): the leaves the rule of this ADR gives against those stored. Of 24,601
placed places, 102 change: 76 lose 78 leaves and 27 gain 35. Seven are placed nowhere afterwards,
and two placed nowhere before are placed: 24,596 in all.

| Place | Before | After |
|---|---|---|
| Mosi-oa-Tunya / Victoria Falls (point) | Southern (Zambia), Matabeleland North | Southern |
| Kluane / Wrangell-St. Elias (point) | Yukon, Alaska | Yukon |
| Monte San Giorgio (point) | Lombardia, Ticino | Lombardia |
| Dan, Tel Dan (point) | Nabatiyeh, Golan | Nabatiyeh |
| Temple of Preah Vihear (outline) | Preah Vihéar | Preah Vihéar, Si Sa Ket |
| Iguazu National Park (outline) | Misiones | Misiones, Paraná |
| Oresund Connection (point, in the strait) | Hovedstaden, Skåne | none |
| Great Barrier Reef (outline, mostly at sea) | Burdekin | Burdekin, Cassowary Coast, Cook, Gladstone, Isaac, Mackay, Palm Island, Rockhampton, Townsville, Whitsunday |
| Papahānaumokuākea (outline, mostly at sea) | Hawaii | Hawaii, United States (GADM's Minor Outlying Islands, Midway) |
| Ha Long Bay - Cat Ba (outline, mostly at sea) | Hải Phòng | Quảng Ninh |
| Confederation Bridge (line over the strait) | New Brunswick | New Brunswick, Prince Edward Island |
| Astoria–Megler Bridge (line) | Oregon | Oregon, Washington |
| Tokyo Bay Aqua-Line (line) | Chiba | Chiba, Kanagawa |
| Sukhumvit Road (line) | seven leaves of Thailand | the same and Kaôh Kong |
| Crozet (outline, at sea) | none | French Southern Territories |

The seven placed nowhere are ground between two leaves nearly as near, a strait, or past every
leaf's reach:

| Place | Ground | Nearest leaf | Next leaf | Why nowhere |
|---|---|---|---|---|
| Heracleion | point | Al Iskandariyah, 2,007 m | Al Buhayrah, 2,758 m | strait |
| Nagore Dargah | point | Puducherry, 739 m | Tamil Nadu, 874 m | strait |
| Oresund Connection | point | Hovedstaden, 3,150 m | Skåne, 4,385 m | strait |
| Pylons of Messina | point | Calabria, 1,496 m | Sicily, 1,598 m | strait |
| Severn Tunnel | point | England, 1,785 m | Wales, 1,972 m | strait |
| Malpelo | point | none within 37.5 km | | beyond reach |
| Tubbataha Reefs | outline | none within 37.5 km | | beyond reach |

Three placements follow the reference model's step 2 (`concepts.md` § 2.8.8). An outline mostly at
sea is placed by the land it covers (the model's Wadden Sea). A line is also placed in the leaves its
ends lie on, an end on no leaf in its nearest leaf within reach, since the model reads each end as
ground of its own. Ground on no leaf goes to its nearest leaf, measured from the coordinate, the
outline or the line itself. Two outlines on dev tell the readings of the 1 % floor apart. The
model holds an outline to 1 % of the whole of it. The Great Barrier Reef's outline is under 1 % land
and holds no leaf by that floor, so the model asks it as a strait between its 18 coastal leaves,
all at 0 m. Read against the land the outline covers, it lands in the ten of those leaves that hold
1 % of it. But read against land everywhere, the Lower Saxony Wadden Sea's part beside Hamburg's
islands, 2.3 % of it in Niedersachsen and 0.4 % in Hamburg, would also be placed in Hamburg, whose
sliver is 15 % of its land. So the land is read only where no leaf holds 1 % of the whole.

The line ends place one road where the layer is wrong. Sukhumvit Road ends at the border post of Hat
Lek, which GADM's coastline leaves in no leaf, 241 m from Cambodia's Kaôh Kong and 10.9 km from
Thailand's Trat, so the road gains Kaôh Kong, as a point standing there would, until the canon
draws the coast.

## Decision

*Amended before acceptance, in the pull request that accepts it (#2975, review rounds 2 and 3):
decision 1 measures the nearest leaf from the ground itself, places an outline no leaf holds 1 % of
by the land it covers, and places a line by its ends, after the keeper's read-back of the
development catalogue against the reference model's step 2; the figures above are of that rule.*

1. **A record with ground is placed by its point, outline or line alone** (ADR-0207, ADR-0232
   decision 5): its coordinate's leaf; every leaf holding 1 % of its own line, and every leaf its
   ends lie on, an end on no leaf in its nearest leaf within 25 km when no other lies within 1.5
   times that distance; every leaf holding 1 % of its own outline, or, where no leaf holds 1 % of
   it, 1 % of the part of it the leaves hold, so an outline mostly at sea is placed by the land it
   covers; and the nearest leaf within 25 km of ground none of those places, when no other leaf
   lies within 1.5 times that distance, measured from the coordinate, the outline or the line
   itself and never from a point a source reports. No step of its placement reads a country, a source's or a
   curator's.
2. **A source's country never places, asks about or checks a record with ground, and none is
   stored for it.** The runs stop reading UNESCO's states parties and an item's `P17` for placement;
   `source_records.reported_countries` goes, and with it the named-country step of placement
   (`place_named_countries()`, `place_source_regions()`, `country_leaf_nearest()`, the held share),
   the questions (`placement_asks`), a curator's country claims (`curator_claims`), the border card,
   the curate dialog's Countries field and its endpoint, the history's country answers, and the
   check `placed-in-a-country-no-source-names`.
3. **A place's country is read from its leaves** under a point of view (`place_countries()`,
   ADR-0232 decision 5), and nowhere else. The coverage report's *abroad* reads it so, under the
   neutral point of view: a place stands only abroad when the leaves it is placed in are all of
   other countries than the region's.
4. **Ground that places nowhere is placed by a curator's region**: a pin, outline or line in no
   region (the held-by-no-region check lists it, and a curator adds it by hand, #1054), never by a
   country a source names. This narrows ADR-0225 decision 38 ("one whose own ground lies in no
   region (the Great Barrier Reef ...) in Australia") and ADR-0218 decision 10 ("placed by a region
   a source or a person names"): the Great Barrier Reef is placed by the land its outline covers,
   and Malpelo, whose pin lies 355 km from the nearest leaf, by a person's region.
5. **A record with no ground may be placed through a country's regions.** A source's country,
   resolved to every region of that country under a point of view, is a coarse fallback for a
   record with no point, outline or line of its own (thieboudienne in every region of Senegal), and
   a curator's region places it too, as a manual row and the `named` basis of ADR-0219 decision 7.
   The mechanism comes with the first kind of such records (#1676, #1677), which researches how fine
   a truthful placement is; nothing builds it today, so ADR-0225 decision 14's codes are not kept
   until then.
6. **This departs from the reference model's placement** (`concepts.md` § 2.8.8): step 2's filter,
   which keeps only the leaves of a country a source names where some within reach belong to one,
   and step 4, which adds a joint inscription's other side and asks `named` and `border` questions.
   Both read a source's country for a record with ground. The maintainer's rule outranks the
   model's, which were the session's. It also departs from step 2's floor where no leaf holds 1 %
   of an outline: the model then takes the outline's nearest leaf and asks two at 0 m as a strait,
   and this ADR places it in the leaves holding 1 % of the land it covers. The model states its
   floor of the whole on an outline a leaf holds 1 % of (its Wadden Sea), and that floor stands
   here; it has no case of an outline touching several leaves none by 1 %.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| ADR-0251 as it stood | The maintainer reversed it: a source's country decides nothing about a record with ground. |
| Keep a source's countries as a signal for an admin check | Asked and answered by the maintainer: remove them entirely. |
| Keep `reported_countries` stored and read by nothing until the first record with no ground | A column read by nothing is a second truth waiting for a reader. The kind that needs one (#1676, #1677) builds what it reads, at the granularity its research finds. |
| A source's country places a record whose ground lies in no region (ADR-0225 decision 38) | Such a record has ground: Malpelo's pin and the Great Barrier Reef's outline say where they are, and a curator places them by a region. |

## Consequences

**Positive:**
- One rule places every record with ground, and the country a traveller sees is the canon's reading
  of where the place stands: a chapel on the Iranian bank of the Aras is under Iran by its pin,
  whatever a source says.
- The catalogue holds no second truth about a place's country, and a run stores none.
- Less to keep: no question kind, card, dialog field, endpoint, claim table or check for it.

**Negative / Trade-offs:**
- Victoria Falls, pinned on the Zambian bank, is in Zambia alone until it holds an outline, and a
  traveller who stood on the Zimbabwean bank does not find it under Zimbabwe. Kluane is in the
  Yukon alone. A border place reaches both countries by its outline or line, never by its sources.
- Where GADM's line is wrong the place is wrong until the canon redraws it: Tel Dan reads Lebanon,
  and the Darresham chapels of the Saint Stepanos ensemble read Azerbaijan.
- Seven places in a strait or past reach are placed nowhere until a curator places them by hand;
  the held-by-no-region check lists them.
- An outline mostly at sea leaves out a coastal leaf holding under 1 % of its land: the Great
  Barrier Reef is not in Cairns, whose leaf holds 0.64 % of the reef's land.
- A line's end that GADM's coastline leaves at sea takes the nearest leaf, right or wrong:
  Sukhumvit Road gains Cambodia's Kaôh Kong at Hat Lek until the canon draws the coast. No source
  states a line's stops yet, so only its ends place it.
- The coverage report's *abroad* follows placement: the Bridge of No Return, which Wikidata places
  in both Koreas, now stands in its pin's North Korean leaf and leaves Seoul's reach, as the
  Historic Monuments of Kaesong do.
- The first kind of records with no ground builds its own reading of a source's country (#1676,
  #1677).

## References

- Related ADRs: ADR-0207, ADR-0218 (decision 10), ADR-0219 (decision 7), ADR-0225 (decisions 14
  and 38), ADR-0232 (decision 5), ADR-0251 (superseded)
- Related docs: `docs/tech/experiences.md` § Region assignment, `docs/tech/data-assertions.md`,
  `docs/tech/catalogue-coverage.md`
- Issues: #2973 (queue #2458); #1676 and #1677, the records with no ground; #2135, #2968 and #2963,
  closed as not planned
