# ADR-0245: A monument's line says what it commemorates today

**Date:** 2026-12-07
**Status:** Accepted
**Built by:** #2707
**Narrows:** [ADR-0201](0201-a-dedication-two-language-models-read-alike-from-a-places-lead-is-written-without-a-curators-yes.md)
decision 1 (what the lead is asked); decision 3 adds a rule to the category step of #2144

---

## Context

A monument's *Commemorates* line tells a traveller whom or what the place stands for. ADR-0201
decision 1 asks two language models which of the lead's links names whom or what the place "was
raised to commemorate". A place rededicated since was raised for one thing and is visited as
another. The Neue Wache in Berlin was built in 1816 as a royal guardhouse. Its lead links the
German campaign of 1813, the two models agreed on that link, and since 1993 the building has been
the Central Memorial of the Federal Republic of Germany for the Victims of War and Dictatorship.
The same question that reads a monument's origin misdescribes it to the person standing in front
of it (#2707).

#2707 measured the question on the step's own input: the English wikitext lead, marked as
`promptLead` marks it. The places were the 58 places of ADR-0201's wikitext re-measurement plus the
eight places the issue names, 66 in all. The models were Claude Haiku 5.5 and gpt-5-mini, each
asked alone, and the measurement counts the links both named (`docs/local/research/2707-today/`,
the issue's comment of 2026-12-07):

| Question | Agreed links, of 66 |
|---|---|
| "raised to commemorate" (ADR-0201), run 1 | 27 |
| "raised to commemorate", run 2 | 27 (4 places differ from run 1) |
| "commemorates today" | 24 |
| "commemorates today", what it was raised for unless the text says it was rededicated | 30 |

The bare "today" question lost places whose lead never mentions the present: Alyosha in Murmansk
and the National Monument of Scotland. Adding the default, that what a place was raised for is
what it commemorates today unless the text says otherwise, restored them.

Against the "raised" reading, the second wording changes these places:

- **The Neue Wache:** the German campaign of 1813 becomes none.
- **The Mound of Glory:** a split between the models becomes World War II.
- **The Shrine of Remembrance:** World War I becomes none.
- **The Arch of Freedom of the Ukrainian People:** a split becomes the tercentenary of the union of
  Russia and Ukraine, which the arch was raised for and no longer stands for since its renaming. It
  is one new wrong line.

The Capas National Shrine names the Allies of World War II under either question, in one run of
two.

A war memorial category misdescribes a place the same way. The category says the place was
dedicated to that war at *some* time. The Congress Column in Brussels was raised in 1850 for the
National Congress and is filed under *World War I memorials* for the tomb at its foot. The Neue Wache
is filed under the same category. A rule that drops every war which began after the place's own
`P571` *inception* was read on dev on 2026-12-07, over the 96 subjects the categories had read. It
dropped six of them, and four of those are true today:

- the Shrine of Remembrance's World War II (inception 1918);
- the National War Memorial in Wellington's World War II (1932);
- both wars of the Auckland War Memorial Museum (1852, the museum's year, not its memorial
  building's).

The Shrine and Wellington were raised for World War I and rededicated to include World War II.

## Decision

1. **The question asks what the place commemorates today.** The lead step asks whom or what the
   place commemorates, honours, marks or is dedicated to today, as a visitor is told it now. Unless
   the text says the place was rededicated or given another purpose, what it was raised to
   commemorate is what it commemorates today. A place rededicated since is dedicated to what it was
   rededicated to. Everything else in ADR-0201 stands:
   - two providers must agree;
   - the answer is one of the lead's own links;
   - the agreed item must be a human, an occurrence or a group;
   - the line is written without a curator's yes;
   - answers are kept per revision.
2. **An answer is kept under its question.** The key of a kept answer
   (`workbench.lead_dedication_readings`) names the question beside the model
   (`claude-haiku-5-5 today`). An answer to the earlier question is not found, so every lead is
   asked again once, on the next pass, and its revision is kept from then on.
3. **A war a category names that began after the place is kept only beside an earlier one.** The
   category step drops a war or an event that began in a year after the place's earliest `P571`
   *inception*. It keeps the later one where the categories also name a war or an event that
   began in the place's year or before it: the place was raised for that one, and the later one
   extends it. Where everything is dropped, the later steps and the lead answer. A place that states
   no inception keeps what its categories name. On dev this drops four subjects:
   - the Congress Column's World War I, which is right;
   - Lindley's Second Boer War, which is right, since the record is the town;
   - both of the Auckland museum's wars, which is a loss a curator restores.

   The Shrine and Wellington keep both wars.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep "raised to commemorate" | It is the more stable reading: 27 agreed in each run. It names an origin, though, where a traveller reads the line as what the place stands for. The Neue Wache would go on saying the German campaign of 1813. |
| "Today" without the default | 24 agreed, against 27. A lead that never speaks of the present lost its answer: Alyosha and the National Monument of Scotland. |
| Ask both questions and prefer "today" | It doubles the calls on every lead. Where the two differ, "today" is the answer the line needs, and the default in decision 1 already gives the origin where nothing changed. |
| Drop every war that began after the place (category rule, bare) | Four of the six subjects it drops on dev are true today: a memorial raised for one war and rededicated to the next loses the next. |
| A column for the question in `workbench.lead_dedication_readings` | A schema change in an area the catalogue model has not moved yet (CLAUDE.md § The catalogue model transition). The key's model column already makes one answer per question, and the table is a cache that only the run reads. |

## Consequences

**Positive:**
- The Neue Wache no longer reads the German campaign of 1813, and the Mound of Glory reads World
  War II.
- The Congress Column and the Neue Wache are no longer read as World War I memorials.
- On the measured leads the pair agrees more often, 30 times against 27.

**Negative / Trade-offs:**
- The Arch of Freedom of the Ukrainian People reads what it was raised for and no longer stands for.
  The question cannot tell a renaming the lead mentions from one it does not, and a curator
  corrects the line.
- The first pass after the change asks every lead again, at about two calls per place that no
  earlier step names, and a lead whose answer splits now writes no line where it wrote one before.
- Rows keyed by the bare model name stay in the table and are read by nothing.
- A place whose Wikidata inception is an institution's founding and not its memorial's loses its
  later wars: the Auckland War Memorial Museum.

## References

- Related ADRs: ADR-0201 (the lead step), ADR-0208 (the lead in the country's language, read with
  the same question)
- Related docs: `docs/tech/experiences.md` § Commemorates, § A dedication read from the lead
- PR / issue: #2707
