# ADR-0312: A place's address is one line, shown as the order of its sources gives it

**Date:** 2026-12-24
**Status:** Accepted
**Issue:** [#3462](https://github.com/uncovering-world/track-your-regions/issues/3462), the first slice of [#1193](https://github.com/uncovering-world/track-your-regions/issues/1193)
**Extends:** [ADR-0287](0287-a-places-shown-value-follows-the-fields-order-of-sources-over-accepted-views.md) with a sixth field
**Built on:** [ADR-0309](0309-a-markers-address-is-read-by-the-layers-build-from-the-house-it-hangs-on.md)

---

## Context

A place has a pin and no address. In the list of Famous people's places by the person, Franz Schubert has six places in Vienna, and two of
them read "Worked here". The street tells them apart, and it is what a visitor looks for on the ground.

ADR-0309 has every build of the OpenStreetMap layer read the address each listed person's marker hangs at, in parts: the street, the house
number, the house's name. The parts are in the workbench and no reader sees them. Wikidata holds a street address (P6375) for many museums
and monuments, which #1193 brings later, and the two may differ: the Hermitage is at 34 on the map and at 38 in Wikidata.

## Decision

1. **An address is one line as a person says it**, without the town, the country or a date: "Volkonsky House, Moyka Embankment 12". The
   town is the region the list is of. The number stands before the street where the country writes it so: "94 Piccadilly", "34 rue du
   Faubourg Poissonnière".
2. **It is kept as it is written there, and in English beside it where the source has that.** The interface shows the English line where there is
   one: a visitor to Tbilisi reads "Elene Akhvlediani Street" and not "ელენე ახვლედიანის ქუჩა".
3. **Each record keeps the addresses read for it** (`record_addresses`), one per origin, Wikidata or OpenStreetMap, with the object it was
   read from. A house museum's record may have both. An address worked out from the map never waits at the gate: it
   follows from a position already accepted, and the number is left out where the map leaves a doubt (ADR-0309). So it is accepted as it
   comes (ADR-0287 decision 2). Wikidata's is a statement anyone may edit and follows from no position: whether it waits is for its reader
   to decide (#1193).
4. **The shown address is derived** by the first of these that gives one: a curator's own, Wikidata's, OpenStreetMap's, the older record's.
   Only the records that count towards the other shown values count (ADR-0287 decision 3). A place whose records count and give no address
   shows none. So does a place that holds records and none of them in a kind, unless a line of its site's list that counts gives one: a
   part of a site that a marker was joined to has no address of its own once the join is undone. A place keeps the address it shows where
   it holds a record in a kind and none that counts, as with the other fields. It keeps it too where it holds no record whatever: a join
   has emptied it, and undoing the join brings its records back.
5. **The derivation is a function beside the one of the five fields**, `settle_shown_addresses()`, and not a sixth column through it. The
   address has none of what makes that one long: no choice, no held reading, no outline. The records of one Wikidata item read one thing
   (ADR-0085), so the reader of Wikidata's address writes it on every record of the item, and the function needs no rule for it.
6. **Which kinds get an address stays with #1193**, which leaves World Heritage sites without one. This decision gives one to Famous people's
   places.
7. **An address shown from OpenStreetMap carries the map's credit** on the surface it is shown on (ADR-0059).

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Read the workbench's parts when the list is read | The catalogue's readers would depend on a build's working table, and no other source or curator could give an address |
| Keep the parts (street, number, house) on the place | Wikidata gives one line, and no reader asks for a part |
| A sixth column through `shown_reading()` | About ten places of one function change for rules the address does not have |
| Two readings, reported and accepted | No writer holds an address back, so the two would always be equal. A reader whose address may wait has this decision to change |
| Make the English line from the local one | A transliterated street is a name nobody uses |

## Consequences

**Positive:**
- Rows that read alike are told apart by what a visitor can find on the ground.
- A second source of addresses adds its rows, and nothing in the readers changes.

**Negative / Trade-offs:**
- A run writes the address, so a street renamed on the map reaches the place with the next run and not with the layer's build.
- The address is worked out from where the marker stands, so a place a curator moves keeps the old one until it is corrected. No place of
  this source has a moved pin on 2026-12-24.
- Two sources that disagree are not yet asked of a curator (#1193).

## References

- Related ADRs: ADR-0059 (the map's credit), ADR-0287 (shown values), ADR-0309 (the marker's address)
- Issues: #1193, #3462
