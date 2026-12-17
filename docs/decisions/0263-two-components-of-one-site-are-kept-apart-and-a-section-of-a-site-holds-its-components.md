# ADR-0263: Two components of one site are kept apart, and a section of a site holds its components

**Date:** 2026-12-17
**Status:** Accepted
**Built by:** #3120
**Narrows:** [ADR-0259](0259-a-part-statement-toward-a-place-with-parts-is-read-at-any-distance-and-answered-within-10-km.md)
decision 4 (no statement makes two places of one whole part and whole of each other)

---

## Context

ADR-0259 decision 4 keeps any two places that are parts of one whole, at any depth, from becoming
part and whole of each other by a Wikidata statement (`partsOfOneWholeSql`, read by
`statementPairsSql` and by `keptApartSql`, which the drain's answer, the drain's record writer and
the World Heritage list's answer all ask). It was written for Lokrum Island: the island and the old
town are both components of the Old City of Dubrovnik, and Lokrum's P361 toward Q910661, an item
the old town carries, would make the island a part of the old town 1.6 km away.

The rule also refuses a section of a site holding the site's own components. After the first place
pass on the development catalogue with ADR-0260 in place (sync logs 30 to 38, 2026-12-17), the
World Heritage list answered no series question at all:

| Group | Its own tie to the site | The part the rule refused |
|---|---|---|
| Upper Germanic-Rhaetian Limes | a part of Frontiers of the Roman Empire by a Wikidata P361 statement | Watchtowers WP 14/63 to 14/78, a component of the Frontiers, the first of 220 |
| Mozu Kofun Group | a part of Mozu-Furuichi Kofun Group by a statement | Itasuke Kofun, a component of Mozu-Furuichi, the first of 19 |

On the ground the nesting is true. The Upper Germanic-Rhaetian Limes is one section of the
Frontiers, and its watchtowers and forts are its parts; the Mozu cluster is one half of
Mozu-Furuichi, and Itasuke is a mound in it. What tells these from Lokrum is how each place belongs
to the site: Lokrum and the old town each hold the site's World Heritage components record (source
10), while the Limes and the Mozu cluster are parts of their sites by a statement only (source 12).

The narrowed rule was measured read-only on the development catalogue on 2026-12-17, over every
path that asks it:

| Path | Refused under decision 4 | Refused narrowed |
|---|---|---|
| Statement pairs the near-places pass finds | 9 | 1, Lokrum |
| Open stored pairs the drain would answer from a statement | 0 | 0 |
| Pairs the catalogue answered whose record the writer refused | 0 | 0 |
| The World Heritage list's series answers (2 questions over its bar) | 2 of 2, 239 parts | 0 of 2 |

The eight pairs let through are all true on the ground: Silbury Hill and Windmill Hill in Avebury,
Durrington Walls and the Stonehenge Avenue in Stonehenge, St Saviour Church and the synagogue in the
old town of Dubrovnik within 10 km, and Okinoshima and Nakatsu-miya in Munakata Taisha beyond it,
which wait for a curator. Of the 292 latent best-ranked statements between two places of one whole
that the narrowing would stop refusing, 2 are false, both toward Zvartnots and neither reachable
until Zvartnots has a part. The 37 statements the narrowed rule still refuses are all between two
components of one site, a mix of true and false (Lokrum, the Temple of Luxor toward the Theban
Necropolis, Isla San Benedicto toward Isla Clarion 426 km off), so that pairing stays with a
curator. None of the 27 reference cities loses an entry or changes on the next run.

## Decision

*Amended in review before acceptance (#3121): decision 1 first read the direct relations of one whole only, and two allowed statements could still put one component under another through a third place, which the site would then count as visited with it. It now refuses that too.*

**1. Two places are kept apart only when both are components of one site**
(`componentsOfOneSiteSql`, `backend/src/db/placeWholes.ts`): each holds that site's World Heritage
components record, which makes its part relation into the site of reason `component`
(`part_claim_reason()`). No statement makes either a part of the other, whatever the distance and
whatever the site, and none puts one under the other through a third place: a pair is refused
when its whole is, or lies under, a component of a site and its part is, or holds at any depth,
another component of that site. Lokrum Island stays outside the old town; nor does it go under a
chapel that is a statement part of the old town. `statementPairsSql` and `keptApartSql` read it
where they read `partsOfOneWholeSql`, which it replaces.

**2. A place that is a part of a site by a statement or a curator's word alone is a section of it,
and may hold the site's components.** The drain answers such a pair as any statement pair (ADR-0259
decisions 1 and 2), and the World Heritage list answers such a group as any group (ADR-0260): the
Upper Germanic-Rhaetian Limes takes its 220 watchtowers and forts, and the Mozu Kofun Group 19 of its
20 tombs. Each component keeps its record in the site and gains a record in the section, so it is a
part of both. ADR-0259 decision 5 counts it once in each, since the site's walk follows component
edges only and each whole's places are distinct: the Limes reads "of 220", and the Frontiers still
"of 420".

