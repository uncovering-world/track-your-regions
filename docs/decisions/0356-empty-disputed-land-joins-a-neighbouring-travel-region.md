# ADR-0356: Empty disputed land joins a neighbouring travel region

**Date:** 2026-12-30
**Status:** Accepted — the maintainer's decision of 2026-12-30, confirmed on 2026-12-31
**Narrows:** ADR-0292 decision 3

---

## Context

The political territory set has to keep apart every piece of land that two states call their own: under each point of view a political
territory belongs whole to one country, or to none ([requirements](../vision/political-territory-set.md), requirement 2). ADR-0292
decision 3 also puts every travel region inside one political territory.

Together the two rules make a travel region of every disputed rock. The Senkaku Islands are the example. Japan runs them, China and Taiwan
claim them, nobody lives there, and the catalogue holds no place on them. There are dozens of such pieces of land. The travel canon is the
list a traveller ticks, and almost nobody will ever tick these.

An earlier ruling treated such rocks another way. By O1 of the target model (the maintainer, 2026-11-19;
`docs/research/2026-11-28-catalogue-target-model/concepts.md` § 2.8.7) a claimed islet that is no territory counts for its holder under
every point of view, its card names the claimant, and its land is hatched under the claimant's view.

## Decision

1. **Disputed land that holds no place of the catalogue, and none that is expected, is a political territory and not a travel region.** On
   the political map it stays apart, so each point of view shows it in the right country. In the travel canon it joins a neighbouring travel
   region, which carries a mark that says part of its land is disputed. The Senkaku Islands join the region that holds Okinawa.
2. **Such a region has its country from the rest of its land.** The joined land changes no country, no tick and no count.
3. **When a place appears there, the land becomes a travel region of its own** with the next release of the travel canon, as Crimea is.
4. **O1 holds only for a claim the political territory set has no territory for**: one that is no longer kept up (Olivenza), or land that
   holds no place, and none that is expected, and of which no known source has an outline. For any other disputed land this decision replaces it.
5. Every other travel region lies inside one political territory, as ADR-0292 decision 3 says.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Every disputed piece of land is a travel region | Dozens of empty rocks stand in the list a traveller ticks, and in the "k of N" of a country. |
| Empty disputed land is no political territory either: O1 stays for every claimed rock | It needs a second kind of object and a way of drawing of its own for land nobody goes to. The maintainer was asked with both ways side by side on 2026-12-31 and kept one rule for all disputed land. |
| A dispute makes a travel region only where it is felt on the ground | Nobody can say what is felt, so two people would draw two lists. The maintainer refused it on 2026-12-30. |

## Consequences

**Positive:**
- The political map is right under every point of view, and the list a traveller ticks holds places people go to.
- What decides is a fact the catalogue holds, not a judgement about the dispute.

**Negative / Trade-offs:**
- The travel canon no longer follows the political map exactly. Under China's point of view the region of Okinawa counts in Japan, with
  the Senkaku Islands inside its outline.
- The list depends on the catalogue: a new place can part a region in the next release. That is the change of a region ADR-0219 handles.
- The lists of expected places cover few localities, so "none is expected" often means that nobody has looked there.

**Not decided here:**
- Which neighbour takes land that two states run together or that nobody runs. The rules of the travel canon settle it (#786).
- Land that no state claims, such as Bir Tawil.

## References

- Related ADRs: ADR-0219, ADR-0292, ADR-0350
- Related docs: `docs/vision/political-territory-set.md`, `docs/tech/domain-model.md` § Ubiquitous Language
- Issues: #587, #786, #2985, #3403
