# ADR-0236: A refused record keeps its outline or its line while another kind admits its place

**Date:** 2026-12-03
**Status:** Accepted
**Issue:** [#2759](https://github.com/uncovering-world/track-your-regions/issues/2759), queue #2458
**Built by:** #2759
**Narrows:** [ADR-0235](0235-a-place-waiting-for-a-curator-takes-its-outline-and-line-from-the-layer.md)
decision 2 (a refused record takes no outline or line), and with it
[ADR-0212](0212-the-openstreetmap-layer-keeps-whole-the-objects-of-a-bridges-item-and-its-line-places-it.md)
decision 3 (a place its kind no longer offers keeps no line of the source's)

---

## Context

A place holds its ground from its records' views: each source's outline and line is a row of
`record_geometries` on that source's record, and the place shows one of them by its source's rank
(ADR-0232 decision 2, `shown_view()`). ADR-0235 decision 2 says a refused record, by its kind's
rule or by a curator's no, takes none, and loses the one it held on the next read. Its decision
5 already holds that an outline is a claim about the ground, not about admission, for a record
that waits for a curator.

Migration 286 cleared every outline and line, and the runs filled them again. The Archaeology run
writes an outline only through its item writer (`processSite`), which handles the sites it
admits, so after run 1163 on the development catalogue 12 places lost the outline their
Archaeology record held while it was admitted. Each is refused in Archaeology and admitted in
another kind (#2759):

| Place | Archaeology's refusal | Admitted in |
|---|---|---|
| Temple of Peace, Rome | below the world bars | Places of worship |
| Temple of Baalshamin, Palmyra | part of a whole | Places of worship |
| Temple of Vespasian and Titus, Rome | below the world bars | Places of worship |
| Temple of Venus Genetrix, Rome | below the world bars | Places of worship |
| Pons Cestius, Rome | below the world bars | Bridges & engineering marvels |
| Aqua Virgo, Rome | below the world bars | Bridges & engineering marvels |
| Colossus of Nero, Rome | below the world bars | Public art, waiting |
| Abbey of Saint Bertin, Saint-Omer | below the surroundings cut | Places of worship, waiting |
| Menelaion, Sparta | below the surroundings cut | Places of worship, waiting |
| Cetho, Java | below the surroundings cut | Places of worship, waiting |
| Minar of Firuzabad | part of a whole | Places of worship, waiting |
| Pentre Ifan, Pembrokeshire | below the surroundings cut | Monuments & memorials, waiting |

The Temple of Peace is the case. Its ruin is relation 1841167 in OpenStreetMap, about 0.46 ha,
tagged `historic=archaeological_site` and carrying the temple's item. A traveller in the
Imperial Fora stands on the same ground whether Archaeology lists the temple or Places of worship
does, and the place a visitor opens in Places of worship shows a pin where an area was.

Measured on the development catalogue on 2026-12-03, read-only:

- **Archaeology** refuses 332 records. 29 of them are on a place another kind admits: 20 offered
  there, 9 waiting for a curator. 4 of the 332 hold an outline, 3 of those on a place no other
  kind admits. 20 of the 29 have an area in the layer that carries their item and a ruin or
  protected-area tag, the 12 above among them.
- **Squares & streets** refuses 31 records, 2 of them on a place Archaeology admits, waiting (the
  National Museum of China, the Roman Agora of Athens). Neither holds an outline.
- **Bridges & engineering marvels** refuses 429 records, 2 of them on a place another kind admits
  (the Canal du Midi in World Heritage Sites, Nyhavn in Squares & streets). Neither holds a line.

## Decision

**A record its kind refuses keeps the outline or line read for it while another kind admits its
place, passed by a curator or still waiting for one. Once no kind admits the place, it holds
none.**

1. The test is one predicate, `refusedKeepsGroundSql` (`db/membership.ts`): the record is in a
   kind that refuses it, and another record of the place is admitted in its kind
   (`membershipAdmittedInKindSql`, passed or waiting, as ADR-0235 decision 1 reads). A
   refused record that does not pass it takes none and loses the one it holds on the next read,
   as ADR-0235 decision 2 says; a view a place shows under a curator's claim is kept and marked
   missing as before (ADR-0146 decision 4).
2. **The layer reads no refused record and keeps none of its objects whole.** A refused square's
   or World Heritage site's outline and a refused bridge's line that pass the test are left as
   they were last read: the layer's writers leave them out of the records they decide
   (`writeSiteOutlines`, `writeLines`). The layer does not grow.
3. **Archaeology writes the outline it read for each refused site it judged.** The site door
   reads every candidate's objects before the rule and the bars judge it, so a refused site's
   area is already read. Once the items are written, the run writes that area (`siteExtent`'s
   choice) on the record of each refused site whose place passes the test, and takes the outline
   away from a judged refused site the map draws no area for and from every refused record whose
   place does not pass it (`archaeology/refusedOutlines.ts`). A refused record the run did not
   judge keeps the outline last read while the test holds. A record the run admits again is the
   item writer's, though the sweep has not restored it yet.
4. A place whose shown outline or line changed is placed again, as an admitted record's is
   (ADR-0207).

This narrows ADR-0235 decision 2 ("A refused record … takes none") to a record whose place no
other kind admits, and ADR-0212 decision 3 with it. The rest of ADR-0235 stands.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep ADR-0235 decision 2 as written | The Temple of Peace and eleven other places a visitor sees, or a curator judges, through another kind show a pin where their ground is an area. An outline describes the ground, and the record that read it refused the place for its fame or for being part of a whole, not for its shape. |
| Write a refused site's outline whatever the other kinds say (#2759's first proposal) | 303 of Archaeology's 332 refused records are on a place no other kind admits, which no visitor sees. Their outlines would place them by area for nobody, and the layer's records would follow another rule than Archaeology's. One rule for every kind is easier to state and to check. |
| Count only a place another kind offers, not one waiting there | Six of the twelve places wait for a curator in their other kind. The curator who judges the Colossus of Nero in Public art should see the ruin's area on the card, which is what ADR-0235 decision 1 reads a waiting record's view for. |
| Read a refused record from the layer like an admitted one | Its objects would be kept whole for a record no kind of its own offers: the layer grows for nothing, the reason ADR-0235 gave for leaving refused records out. |
| Read a refused record from the layer only where its objects are already whole for another rule | Whether a refused record gets an outline would then depend on another rule's cut. Nyhavn's seven ways, whole for its square, would give its refused canal record a line of quay streets. That is hard to state and to predict. |

## Consequences

**Positive:**

- The 12 places of #2759 get their outline back at the next Archaeology run, as do the other
  refused sites another kind admits where the map draws an area: about 20 of the 29.
- A square, a site or a bridge refused after its outline or line was read keeps it while another
  kind shows or judges the place, so a refusal in one kind does not change what the place is on
  the ground in another.

**Negative / Trade-offs:**

- A refused square's, site's or bridge's view kept by the layer is never read again while the
  record stays refused. It goes stale if the map changes, and its `read_at` says from when. No
  such view exists on the development catalogue today.
- A refused Archaeology record's outline outlives the other kind's admission until the next
  Archaeology run, which is when it is next decided. The layer's records are decided at the next
  build.
- A place of worship that Archaeology refuses as in use today shows the area a mapper tagged as an
  archaeological site on the building carrying its item: the Dome of the Rock's 0.2 ha footprint,
  the Lingaraja Temple's 2.2 ha precinct. That is the building or the precinct a traveller visits,
  but it was drawn for its archaeology.

## References

- Related ADRs: ADR-0235 (decision 2 narrowed), ADR-0232 decision 2, ADR-0233, ADR-0212,
  ADR-0146 decision 4, ADR-0207, ADR-0059 decision 3
- Related docs: `docs/tech/experiences.md` (**A refused record keeps its outline while another
  kind admits its place**), `docs/tech/dumps.md` § The OpenStreetMap layer
- Issue: #2759 and the widening of its scope on 2026-12-03, queue #2458
