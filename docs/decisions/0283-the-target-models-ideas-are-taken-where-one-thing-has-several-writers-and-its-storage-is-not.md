# ADR-0283: The target model's ideas are taken where one thing has several writers, and its storage is not

**Date:** 2026-12-22
**Status:** Accepted — decision 2.3 narrowed by [ADR-0323](0323-a-world-view-whose-regions-changed-is-placed-again-once-its-outlines-stand.md) (a change of the regions places at a later moment than its commit)
**Issue:** queue [#2458](https://github.com/uncovering-world/track-your-regions/issues/2458)
**Built on:** [ADR-0226](0226-the-catalogues-target-model-is-a-reference-map-adopted-area-by-area.md)

---

## Context

ADR-0226 made the target model a reference map, and six area slices took what each needed. Four of them declined the model's core,
statements with versions, each for a reason of its own area: the first two because it would have made a second gate beside the old one,
the third because no requirement asked for it, the fourth because the third had declined it. Nobody judged the model as a whole.

The slices ended storage in the wrong shape: the point tables, the `existence` column, facts in JSON, three tables of visits. What
they left is of one sort, several writers or homes for one thing:

- **The gate.** Whether a run's value is written, kept or put to a curator is decided by separate code for plain fields, periods,
  inscriptions, makers and subject lines. The copies differ: a first value passes for makers and dates and is held for subject lines.
- **The shown value.** Where two sources differ on a name, a picture or a coordinate, the place keeps the one it held first.
  Outlines and lines already work the other way: each source's view is kept, and the shown one is derived by the sources' order.
  One order for every field would be wrong as well. The World Heritage list comes first of the sources, and where it and Wikidata
  place a site more than 250 m apart, its point stands on the site's outline at 69 of 162 places and Wikidata's at 140.
- **Derived rows.** A place's regions and the queue's marks are refreshed by calls a writer has to remember. Two open defects are a
  forgotten or failed call (#2836, #2807).
- **Standing on a day.** Today and a past year are answered by two sets of predicates, so a list of 1995 greys the Pergamon Museum
  for today's closure (#3310). Period tables use different rules for an end with no date.
- **A curator's correction** of a dated fact is an endpoint and an editor of its own for each fact.

The [comparison of 2026-12-22](../research/2026-12-22-the-catalogues-model-against-its-target/README.md) read the defects, the
structure and the cost of both models.

## Decision

1. **The target model's storage is not adopted.** Facts stay in typed tables. There is no table of statements with versions, no
   values typed by a registry, no text dates, no settle over every derived value, and no renaming of the catalogue's tables.
2. **Its ideas are taken for the five things above**, each as a change of its own:
   1. One function decides, for every field, whether a run's value is written, kept or asked about. What differs between fields is
      its argument.
   2. The value shown follows from what each source says, a curator's word first and then an order of the sources. It never follows
      from the order of arrival. The order is the field's own, set by a measurement, and not one order for a source everywhere: a
      source that names a place best may place it worst. A held value stays out of it until a curator accepts it.
   3. What is derived across tables is derived once, at commit, for the places a write marked. What is derived from the row
      itself stays immediate.
   4. One question answers whether a place stands or is listed on a day, today included, and one overlap rule holds for every
      table of periods.
   5. One path carries a curator's correction of a dated fact.
3. **A decision these changes narrow stays in force until the change lands with its own ADR.** The second narrows ADR-0084
   decision 4: a curator still decides where sources differ, and the field's order of sources decides what is shown meanwhile. ADR-0084
   refused a ranking of the sources as the way to choose a place's primary kind. That stands: the order here chooses a value, and
   every kind of a place stays an equal.
4. **Questions and suggestions get one table each when the next one is needed**, not before.
5. **The snapshot stays the reference for these changes and for the canon's side** (its § 2.8, Epic #587). What no change takes from
   it is not owed.
6. **The question is opened again by data.** The first source that states what Wikidata states about the same places is measured:
   how often they differ, and in which fields. If the function of decision 2.1 cannot express a field's rule, or no order of a
   field's sources is right for most of its places, statements are taken for the facts of places.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Adopt the target whole | Estimated at 90 to 124 pull requests of the size the slices had. It would have prevented 15 to 33 of 101 defects and made 6 to 13 likelier; 46 come from rules and outside sources, which no storage answers. No line of the application has run on it, and by its own account a defect in settle blocks every write |
| Adopt its core only: identity, statements, gate and queue | Estimated at 40 to 60 pull requests. Its own plan says that the core cannot be split without two gates side by side, the state the first two slices refused |
| Leave the model as it is | The copies of the gate have already drifted, each new structured fact adds one, and each regional source adds places whose shown value depends on which run came first |
| Keep each record's statements beside today's tables, for contested fields | A second home for the same facts unless its limit is held. Decision 2.2 first uses the views the records already keep |

## Consequences

**Positive:**
- A new fact brings its reading, its rule and its words, and no gate and no editor of its own.
- A new source changes what is shown by its place in the order, whatever day it was loaded.
- A writer cannot leave a place's regions stale by forgetting a call.
- If statements are taken later, that changes the storage and not the rules.

**Negative / Trade-offs:**
- Typed tables remain: a fact of a new shape still needs a table and a writer.
- Deriving at commit moves an error away from the statement that caused it, for the derivations of decision 2.3.
- An order holds for a whole field. Where it is wrong about one place, a curator says so.
- The five changes touch code that works. The report puts the gate at 2 to 4 pull requests and the correction path at 3 to 5; 15 to 20
  for all five is this decision's own rough estimate, with no measurement behind the other three.

## References

- Related ADRs: ADR-0084 (no source owns a place's content), ADR-0225 and ADR-0226 (the target model), ADR-0232 (the shown outline), ADR-0255 (a shape never follows the order it arrived in), ADR-0270 (the gold standard's field table)
- Report: `docs/research/2026-12-22-the-catalogues-model-against-its-target/`
- Issues: #2836, #2807, #3310, #3175
