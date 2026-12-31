# ADR-0359: A site stays while the map object that once showed it is still a ruin

**Date:** 2026-12-31
**Status:** Accepted

---

## Context

[ADR-0179](0179-archaeologys-sites-admit-by-the-frame-and-its-surroundings-tier-asks-the-map-for-a-ruin.md)
decision 3 lets a site into Archaeology's surroundings tier only where OpenStreetMap shows it: an object
that carries the site's item and is mapped as a ruin or a dig.
[ADR-0185](0185-archaeology-reads-a-world-heritage-listing-as-a-mark-and-as-the-map.md) and
[ADR-0188](0188-a-ruin-mapped-near-a-site-under-its-name-shows-the-site.md) let a World Heritage listing or
a ruin under the site's name stand in. In the world tier the map decides too, for a city Wikidata calls a
settlement and for a site only the map had named (ADR-0060).

Each run asks this anew, by the link to the item. One correct edit by a mapper therefore removes a real
place. Sulci in Sardinia (Q1782566) was shown by way/320330687, named *Sulki*. On 28 December 2026 the way
was corrected to *Necropoli Is Pirixeddus*, which it is, and lost its link to the city. The next run
refused Sulci as `no-ruin`. Its ruins are still there, and the way is still
`historic=archaeological_site`.

Measured on the development database on 2026-12-31:

- The surroundings tier held 1,153 sites. With Sulci, 1,123 of the 1,154 have a stored object. The rule
  reads 1,104 of those objects as a ruin or a dig, and 19 are towns.
- 98 held sites are in by the map's word alone, with no class of a site on Wikidata: 95 in the world
  tier and 3 in the surroundings tier. One more has no stored object.

  ```sql
  WITH h AS (
    SELECT coalesce(m.tier, 'world') AS tier, m.type, m.admission, e.metadata->'osm' AS osm, m.admission_evidence AS ev
      FROM source_records m JOIN experiences e ON e.id = m.experience_id
     WHERE m.source_id = 5 AND m.kind_id IS NOT NULL)
  SELECT tier, osm->>'verdict' AS verdict, count(*) FROM h
   WHERE type = 'site' AND admission = 'admitted' AND ev ? 'names' GROUP BY 1, 2;
  ```

## Decision

**A site Archaeology holds stays while the same OpenStreetMap object that once showed it is still a ruin
or a dig, whatever its name or its item is now.**

1. **Which object.** The one the place's note names (`metadata.osm.object`) where it was read as a ruin,
   or else the ruin under the site's name that its admission recorded (`admission_evidence.element`,
   ADR-0188). It is looked up by its id. "Still a ruin or a dig" is the kind's own reading of a tag
   (`ruinTagOf`), so a deleted object, one that is only a town now, or one tagged as not in ruins keeps
   nothing.
2. **Which sites.** The sites the source holds, in both tiers, and the sites a run refused as `no-ruin`
   where no curator has had their word: that refusal was the map's loss, so such a site counts as held
   for this. It returns if it clears the bars a held site stays at. Where only a reading the run could not
   make would keep it, it waits outside. A site that was never let in is asked as before.
3. **Asked last.** Its own objects, a World Heritage listing and a ruin under its name come first, and
   each keeps its own reason. World-tier sites the rule passes with nothing on the map are untouched.
4. **The rule itself says what a ruin undoes.** It runs again with the kept object beside the site's own,
   whatever it had refused the site for. A ruin outweighs a town beside it (Volubilis) and a lake or a
   desert Wikidata also calls the site, as it did while the object carried the item. A refusal no ruin
   undoes stands with its own reason: a part of a place the kind holds, or an item Wikidata now types as
   something else.
5. **A held site the map alone had named** has no class for the rule to start from. Once the link is gone
   the run refuses it as `no-class`, before the map is read. While its kept object is still a ruin it is
   judged as a site the map names instead (`osmNamedVerdict`), under all of that rule's vetoes. It is
   measured against the bars and does not set them. Once refused `no-class`, such a site does not return.
6. **It draws nothing.** The object may be a part of the site or another place, so its outline is not the
   site's: the old outline goes, and the marker stands at the site's own coordinate. The note keeps the
   object for the next run. It is not counted among the map's answers either, so a silent mirror still
   stops the run (`OSM_ANSWER_FLOOR`).
7. **What a curator reads.** The reason keeps the frame's code and adds `keptObject`, the object's name
   now, and `element`; where the frame says nothing the code is `osm-site`. The place's card says that the
   ruin is still mapped, no longer links to the place, and what the map calls it.
8. **With no OpenStreetMap layer in place** the object cannot be looked up. A held site keeps its standing
   (ADR-0175 decision 6) and what is remembered of its object, and a refused one does not return.

This narrows ADR-0179 decision 3 for the sites already held.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Any ruin or dig within 500 m of the point | 639 of the 1,154 sites have one beside their stored object, and it may be another monument: the Capitolium di Cosa stands 41 m from Cosa's point. It would keep a site by its neighbour. |
| Count `historic=monument` under the site's name (ADR-0188) | It mends Sulci by luck and no other known case, and lets in monuments that are no ruin. |
| Do nothing, and wait for a mapper to link the site again | The correction was right, so nobody has a reason to undo it. 1,104 sites hang on one link each. |
| Keep the site and go on drawing the object's outline | The outline is the necropolis, not the city. The map would say something false about both. |
| Let a refused `no-class` site return as well | With no class of a site and no object that names it, nothing says the item is a site; only a tag of its own does (ADR-0060). |

## Measurement

A pass of the place kinds on a copy of the development database of 2026-12-31, whose last runs were the same
day's, changed one site: Sulci came back, by way/320330687. Nothing else entered, left or moved, on the
survey lists, the lists of tops and the gold standard or beside them (`/lists-compare`). On that day no
other held site had lost its link.

So the rule was also tried where links are lost: on the same copy, the item, the Wikipedia link and the
name were taken off the map objects of 109 other held sites, from both tiers and every way in. All 109
stayed. 38 stayed by their kept object alone, 14 of the 16 world-tier sites only the map had named among
them. The rest stayed by their class, their World Heritage listing, a ruin under their name, or another
object or link that still names them.

## Consequences

**Positive:**
- A mapper's correct edit no longer removes a real place. Sulci returns by the rule at the next run.
- No migration and no new column: the object was already stored.

**Negative / Trade-offs:**
- An object that is deleted and drawn anew has another id, and its site leaves as before. How often this
  happens has not been measured.
- An object that now carries another place's item still keeps the site.
- With the outline gone the marker stands at the source's coordinate, which can be rough. Sulci's is given
  to one arcminute on Wikidata and falls in the water beside the town.
- The vetoes read a list of classes, and no list is whole. `OSM_ONLY_NOT_A_PLACE` names a massacre and no
  battle, so a held item Wikidata comes to type as a battle stays while its object is a dig, as it does
  today while the object still links to it.
- A world-tier site that passes by its class with nothing on the map has its note rewritten by the run,
  and the object is forgotten. If it later falls to the surroundings tier, nothing keeps it.

## References

- Related ADRs: ADR-0060, ADR-0175 decision 6, ADR-0179, ADR-0185, ADR-0188
- Related docs: `docs/tech/experiences.md` § Archaeology, `docs/tech/filling-a-kind.md` § 11
- PR / issue: #3891, #3876
