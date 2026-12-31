# What the base substrate must do

The base substrate is the ground at its finest, cut into base units: one French commune is one of them. Political territories and travel
regions are assembled from it. The words are defined in [`domain-model.md`](../tech/domain-model.md) § Ubiquitous Language, and the
territories have a page of their own, [`political-territory-set.md`](political-territory-set.md).

A traveller never works with base units. The admins put regions together from them in the World View Editor, and the extraction project
builds its two sets on them.

## Requirements

| # | Requirement | What a person gets | Example | How it is checked | Needed for |
|---|---|---|---|---|---|
| 1 | The base units together cover all land, and no two of them overlap. | Every place on land lies in one unit, and so in one territory. | The synagogue of Derbent lies on land, not in the Caspian Sea. | By geometry. | the political territory set |
| 2 | Every political territory and every travel region is made of whole units. Where a border has to run through a unit, the unit is cut there along a cited source. | A region has the border it should have, not the nearest one a provider drew. | Battir lies in the West Bank, though GADM's line leaves it in Israel. | Every unit lies in one territory, and in one region at most. | both sets |
| 3 | A unit names the source of its outline, and no single provider is required. | A border can be corrected from a better source. | The Siachen Glacier, which GADM has no unit for. | No unit is without a source. | both sets |
| 4 | A travel region can be divided into smaller named parts, each whole inside it, where a source has such parts. | A traveller who wants finer marks can make them. | Tuscany and its provinces, Siena among them. | Each part lies in one region and has a name. | the travel canon |
| 5 | A new edition says what became of every part of requirement 4: kept, cut, joined or gone. | A mark made on a part is carried over or asked about, never lost. | Two provinces that become one. | Every part of the old edition has its line. | the second edition of the travel canon |

A traveller may tick such a part, and the visit counts for its region
([ADR-0358](../decisions/0358-a-smaller-part-of-a-travel-region-can-be-ticked-and-the-tick-counts-its-region.md)).
How the parts are offered on the screen is decided with the screens
([#3401](https://github.com/uncovering-world/track-your-regions/issues/3401)).

## Not needed

- **Names of base units in travellers' languages.** Only the parts a traveller can mark need them. A unit has a name an admin can recognise.
- **Regions a traveller puts together.** Nobody but an admin assembles regions.
- **The same fineness everywhere.** A unit is small enough when no region or territory needs it cut.
