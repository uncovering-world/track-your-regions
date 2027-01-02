# What the political territory set must do

The political territory set says whose land a place is. The project
[travel-regions-extraction](https://github.com/uncovering-world/travel-regions-extraction) makes it, and Track Your Regions reads it. This
page says what the product needs from a release of it. How the set is made is that project's business. The three divisions of the land are
defined in [`domain-model.md`](../tech/domain-model.md) § Ubiquitous Language.

## Requirements

The first release waits for all three.

| # | Requirement | What a person gets | Example | How a release is checked |
|---|---|---|---|---|
| 1 | The political territories together cover all land, and no two of them overlap. | Every place on the map has exactly one answer. | A museum in Tallinn lies in one territory, never in none or in two. | By geometry: no gap and no overlap. |
| 2 | Under every point of view the product supports, each political territory belongs whole to one country, or to none. | A traveller chooses a point of view, and every place then counts in one country. | Crimea is Ukraine's under one view and Russia's under another, whole each time. | For every territory and view: one country or none, and under a claimant's view the claimant. |
| 3 | For every place of the catalogue, and every expected one, the release says correctly whose authorities run it and which states claim it. Where a state claims it, both answers carry their evidence. | The card of a place can say who runs the land and who claims it, and show the source. | East Jerusalem: Israel runs it, Palestine claims it. | The two answers for the land of each place are held against their sources. |

**Every disputed piece of land is a territory**, however small, and whether or not anybody lives there. Otherwise requirement 2 fails under
the claimant's view. One that holds no place does not become a region a traveller ticks
([ADR-0356](../decisions/0356-empty-disputed-land-joins-a-neighbouring-travel-region.md)). A release is checked for a missing one against
the extraction project's register of disputes: each claim there that counts by the rules below has its territory or a stated reason.

There are two exceptions:

- Antarctica is one territory, since a treaty in force sets the claims to it aside.
- Disputed land that holds no place, and none that is expected, and of which no known source has an outline, stays with whoever runs it
  and is marked with its claimants. Nobody draws one for it.

**Who runs a place.** Its authorities are those whose laws in fact apply there and whose police and officials work there, recognised or not.

- The answer is given for the place and may differ inside one territory, as it does in the West Bank. It may then stand beside the
  territories, as an outline of who holds which part.
- An authority that calls its land a state of its own is named: Somaliland, Transnistria.
- An armed group that wants to govern the whole country is not named, and the answer is the country: Yemen, for Sanaa under the Houthis.

**Which states claim it.** A state claims a place if its government officially said, in at least two different years of the last ten, that
the land is its own, or that the land should by right become its own and whoever holds it has no right to keep it. An authority that calls
its land a state of its own counts as a state here.

- The two halves of the second may stand in different statements, and these may be older than ten years. Once both are shown, each of the
  last ten years in which the state upholds either of them counts. To demand the land back as of right says both at once.
- A proposal to settle the dispute by a vote or in court does not take the claim away. Pakistan wants a vote on the Kashmir that India
  runs, and claims it.
- A wish to have the land, support for its people's right to decide and a call on the other side to leave are no claim.
- "Colonial" and "disputed" do not say whose the land is. "Occupied" says only that the other side has no right to it. It counts for a
  state whose own law, official map or statement shows the land as its own, or as what should by right become its own.
- A law or a map counts for the year in which it was issued. A later statement that upholds it counts for its own year.
- Two things end a claim at once. One is an act in force that gives the land up. The other is an official word, without a condition, that the land
  is not the state's own, is the other side's, or that the claim is given up. It has to come from the head of state, the head of government
  or the foreign minister in office, or stand in a text their government or foreign ministry issued. Armenia's prime minister said in 2026
  that it had recognised Karabakh as part of Azerbaijan, so Armenia does not claim it.
- Either ends the claim made before it, not one made later. Only the years after it count then. Spain gave Gibraltar up by a treaty of 1713
  and today demands it back as of right, so it claims it.
- Silence, a map or a school book without the land, and a treaty not yet in force do not end a claim. One that is not repeated lapses by
  itself when fewer than two of the last ten years have it.

**An expected place** is one the survey lists name and the catalogue does not hold yet
([`catalogue-coverage.md`](../tech/catalogue-coverage.md)). The lists cover few localities, so a land without one may simply not have been
looked at.

## When a release is ready

1. Requirements 1 and 2 hold everywhere but in the two exceptions above, and no violation of requirement 3 is known.
2. The way of collecting is reproducible. Two people who start from nothing and follow the same written page, each alone, give the same
   answers to "who runs it" and "who claims it" for the land where the product has places. How many differences are allowed is written down
   before each check. Every difference is traced to its cause, and the page is mended. The lists of territories are not compared: land
   without a place may differ a little.

An error found after a release is mended in the next one. There is one release a year.

## What comes first

- Land with a place, present or expected, is checked with care.
- Other disputed land takes the outline a known source has, however rough, and no work goes into finding a finer one.
- **How exact a border between countries is.** Every place lies in the territory it really stands in. Within about 1 km of a place, present
  or expected, the border follows a source that draws that border itself, and the release names the source. Where no source draws it, the
  release says so and is not held back, as long as the place itself lies right. Elsewhere it may stay rough, even by several kilometres, as
  in the desert between China and Mongolia. When a place appears there, the next release makes the border near it exact.
- A yearly edition costs at most a tenth of one week's limit of model use. When the work will not fit, it stops and the maintainer is asked.

## Later

- How exact a border inside a country and a coast must be ([#3387](https://github.com/uncovering-world/track-your-regions/issues/3387)).
- A reason stated for every border. The first release owes evidence only for who runs a land and who claims it, and the source of a border
  near a place.

## Not needed

- **A territory for a part of a country with entry rules of its own**, such as Tibet or Zanzibar. What was collected about them is material
  for the travel canon.
- **Agreement with one map or dataset.** None is right by itself, and each is a source to check.
- **Regions to tick and counts per country.** They belong to the travel canon.

## The draft contract of the extraction project

That project wrote down its own idea of these needs in
[`consumer-contract.md`](https://github.com/uncovering-world/travel-regions-extraction/blob/main/docs/proposals/consumer-contract.md).
This page replaces it.

| Item | Answer |
|---|---|
| C1. One point, one region | Adopted: requirement 1. |
| C2. One country per region under every perspective | Adopted: requirement 2. |
| C3. Regions per country are read from the set | Refused here: they are counted on the travel canon. |
| C4. Every boundary is explained by a rule | Later, as above. |
| C5. Delivered through the file import of a world view | Changed: delivered as the package its own schema states, which this product loads ([#2979](https://github.com/uncovering-world/track-your-regions/issues/2979)). |
| C6. Not tied to one boundary dataset | Adopted: land that GADM has no unit for takes its outline from another cited source (South Ossetia, the Siachen Glacier). |
| C7. Stable between releases | Adopted: a territory keeps its id from one release to the next, and a change of the list comes with its reason. |
