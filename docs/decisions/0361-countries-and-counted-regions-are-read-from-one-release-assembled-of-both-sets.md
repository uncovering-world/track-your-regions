# ADR-0361: Countries and counted regions are read from one release, assembled of both sets

**Date:** 2027-01-02
**Status:** Accepted
**Narrows:** ADR-0292 decision 3, until the travel canon's first release; ADR-0252 decision 3 and ADR-0232 decision 5 (a place's country is
read from the political territories its ground lies in, not from its counted region)
**Issue:** [#3402](https://github.com/uncovering-world/track-your-regions/issues/3402), a slice of [#587](https://github.com/uncovering-world/track-your-regions/issues/587)

---

## Context

A traveller ticks regions, and every region and place is shown with a country. The countries come from the political territory set, and the
regions will come from the travel canon (ADR-0292). The two are published apart: the political territory set first, the travel canon much
later. The target model (`docs/research/2026-11-28-catalogue-target-model/concepts.md` § 2.8.3, § 2.8.10) was written for one release that
holds both as two levels of one tree, and nothing said how the product reads two.

Two facts bound the answer:

- **The tree is broken already.** By ADR-0356 the Senkaku Islands join the travel region that holds Okinawa, and stay a political territory
  of their own. So the region under a point on the map does not always say whose land the point is.
- **Today's regions are cut by the political territories.** Until the travel canon exists, people tick the first-level units of GADM. In
  the draft of 2027-01-02, 45 of the 314 territories hold no such unit whole, and none of the 45 is an ISO 3166-1 entry. Of them, 14
  hold places of the catalogue: East Jerusalem 51, Northern Cyprus 13, the others one or two each. South Ossetia alone takes ground of
  four of Georgia's units.

## Decision

1. **There is one live release, and it is assembled.** Each publication puts it together from one edition of each part and states which
   editions these are. No reader chooses between two sets.
2. **The release says two things of every piece of land: its political territory and its counted region.** They are held side by side, and
   neither is derived from the other.
3. **What each part comes from, by period:**

   | Period | Countries | Counted regions | Smaller parts of a region (ADR-0358) |
   |---|---|---|---|
   | Today | the provider's own codes | the provider's first-level units, or its country unit where it has none | the provider's units one level below |
   | From the first release of the political territory set | the political territory set | the same units, with the same ids | the same |
   | From the first release of the travel canon | the political territory set | the travel canon | those the travel canon's package states; none where it states none |

   The release is provisional in the first two periods, and the travel canon's first release replaces it.
4. **The country of a place is that of the political territory its ground lies in. The country of a counted region is that of the territory
   that holds most of its land**, each under the reader's point of view. The Western Wall has its country from East Jerusalem, although the
   unit it is counted in is GADM's West Bank. A place whose line or outline lies in several territories has the country of each, by the same
   shares that place it in several regions: the Øresund Bridge is in Denmark and in Sweden. The territory is found by the place's own ground
   and by nothing else, so no source's country is read, as ADR-0252 decisions 1 and 2 say. Where a region of the travel canon has joined
   disputed land, ADR-0356 decision 2 says the same.
5. **Until the travel canon, no unit is cut.** A unit that several territories share stays one counted region, and a territory with no unit
   of its own is none. "Ceuta y Melilla" stays one region to tick. Publication lists every such unit by name for the admin.
6. **Editions of different years may be assembled.** A new edition of either set is assembled with the live edition of the other, and the
   two are compared on the ground. A travel region that lies in two territories, and not because it joined land under ADR-0356, stops the
   publication and is named. The previous release stays live until one of the packages is corrected.
7. **A new edition of the political territory set moves no tick, and closes a counted region in one case only**: where it states that the
   territory holding the region was replaced in the world, as Artsakh was. ADR-0219 decision 6 then holds: the region is closed with its
   ticks, and a new one opens on the same ground. Any other territory added or dropped changes only whose land is read: if Hatay leaves the
   set in 2028, its regions and the ticks on them stay. The step from the provider's codes to the first release therefore reads "continues"
   for every region, Crimea's among them, since our source changed and not the world. The outline of a counted region is changed only by an
   edition of the travel canon, and ADR-0219 decision 6 says what becomes of its ticks.
8. **The first release of each set speaks for every day before it.** A trip to Crimea in 2013 is read under the countries of the release, as
   it is read under today's codes now. Later releases speak from their own date, and an edition made for the past may speak for its years.
9. **A traveller is told when their own count falls through no act of theirs**, with the country and the reason in words, as ADR-0219
   decision 6 asks. A change of "N" alone is not announced.

What the travel canon's package has to state for this:

- the edition of the political territory set it was drawn on;
- a stable id for each region, and the units or outlines it is made of;
- the disputed territories a region joined, by their ids;
- the smaller parts, each whole in one region;
- for each region of the previous edition, what became of it, and whether it continues or is replaced.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Two live releases side by side | One day would have two answers. Every reader of the live release would have to name the set it means: placement, the map, counts, trips, names and views all ask. A place could then be read in territories of one year and regions of another with nothing to notice it. |
| One tree: a counted region hangs under its territory, and the country is read through it | ADR-0356 already has a region with land of two territories. The Old City of Jerusalem would take its country from the West Bank under every point of view, which requirement 2 of the political territory set forbids. |
| A place has its country from its counted region, as ADR-0252 decision 3 has it | East Jerusalem's 51 places would read the country of the West Bank, and the Roki Tunnel Georgia's, under every point of view. The set of territories would be right and the places wrong. |
| Cut today's units where a territory crosses them | It makes new regions that last only until the travel canon. A tick on "Ceuta y Melilla" would have to be asked about, since nothing says which of the two it was, and asked about again when the travel canon comes. |
| Refuse editions of different years | The political territory set comes out every year. Each time, the right countries would wait for a new travel canon that usually changes nothing. |

## Consequences

**Positive:**
- The first release of the political territory set brings right countries and asks no traveller anything.
- Each reader asks one question, "which release speaks on this day", as the model has it.

**Negative / Trade-offs:**
- Until the travel canon, a place and the region it is counted in may show different countries, as the Western Wall and the West Bank can.
- Until then South Ossetia, Ceuta and the other territories without a unit of their own cannot be ticked as regions of their own.
- A crossing in a later year holds back a whole publication until it is corrected.

**What it replaces in the target model**, for the code built to it:
- § 2.8.3: that a release comes from one package, that a region of stage 2 has its country through its cell of stage 1, and that a brick
  names one region only. It names its territory as well.
- § 2.8.10: that a mirror takes one provider's edition, and that the first release of any kind withdraws it. The release of the second
  period is a mirror whose countries come from the political territory set.

## References

- Related ADRs: ADR-0219, ADR-0252, ADR-0292, ADR-0356, ADR-0358
- Related docs: `docs/vision/political-territory-set.md`, `docs/vision/base-substrate.md`, `docs/tech/domain-model.md` § Ubiquitous Language
- Issues: #587, #3402, #2978, #2979, #3399, #3400, #2984
