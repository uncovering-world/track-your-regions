# ADR-0251: A point-only place is in every country its sources agree on, and a minority share is held to its sources

**Date:** 2026-12-09
**Status:** Superseded by [ADR-0252](0252-a-record-with-ground-is-placed-by-its-ground-alone.md)
**Issue:** [#2135](https://github.com/uncovering-world/track-your-regions/issues/2135), queue #2458
**Built by:** #2135
**Narrows:** [ADR-0225](0225-the-catalogue-has-one-model-of-records-sources-time-relations-works-regions-and-visits.md)
decision 38 (a country a source names places a point-only place too, where its sources agree, within
reach) and decision 14 (its last sentence, which says decision 38's rule again);
[ADR-0207](0207-a-places-regions-come-from-its-own-geometry-and-a-point-no-region-holds-takes-its-nearest.md)
decision 1 (a minority share of an outline or a line places a country only where a source names it);
[ADR-0232](0232-a-place-holds-its-ground-each-sources-geometry-is-its-records-and-the-point-tables-go.md)
decision 5 (its sentence on the Aras: a place's country is still read from its placement, and the
sources' countries now feed that placement); and the reference model's placement
(`docs/research/2026-11-28-catalogue-target-model/schema/15-placement.sql`), at the two points
decisions 2 and 4 name: the *held* condition of `place_places_country_regions()` and the share
floor `ground_share_min()`

**Amended while Draft (2026-12-10, #2135):** the slice that builds this ADR was rebased onto the
registry of countries and its points of view (#2135's slice 1b), which removed the country code
the base layer's divisions carried. § Context, decisions 2 and 4 and § Consequences said a leaf's
country was the GADM code of its divisions (`administrative_divisions.gadm_country`); they now say
it is the leaf's attribution under a point of view, and decision 4 says which point of view each
reader names. A leaf with no attribution, or one that names no country, is read as unknown where a
leaf of no code was, so nothing decided changes. GADM's Caspian Sea is such a leaf, and the Oil Rocks
move from decision 2's example of the 25 km reach to its example of an unknown country; the Limes
Germanicus' item, measured in § Context, takes the reach. Juno Beach, in France and in no leaf of
it, is added to the unknown case: a region above a leaf carries no attribution, so its country is not
read there, and the place gains nothing, as it gained nothing under the codes, where France's own
division carried France's code. Decisions 2 and 4 and the *Narrows* line now also say where this ADR
departs from the reference model's placement, which they already did without naming it: its *held*
condition and its share floor.

---

## Context

#2135 holds the maintainer's rule of 2026-10-28: "a place is placed by its outline or its line when it
holds one, otherwise in every country a source names (UNESCO's states parties, Wikidata P17)".
ADR-0225 decision 38, the session's, narrowed it: "A country a source names places only a record with
no ground in any region … A chapel on the Iranian bank of the Aras is under Iran by its pin, whatever
country a source names." The maintainer's direction to the model's eighth review round (2026-11-20)
reads: "Border/coast/sea: Victoria Falls, Oil Rocks, Kinmen; ask about a placement only when
candidates differ on a counted region or a country under some point of view". The reference model
then narrowed decision 38 back for a joint inscription whose sources agree
(`docs/research/2026-11-28-catalogue-target-model/concepts.md` § 2.8.8 step 4 and "Rulings, round 2"
item 1, FUT-311), and no ADR recorded it.

Each source's record now keeps the countries it names (`source_records.reported_countries`, #2135's
first slice, ADR-0225 decision 14), as rows of the registry of countries (`countries`), and a
base-layer leaf's country is its attribution under a point of view (`attributions`, ADR-0232
decision 5): no region, division or place stores one. Read-only measurements on the development
catalogue on 2026-12-09, world view 5:

- **2,031 offered places hold a pin and no outline or line.** 34 are placed in fewer countries than
  their sources name. Victoria Falls is in Zambia alone, 80 m from Zimbabwe, while UNESCO and its
  item name both. Kluane / Wrangell-St. Elias is in Canada alone, 560 m from Alaska. 20 of the 34 lie
  within 1 km of the missing country, 10 between 1 and 25 km, 4 past 30 km. The 4 are the Limes
  Germanicus' frontier item and three Crimean mosques, which a nearest leaf would misdescribe.
- **The sources disagree on a few.** Monte San Giorgio: UNESCO names Italy and Switzerland, its item
  Switzerland alone. The Danube Delta: UNESCO names Romania, its item Romania and Ukraine; the
  inscribed property is Romanian only.
- **A share of an outline or a line in a second country decides nothing by its size.** Of 26 shares
  between ADR-0207's 1 % and half, 10 are wrong on the ground and 14 right. The wrong reach 14.8 %
  (Preah Vihear's temple in Thailand) and 33 % (Yaxchilan in Petén). The right ones start at 6.3 %
  (Gauḍa in Bangladesh) and 7.5 % (the Jesuit missions in Brazil). No absolute size separates them
  either: Preah Vihear's wrong share is 3.6 ha, Gauḍa's right one 1.7 km², Los Glaciares' wrong one
  1,402 km² of the ice field. Whether a source names the second country separates them in 24 of 24.
  The other two, the Old City of Jerusalem and the Via Dolorosa, are on a line two points of view
  dispute.
- **The ground and the sources disagree for 12 places**, where a source names one country and the
  base layer's line puts the place in another. Tel Dan's pin lies 84 m inside GADM's Lebanon and its
  item names Israel. Two chapels of the Armenian Monastic Ensembles of Iran lie inside GADM's
  Nakhchivan, and UNESCO names Iran alone.

## Decision

1. **The countries a place's sources name are read off its kind records a rule admits**
   (`place_named_countries()`, `db/init/09-placement.sql`). They agree when every record that names
   countries names the same ones, and a record that names none disagrees with nothing. A part holds
   no kind record and names none: a serial site's countries are the whole's, never each part's, so
   the Struve Geodetic Arc's ten name no station's country.
2. **A place its coordinate alone places is placed, beside its coordinate, in the nearest leaf of
   each country its sources agree on that its coordinate is not in, within ADR-0207's reach of
   25 km.** This narrows ADR-0225 decision 38: a country a source names places a pinned record
   too, where the sources agree. The leaf is a row of `experience_shape_regions` with the basis
   `source`, written by placement (`place_source_regions()`) and read like every other basis.
   - Victoria Falls is in Zambia's leaf and Zimbabwe's. Kluane / Wrangell-St. Elias is in the Yukon
     and Alaska.
   - Past 25 km nothing is added: the Limes Germanicus' frontier item, pinned in Germany, gains no
     Dutch leaf. A later slice of #2135 asks a curator about such a place.
   - Where the sources disagree, the coordinate alone places the place: Monte San Giorgio stays in
     Lombardia, and the Danube Delta in Romania.
   - This departs from the reference model, which adds a joint inscription's other side only where
     the leaves its ground lies in already hold one of the named countries (its *held* condition,
     `place_places_country_regions()`) and asks a curator otherwise (ruling R2-1). Here the
     coordinate's own country need not be named: Tel Dan, 84 m inside GADM's Lebanon and named
     Israeli by its item, gains Israel's leaf beside Lebanon's, where the model would only ask. The
     issue's rule, the maintainer's ("in every country a source names"; "a curator sets the
     countries"), outranks the model's condition, the session's, as it outranks decision 38.
   - A place whose coordinate lies in a leaf with no country, or in a region and no leaf of it,
     gains nothing, since the country it is already in is not known. Unknown is "cannot judge", never
     "no": the Oil Rocks, in GADM's Caspian Sea, which GADM's point of view gives no country for its
     several holders, gain no Azerbaijani leaf 36 km off; Juno Beach, in France and in no leaf of
     it, gains no Calvados.
3. **A place whose ground lies in no region takes the nearest leaf of each country its sources
   agree on, at any distance**, as decision 38 already said. Malpelo, 355 km out, is in Colombia and
   not in the Panamanian leaf nearer it. Heracleion, under the sea 2 km off Abu Qir, is in Egypt. A
   place whose sources name nothing, or disagree, keeps ADR-0207's nearest leaf within 25 km.
4. **A minority share of an outline or a line is held to the sources.** ADR-0207's floor of 1 % of
   the outline or the line in a leaf stays. Above it, a leaf whose country holds less than the most
   of it places the place only where one of its sources names that country, or where none names any
   country. The country holding the most is always placed. This narrows ADR-0207 decision 1, and
   departs from the reference model, whose only bar on a share of an outline or a line is that floor
   (`ground_share_min()`, 1 %): there Preah Vihear's 14.8 % keeps the temple in Thailand. It is the
   issue's rule applied to a drawn share: the sources decide which side of a border a sliver is on.
   - Preah Vihear's temple leaves Thailand, Yaxchilan Petén and Los Glaciares Chile. The Three
     Countries Bridge leaves Basel-Stadt, which holds 8 % of its line and no source names.
   - Gauḍa stays in Bangladesh, and the Three Countries Bridge in Baden-Württemberg, by 37 % of its
     line: their sources name them.
   - Kourion stays in Akrotiri, which holds 82 % of its outline. The Via Dolorosa, whose sources
     name no country, keeps every share.
   - A leaf with no country is held to nothing and keeps its share.

   A leaf's country is its attribution: placement reads it under the base layer's own point of view,
   GADM's, as the reference model places a release under its own (`concepts.md` § 2.8.8 step 4),
   and the check of decision 7 under the neutral default every reader passes (`neutralPovSql`), the
   same row until the canon brings points of view. A world view whose leaves carry no attribution, a
   custom one, is placed by its ground alone, as before.
5. **A place's country is still read from its placement** (ADR-0232 decision 5). The sources'
   countries are an input to that placement, as ADR-0218 decision 10 has a region a source names.
   ADR-0232 decision 5's chapel on the Iranian bank of the Aras reads Iran because its coordinate
   places it there. That holds "whatever a source's list says" only where the sources do not agree
   on a second country within reach.
6. **A curator's countries will place a point-only place** (#2135's fifth requirement, the
   maintainer's), built by a later slice of #2135. The place's coordinate keeps its leaf only where
   that leaf's country is chosen, and each other chosen country gives its nearest leaf, at any
   distance. Tel Dan's pin is right and only GADM's line puts it in Lebanon, so a curator's *Israel*
   must list it in Israel alone. This narrows decision 38 further, and the model's ruling R2-1 ("a named
   country the ground holds none of is asked, never placed"): both are the session's, the requirement
   the maintainer's.
7. **The catalogue check `placed-in-a-country-no-source-names` lists what placement leaves.** It lists
   an offered place that its own ground or a part's lists in a country none of its records names,
   while some record names one. It names what put the place there: its pin, a share of its outline or
   line, a source's point, the leaf nearest its pin, or a part. The Armenian Monastic Ensembles of Iran are listed in Azerbaijan
   through the Chupan and Darresham chapels.
8. **A place on a line two points of view dispute is not asked about**: Crimea, East Jerusalem,
   Nicosia and Famagusta, and Kosovo. Which country such a line shows is the canon's, under each point
   of view (#786, ADR-0232 decision 5). Until then GADM's reading stands. The check lists such places
   (Visoki Dečani, in Kosovo, whose item names Serbia), and its text says so.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Decision 38 as it stood: a named country places only a record with no ground | Victoria Falls is in Zambia alone. A traveller who stood on the Zimbabwean bank, where most visitors stand, finds it under Zimbabwe nowhere. |
| Every country a source names, at any distance (the issue's words read alone) | The Limes Germanicus' frontier item, pinned in Germany, would take a Dutch leaf chosen by distance, and three Crimean mosques a Russian leaf across the Kerch Strait. Every joint inscription the issue names lies within 1 km. |
| Every country any source names, agreeing or not | The Danube Delta would be in Ukraine, whose part UNESCO never inscribed. Disagreeing sources are a curator's question (#2135's fourth requirement). |
| A share of the outline or the line in a second country, at some threshold | No share separates the measured cases: wrong at 14.8 % and 33 %, right at 6.3 % and 7.5 %. |
| An absolute area or length in a second country | No size separates them: wrong at 3.6 ha and at 1,402 km², right at 1.7 km². |
| Only the countries the sources agree on, for the sliver too | A place whose sources disagree would lose a share one of them names: the Danube Delta's outline would never be in Ukraine, even where it reaches it and its item names it. The measured rule is "a source names it", 24 of 24. |
| The country stored on the place | ADR-0232 decision 5: a place's country is read from its placement, never stored. |

## Consequences

**Positive:**
- A border place whose sources agree is found in both countries' lists: Victoria Falls under Zambia
  and Zimbabwe, Pyrénées - Mont Perdu under France and Spain, Trajan's Bridge under Romania and
  Serbia. A traveller's tick on it asks the side, as ADR-0219 decision 5 asks of the Øresund Bridge.
- On the development catalogue the sliver rule takes away the 10 wrong placements of § Context and
  none of the 14 right ones.
- A place at sea that a source names is placed: Malpelo in Colombia, Heracleion in Egypt.

**Negative / Trade-offs:**
- A place whose sources name a country past 25 km gains nothing here. The Limes Germanicus' item and
  the Crimean mosques wait for a later slice of #2135 to ask a curator.
- A place whose line is wrong stays half wrong until a curator sets its countries: Tel Dan gains
  Israel by its item, 84 m away, and stays in Lebanon by its pin, and the check lists it meanwhile.
- A record's countries move a place only when the place is placed. A run that changes a record's
  countries places the place again (`groundMoved`), but a kind's rule refusing a record does not:
  its countries leave the place at the next placement of the world view.
- Placement reads each source's countries and the leaves' attributions: one more statement per
  placement and a join to `attributions` per outline and line share. The attributions are empty on a
  database whose loader predates them until `npm run db:gadm-attributions` writes them; there, no
  leaf has a country, placement places as before and the check lists nothing, whatever the runs
  write on the records.

## References

- Related ADRs: ADR-0197, ADR-0207, ADR-0218 (decision 10), ADR-0219 (decision 5), ADR-0224
  (decision 5), ADR-0225 (decisions 14 and 38), ADR-0232 (decision 5)
- Related docs: `docs/tech/experiences.md` § Region assignment, `docs/tech/geometry-columns.md`,
  `docs/tech/data-assertions.md`
- Issue: #2135 (queue #2458); the canon's points of view, #786
