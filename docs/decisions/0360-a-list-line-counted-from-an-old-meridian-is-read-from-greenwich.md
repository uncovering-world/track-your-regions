# ADR-0360: A list line counted from an old national meridian is read from Greenwich

**Date:** 2027-01-01
**Status:** Accepted

---

## Context

A part of a serial World Heritage site stands where its line of UNESCO's list puts it. The run may choose
among coordinates as sources give them (ADR-0027, ADR-0204, ADR-0283), and never reads one as anything but
what the source wrote.

UNESCO gives 23 rock art shelters of Aldeaquemada in Andalusia (874-105, -106, -108 to -110, -112 to -129)
longitudes of −0.25 to −0.32. The map therefore shows them in the sea off Alicante, 270 km from the village.
The numbers are their distance from the meridian of Madrid, which old Spanish maps counted from. Counted so,
all 23 fall 3 to 7 km from Aldeaquemada, beside the two shelters of the same stretch of the list that are
given from Greenwich (874-107, 874-111).

Wikidata does not help: seven of their items repeat UNESCO's number and the others hold no coordinate.

## Decision

**The World Heritage run reads such a longitude from Greenwich, by a rule over the site's whole list, and
keeps what UNESCO gives beside it.** The rule (`services/sync/oldMeridians.ts`) reads a line again only where
all of this holds:

1. **Off land.** No leaf of the base layer holds the point the list gives.
2. **The neighbours tell where it belongs.** These are the nearest line before it and the nearest after it,
   by the number of the reference, that stand on land and more than 40 km away.
3. **An old meridian puts it there.** Counted from the old national meridian of the country a neighbour stands
   in, east or west, the point falls within 15 km of a neighbour. The country is read from the neighbour's
   ground, never from the one UNESCO names (ADR-0252 decision 2). Where two readings answer, none is taken.
4. **It is a habit of the list.** Three lines of the site or more answer with the same meridian and the same
   direction.

Where one of these fails, the line stays as given.

5. **What is kept.** The record holds the converted coordinate as its own (`reported_location`), and beside it
   the meridian (`reported_meridian`) and the longitude UNESCO gives (`published_longitude`). A curator reads
   both in the Location field of the place's Curate dialog, and on its row in the site's. Once UNESCO mends its number, both are cleared.
6. **No curator is asked.** The move is the run's, as any change of the list's coordinate is. A place a curator
   has put somewhere stays there.
7. **How rough the coordinate is** is still judged on the number as UNESCO gives it: two shelters on one
   number share it after the conversion too. An item that repeats UNESCO's number is no hint of where the
   part stands, and *Where is this component?* leaves it out.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Name the 23 lines | It is a correction by hand in code, and says nothing of the next list. |
| Move the 23 pins by hand | The same, and the reason would be lost with each. |
| Drop the condition *off land* | It reads 61 lines again, 38 of them on land, among them shelters of Cieza in Murcia that are right. |
| Ask a curator about each | The number has one reading, and 23 questions with one answer are work for nobody. |
| Also try a slip of a whole degree | It fits hundreds of lines that are right. |

## Measurement

Over the 6,612 lines with a coordinate on 1,273 sites, on the development database of 2027-01-01, 172 lines
stand off land. The rule reads 23 again, the shelters above, and no other.

| Variant | Lines read again |
|---|---|
| Within 15 km of a neighbour (the rule) | 23 |
| Within 30 km | the same 23 |
| Within 5 km | 22: Tabla de Pochico (874-109) is missed |
| Within 50 km | the same 23, but 17 fit both directions |
| Without *off land*, 15 km | 61 |

The table of meridians holds the eleven the EPSG register names for a country with one.

## Consequences

**Positive:**
- The shelters stand by their village from the next run on, and 22 of the 23 are listed in Andalusia. Tabla de
  Pochico (874-109) falls just over the border, in Castile-La Mancha: UNESCO's latitude for it is 7 km north of
  the village, and the rule mends the longitude alone.
- A list with the same habit is read right without anybody noticing it first.

**Negative / Trade-offs:**
- The rule rests on one true case. Its conditions are strict for that reason.
- A line with the same mistake whose wrong point falls on land is not found. La Alamedilla (874-103), given
  at −4.0013, may be one.
- The run asks the base layer about every site of four lines or more, 26 seconds over the whole list.
- With no base layer in place no point stands on land, so nothing is read again, and a shelter goes back to
  the sea until the next run with one.

## References

- Related ADRs: ADR-0027, ADR-0204, ADR-0244, ADR-0252 decision 2, ADR-0283
