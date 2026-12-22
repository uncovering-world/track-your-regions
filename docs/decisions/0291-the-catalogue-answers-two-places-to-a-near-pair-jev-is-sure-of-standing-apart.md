# ADR-0291: The catalogue answers *two places* to a near pair Jev is sure of, standing apart

**Date:** 2026-12-22
**Status:** Accepted

---

## Context

The near-places pass proposes pairs of places that stand close and share a name or words of one
(ADR-0046, ADR-0077). A curator says of each whether the two are one place, two places, or one part
of the other. The catalogue answers by itself a pair Wikidata's *part of* settles (ADR-0150) and two
components of one World Heritage site (ADR-0272). Jev reads every other open pair (#1249), and its
reading is shown on the card and never applied (ADR-0087 decision 1).

Until #3370 a pair was read when a curator opened its card. After every run Jev now reads each open
pair with no reading kept for it, so a reading it is sure of can be an answer.

A wrong *two places* costs a traveller two pins for one thing, and the pair is never proposed again.
So the bar was set before the readings came: no pair above the line may be one place entered twice,
nor, once a guard is applied, a place that stands within, on or over the other.

On 2026-12-22, 379 open pairs had a reading, and 273 of them were read by hand (#3370):

| Jev's reading | In all | At 0.9 or more | Right | Wrong | Not settled |
|---|---:|---:|---:|---:|---:|
| two places | 147 | 110 | 105 | 5 stand on, over or in the other; 0 one place entered twice | 0 |
| one is part of the other | 201 | 95 | 92 | 1 | 2 |
| one place | 31 | 8 | 8 | 0 | 0 |

The five are the Gros Horloge, whose arch spans the Rue du Gros-Horloge (8 m); Klosterneuburg's Roman
fort under its monastery (41 m); Cartagena's cathedral on the seating of its Roman theatre (55 m);
Regensburg Cathedral inside the legionary camp (82 m); and Saint Isaac's Cathedral inside Saint
Isaac's Square (153 m).

Below 0.9 the line does not hold. At 0.88 the Torrazzo and Cremona Cathedral are two places to Jev,
and the Torrazzo is the cathedral's bell tower. Between 0.5 and 0.75 it splits *Babylon* from the
Lion of Babylon.

Two clauses were tried as a guard, either of which lets a pair through:

| Guard | Pairs answered of the 110 | Of the five, let through |
|---|---:|---:|
| none | 110 | 5 |
| 150 m alone | 54 | 1 (Saint Isaac's) |
| 150 m, and neither outline holds the other's point | 53 | 0 |
| both clauses: that, or clear of a square's or a street's drawing | 87 | 0 |

## Decision

**1. An open near pair Jev reads as two places, with a confidence of at least 0.9, is answered *two
places* by the catalogue when the two stand apart on the ground and nothing on the card speaks for
one place.** All of these hold:
- the reading is kept for the pair as it stands, by a model the line was measured on (jev-1.16.0)
  and of the question version it was measured on, and the two stand as far apart as when they
  were paired;
- neither place's own outline holds the other's point;
- the two stand 150 m or more apart, or exactly one of them is in *Squares & streets* and drawn, with
  an outline or a line of its own, and the other's ground stands 5 m or more from the drawing;
- the pair is not exact, was not found by one outline, carries no Wikidata item on both places, and
  was not proposed by an item or a statement, which Jev is not asked about;
- no curator has answered it or taken an answer back.

Both clauses are needed. A distance alone lets Saint Isaac's Cathedral through, since a square's
point can stand far from a church inside it. And 150 m leaves to a curator the commonest pair of the
queue, a church beside the square named after it. There the distance between two points says little,
and the drawing says whether the church stands on the square.

**2. It is the catalogue's answer.** After a run's pairing, a step right after Jev's reading answers
every pair the rule takes, the ones read earlier among them. It is under the AI Settings switch the
reading is under. It writes through the curator's writer with no curator, under both places' locks,
and asks the rule again there. `answered_by_catalogue` marks the answer, and its log row carries
`catalogue: 'reading'` with Jev's confidence, so the history names it *The catalogue, on Jev's
reading*. The run's closing line counts the answers.

**3. A curator takes it back, and reads every one back.** The history offers *Take back this answer*,
as for any *two places*. The pair is then a curator's for good. Catalogue Checks lists every such
answer as a watch, with both places, their distance, Jev's confidence and the clause that let it
through. The answer says nothing of lying within, which is still derived from the ground (ADR-0225
decision 22).

**4. *One place* and *part of the other* stay a curator's.** All eight sure readings of *one place*
were right, and eight are too few to set a line on. The answer is also a merge, which moves
travellers' visits, and identity is a curator's call (ADR-0046). Of the 95 sure readings of *part
of*, one was wrong, the Hüdavendigar mosque as a part of the site's Old Turkish Bath 188 m away, and
two were not settled. The bar was no wrong reading.

**5. A question worded otherwise is another question.** The pair's key holds every fact the question
prints of the two places, their kinds, items and countries among them, so a reading stands only for
the question that was asked. It names the question's version from version 2 on, and a key with no
version is version 1's, the one measured. The rule takes readings of the measured version alone. The
readings kept before the key held all of those facts are asked once more, for about a cent.

**6. This narrows ADR-0087 decision 1 for near pairs, and asks ahead.** Jev's reading is still shown,
never preselected, on every card. ADR-0264 and ADR-0271 apply a sure reading of a component
candidate; this applies a sure *two places*. ADR-0087 also rejected asking Jev ahead for every open
question, because the cost should follow the curator's attention. Asking for every open pair after a
run departs from that, as #1408 did for the component candidates, so that a sure reading can be an
answer no curator has to open a card for.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| No guard, 0.9 alone | Five of the 110 stand on, over or in the other place. |
| 150 m alone, as ADR-0271 has it | It lets Saint Isaac's Cathedral through, 153 m from the point of the square it stands in, and leaves the churches beside their squares to a curator: 54 pairs instead of 87. |
| A line under 0.9 | At 0.88 a cathedral and its own bell tower are two places; between 0.5 and 0.75 so are Babylon and the Lion of Babylon. |
| Answer *part of* where the whole's outline holds the part | Of the 95 sure readings, 33 have one outline holding the other's point, and one of them the wrong way round: Catania's point stands inside the outline of its own Piazza del Duomo. |
| Answer *one place* at 0.9 | Eight readings, all right, are too few, and a wrong merge joins two places' visits. |
| Keep every reading a curator's | A curator says "two places" to pairs Jev is sure of and a traveller's check agrees with, and the queue keeps them. |

## Consequences

**Positive:**
- A pair of neighbours that stand apart leaves the queue at the next run, and a curator's time goes
  to the pairs that need it.
- Every answer is named in the history and listed in Catalogue Checks, so a wrong one can be found
  and taken back.

**Negative / Trade-offs:**
- The line is read off 110 readings of one day's queue. A pair of a shape the queue did not hold then
  can be answered wrongly, which only reading the list back finds.
- A square or a street with no drawing passes by the distance alone. On the day of the review that
  leaves Cusco Cathedral and its Plaza de Armas, 91 m apart, to a curator, and Toruń Cathedral and
  the Bulwar Filadelfijski, 136 m apart. The guard's table counted these two among its 87.
- The rule rests on one model version and one question version. A new model, or the question worded
  anew, stops the answers until the line is measured again.

## References

- Related ADRs: ADR-0087 (Jev suggests and a curator decides), ADR-0264 and ADR-0271 (the catalogue
  answers a component candidate on a sure reading), ADR-0150 and ADR-0272 (the catalogue answers a
  near pair by a rule), ADR-0046 (identity is a curator's call), ADR-0225 (what lies within what)
- Related docs: `docs/tech/experiences.md` § Review Queue, `docs/tech/data-assertions.md`
- Issue: #3370 (the readings, the review and the guard)
