# ADR-0292: The land is divided three ways, and each division has one name

**Date:** 2026-12-22
**Status:** Accepted — the maintainer's decision of 2026-12-22; decision 3 narrowed by [ADR-0356](0356-empty-disputed-land-joins-a-neighbouring-travel-region.md) and [ADR-0361](0361-countries-and-counted-regions-are-read-from-one-release-assembled-of-both-sets.md)
**Issue:** [#3395](https://github.com/uncovering-world/track-your-regions/issues/3395), a slice of [#587](https://github.com/uncovering-world/track-your-regions/issues/587)

---

## Context

The project [travel-regions-extraction](https://github.com/uncovering-world/travel-regions-extraction) divides the world for this product
in two stages. Stage 1 separates land that no country's border may cut, so that a map can be drawn under any country's point of view.
Stage 2, which has not started, divides the result into the regions people travel to. Under both lies the ground itself: the units of the
boundary providers and the outlines added to them.

The word "canon" came to name the first two at once, and a third thing besides:

- **The list a traveller ticks.** The maintainer decided on 2026-11-16 (#2579) that visits are counted on one layer of regions, the canon
  (ADR-0219 decision 3).
- **The output of stage 1.** #587, #2979 and #2984 loaded that package as "a canon release" and then moved travellers' ticks onto it. The
  release candidate of 2026-12-22 has 329 pieces, and Italy is one of them. The counted regions of today are 3,594, 20 of them in Italy.
  Published as written, those slices would have turned a tick on Toscana into a tick on Italy, and left "3 of 17 regions of Spain" with
  nothing to count, since the package does not divide Spain into its regions.
- **A list of famous places.** The lists a kind's rule is checked against are called canons in ADR-0175 and in the documents of the kinds.
  One source of theirs has the slug `travel-canon`.

## Decision

1. **Each division has one name for the whole and one for the piece.**

   | The question it answers | The whole | The piece | Example of a piece |
   |---|---|---|---|
   | What is the map assembled from? | base substrate | base unit | one French commune |
   | Whose land is it? | political territory set | political territory | Greenland, Kosovo, Italy |
   | Where do people travel? | travel canon | travel region | Tuscany |

   In Russian: базовая подложка and базовый участок, политическая разбивка and политическая территория, travel-канон and travel-регион.
   The definitions are in `docs/tech/domain-model.md` § Ubiquitous Language. "Canon" alone names nothing.
2. **Visits are counted on the travel canon and never on political territories.** Until the travel canon exists, a world view's leaves are
   counted, as ADR-0219 decision 3 says. A release of the political territory set can go live before the travel canon does. It brings
   countries and points of view, and moves no tick.
3. **A country is read from the political territory set.** It is an attribution of a political territory under a point of view. A travel
   region lies in one political territory and has its country from it.
4. **A separate political territory does not mean a separate country.** The definition says so wherever it is given.
5. **A list of famous places is a calibration list.**
6. **Accepted ADRs and dated reports keep their text**, and are read by this table:

   | Where | "Canon" means |
   |---|---|
   | ADR-0219, ADR-0224, ADR-0225: the counting layer, a region drawn by hand "placed on the canon" | the travel canon, and until it exists the leaves that stand for it |
   | ADR-0219 and ADR-0225 decision 36: the country of a visit "read from the canon" | the political territory set |
   | ADR-0232 decision 5, ADR-0252: the canon's points of view, a canon region's country | the political territory set |
   | ADR-0254 decision 6: a line report "for the canon" | the extraction project, for both of its sets |
   | The target model (`docs/research/2026-11-28-catalogue-target-model/`) § 2.8 | a release of either set: a region of its stage 1 is a political territory, a region of its stage 2 a travel region; "the canon's view" is the neutral view |
   | ADR-0175 and the reports on the kinds | a calibration list |

7. **A name taken from the target model is changed when it is adopted.** A table or a column there called `canon_…` is named here by what
   it holds. "Brick" stays the code's word for a base unit once every cut is made. "Base layer" keeps its meaning: a world view
   imported from a provider's units (`source_type = 'base_layer'`).

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| "Political layer" for the second division | It describes nothing: a layer of what? The maintainer rejected it. |
| "Territories" alone | The plain word is used for every kind of land, so without context it does not say which division is meant. |
| "Mosaic" and "brick", or other one-word images | A picture has to be explained before it names anything, and mosaics are works in this catalogue. |
| "Least common geographic units", Chrisman's term for the zones that are "the intersection set of all the classes" (Auto-Carto 2) | It is the academic name of the idea behind the second division, and too long to say. |
| Keep "canon" for all of it, and add "stage 1" or "stage 2" | That is how the two were confused. |

## Consequences

**Positive:**
- An issue that says "travel canon" can no longer be built with the package of political territories.
- The political territory set can be adopted on its own, for countries and points of view, without waiting for the travel canon.

**Negative / Trade-offs:**
- Older ADRs, closed issues and comments still say "canon". They have to be read by the table above.
- "Political territory" can sound like a recognition of statehood, so decision 4 has to be repeated wherever a reader meets the term.

**Not decided here:**
- What a reader sees who has chosen no point of view. On 2026-11-19 (#771) a neutral view was to come from the canon, and the reader's view
  was to be suggested from their country. The political territory set names no country of its own for a disputed territory, so the answer is
  this product's, and #2983 holds it: for now the territory reads neutral and counts for no country until the reader chooses a view.
- The names of files and fields in the extraction project's package. They are that project's. Its D088 renamed `canon.json`, which the target model reads, to
  `political_territory_set.json`; the content is the same.
- Where that project's own rules mix the two sets, seven places in all. They are its open question Q024.

## References

- Related ADRs: ADR-0175, ADR-0219, ADR-0224, ADR-0225, ADR-0226, ADR-0232, ADR-0252, ADR-0254
- Related docs: `docs/tech/domain-model.md` § Ubiquitous Language
- The extraction project adopted the same names in its decision D087 and defines them in R068 of its spec.
- Issues: #587, #771, #786, #2579, #2979, #2983, #2984, #3395