**3. The order clause of ADR-0259 decision 4 narrows with it.** A place whose item states P361
toward a site and toward one of the site's components, both pairs found in one round, is a part of
the component whichever pair the writer takes first. Where the site's pair comes first, it is a
part of the site as well; the other way round the site's pair is refused, since the place already
stands below the site through the component (`ownPartSql`), and is no longer proposed. Either way the
same wholes stand above it. Its card names one whole, the lower id (`wholeOfSql`), and neither whole
counts it, its edges being statements (ADR-0246 decision 3).

**4. No migration.** No refusal is stored: a pair the rule refused was never proposed, and a list
answer it refused left its question open. `PAIRING_RULE_VERSION` goes to 12, so the first drain
pairs the whole catalogue again and proposes the pairs this decision lets through (ADR-0150 decision
5), and the list answers the open questions at the next run's after-step.

## Departures from the target model

The target model (`docs/research/2026-11-28-catalogue-target-model/`) refuses a `part_of` edge only
as a cycle or a fifth step (`part_cycles`) and holds no rule that keeps two places of one whole apart.
ADR-0259 decision 4 departed from it, and this decision narrows that departure to two components of
one site, where the measured statements are wrong too often to write without a curator. A section of
a site holding the site's components is a shape the model holds already: its `part_of` carries a
role, and a component of the site and a member or section of a group are two relations of one place.
ADR-0259 decision 2's departure, a Wikidata part-of answered without a curator within 10 km, stands
as it was.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep decision 4 as it is | The World Heritage list answers no group whose place is itself a section of its site: the Limes and the Mozu Kofun Group wait for a curator to tick 220 and 19 places the list already names |
| Relax the rule only in the list's answer (`writeGroupStatementParts`), keeping the drain on decision 4 | Buys only the two latent Zvartnots refusals, and gives up six true nestings the drain answers within 10 km (Silbury Hill, Durrington Walls, St Saviour among them); the answer would also go on depending on which statement the drain wrote first, as Hetsu-miya's under Munakata Taisha does |
| Drop the rule, keeping only the loop and depth guards as the target model does | Writes Lokrum into the old town, the Temple of Luxor into the Theban Necropolis and Isla San Benedicto into Isla Clarion, 426 km off, without a word from anyone |
| Read only the direct component relations of the two places | Lets two allowed statements put one component under another through a third place (a chapel under the old town, then Lokrum under the chapel), and the site would count the one as visited with the other; the walk above the whole and below the part costs two bounded recursions per pair, read only where a pair is asked |

## Consequences

**Positive:**
- The World Heritage list answers the Upper Germanic-Rhaetian Limes (220 parts) and the Mozu Kofun
  Group (19 parts), the two questions ADR-0260 was measured on that decision 4 held back.
- Six true nestings within 10 km are answered by the drain, and two beyond it wait for a curator.
- Lokrum and every statement between two components of one site stay refused.
- No count doubles: a component held by the site and by a section of it counts once in each.

**Negative / Trade-offs:**
- A wrong Wikidata statement toward a place that is a part of a site by a statement only is written
  without a curator within 10 km. The known case is latent: Zvartnots's item states P527 St
  Hripsime, and Shoghakat's states P361 Zvartnots, both churches in Vagharshapat, and the catalogue's
  Zvartnots stands at the serial property's coordinate, so the 10 km bound does not stop it. It is
  written only once a curator gives Zvartnots a first part, and is taken back from the history.
- A place can stand under a site and a section of it at once, and its card names the site, the lower
  id, rather than the more specific section.
- The first drain after the deploy pairs the whole catalogue again.

## References

- Narrows: ADR-0259 decision 4
- Related ADRs: ADR-0150, ADR-0203, ADR-0246, ADR-0255, ADR-0260
- Related docs: `docs/tech/experiences.md` § What lies within what (*A part a Wikidata statement
  claims*), § Review Queue (*A part statement toward a place with parts, at any distance*, *The
  World Heritage list answers a group itself*), § User visits
- Issues: #3120, #3080, #2458
