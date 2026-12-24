# ADR-0295: A monument's line is checked against its article, and one refusal drops the models' own pick

**Date:** 2026-12-22
**Status:** Accepted
**Issue:** [#3365](https://github.com/uncovering-world/track-your-regions/issues/3365)
**Narrows:** [ADR-0201](0201-a-dedication-two-language-models-read-alike-from-a-places-lead-is-written-without-a-curators-yes.md)
decisions 4 (an agreed title is taken by its type alone) and 5 (a change to a place visitors see waits for a curator)

---

## Context

On the development catalogue filled on 2026-12-15, 659 places outside the famous people's markers
held a *Commemorates* line or were offered one. Every line was read by hand against its place's
article on 2026-12-22: 498 are right, 104 too broad and 57 wrong. Sorted by what each line asks for:

| What the line asks for | Lines |
|---|---|
| it stays | 554 |
| it names a war where the article names one battle or massacre in it | 28 |
| it says nothing to a visitor | 20 |
| it names something the place is not for | 57 |

- **The errors come from every step.** Wikidata's *commemorates* names *killed in action*. *Named
  after* gives the Vaillancourt Fountain its designer. The lead step gives the Berlin Wall Memorial
  *history of Berlin*. Categories and *depicts* err too.
- **No rule on classes separates them.** #2507 measured such rules, and each lost as many right lines
  as it took. Counted again on the whole set, the same holds.
- **A war on a memorial to its dead is right.** The Cenotaph in Whitehall says World War I, and that is
  what a visitor reads there.

Two questions were measured over the 606 lines whose place has an English article and which name at
most ten subjects. Each was asked of Claude Haiku 5.5 and gpt-6-luna.

1. **Each subject alone.** Two refusals took 40 of the 73 wrong or empty lines, and 23 of the 534 good
   ones. These are the 606 lines and one more, of fifty subjects. Three kings of one monument were each
   refused as "one of several".
2. **The whole line at once, every subject numbered.** This is the question decided on:

| Lines | In all | Wrong or empty | Rule | Wrong or empty taken | Good ones taken | Wrong or empty among those left |
|---|---|---|---|---|---|---|
| the lead step's own pick | 191 | 23 | two refuse | 8 | 0 | 8.2 % |
| | | | **one refuses** | 13 | 10 | 6.0 % |
| a statement or a category | 415 | 49 | **two refuse** | 25, and one subject of 5 more | 5, and one subject of 3 more | 6.2 % |
| | | | one refuses | 37, and one subject of 5 more | 19, and one subject of 3 more | 3.4 % |

"Two refuse" is decision 2's rule: the second model may also say *narrower*. In the last two rows the
rule takes one line more, Miła 18's World War II, which is one of the 28 that name a war too wide.

**How the rule was chosen.** Before the second question was asked, the bar was one rule for every
line that takes at least 36 of the wrong or empty lines and at most 5 good ones. Two refusals
everywhere took 33 and missed it. The rule below, two rules by who made the claim, was drawn after
the answers were seen, and the question itself was changed after the first one's misses were read.
The set is every line the catalogue has, so the figures say what the rule does to it today. How it
reads a line still to come shows in the first runs, which are read by hand.

## Decision

1. **Every line is checked, whatever step read it.** The two models of the lead step are each asked
   once about the place's whole line, every subject numbered, over the lead of its article. Each
   answers per subject: *fits*, *narrower*, *says nothing*, *not this* or *silent*. The question is the
   one measured, word for word (`lineCheckInstructions.ts`). The text is the measured one too: the
   lead in plain words, cut to 1,500 characters. A pick read from a lead in another language is checked
   against that lead.
2. **A subject of a statement or a category falls to two refusals.** It is dropped where one model says
   *not this* or *says nothing*, and the other says one of those or *narrower*.
3. **The models' own pick falls to one.** The lead step's pick is dropped where either model says *not
   this* or *says nothing*. Nobody else has claimed it, and a place with no line is told nothing false.
4. **A dropped subject is no value.** The line keeps its other subjects. Where none is left, the later
   steps answer as if the earlier one had named nobody, and what they name passes the same check. The
   lead step comes last. A subject the check dropped comes off the line a place holds even where the
   later steps cannot be read on that run.
5. **Narrower and silent change nothing.** The war stands. Naming the battle is #2418's, and naming a
   group in words is #2473's.
6. **Some lines are not checked, and stand as they are:**
   - one whose place has no article, or whose article has no lead or refuses it to a model;
   - one of more than ten subjects;
   - one a curator wrote or confirmed;
   - one whose lead did not come, or that a model gave no answer about, or that the AI spending limit
     stopped. The place's line stays as it is for that run and is asked about on the next.
7. **An answer is kept** per edition, article, model, question and set of subjects, with the article's
   revision, so an unchanged article costs nothing.
8. **A first line on a place that shows none is written without a curator**, as a first article is
   (`first-article`, #1964), and the history names it so (`first-commemorates`). About one in seventeen
   will be wrong. Before the check it was one in eight. The 201 cards waiting on 2026-12-22 ask a person
   to read 201 articles to find those. A line already shown that the check drops or changes is corrected
   by the run too (`commemorates-checked`), unless a curator wrote or confirmed it. A line a curator
   refused stays refused, and a deployment without both models' keys checks nothing and holds a first
   line as before.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| One refusal for every line | It takes 19 good lines off places readers see, for 12 more wrong or empty ones. |
| Both models must say the line holds | It loses 19 of the lead step's good picks, and takes no more wrong ones than one refusal. |
| A third model | It adds a call to every line, and leaves the choice between the same errors. |
| A class rule (#2507) or a list of refused words (*people*, *settler*) | Each names the cases found and not the reason, and the class rules lost a right line for each wrong one. |
| Leave the lines to curators | Decision 8: a person would read hundreds of articles to find the few wrong ones. |

## Consequences

**Positive:**
- The Vaillancourt Fountain no longer commemorates its designer, and the Berlin Wall Memorial is not
  offered *history of Berlin*.
- The right lines #2507 named stay: *Dignity*, the Jaipur Column, the Chamizal National Memorial and the
  Hittite Sun Course Monument.
- The check can only take a subject away. It never writes one, so a lead anyone may edit cannot put a
  name on a card through it.

**Negative / Trade-offs:**
- Some lines stay wrong, and are known: the Reiterdenkmal in Windhoek (the genocide, where it honoured
  the German dead), the Mtatsminda Pantheon (one of many buried there), Wahat Al Karama (*Emirati*),
  Mount Rushmore (three of four presidents), Martyrs' Lane, the Keyboard Monument (*computer keyboard*),
  Marco Zero in Macapá (*equator*) and the Monument to the Revolution of the people of Moslavina
  (*people*). A curator corrects such a line on the card, and the run leaves it.
- Some right lines go: Constantine the Great from the Column of Constantine, and World War I from the
  Tomb of the Unknown Soldier in Rome. A later step may name them again.
- The first run asks about 1,212 questions, 0.27 USD by the usage log. A later one asks only about the
  articles and the lines that changed.
- The lead step's picks from an article in another language were measured against the English lead,
  where the place has one. The run checks them against the lead they were read from.

## References

- Related ADRs: ADR-0201 (the lead step), ADR-0208 (the lead in the country's language), ADR-0245 (what
  a place commemorates today), ADR-0265 (which model a feature asks), ADR-0190 (a line no reader stands
  behind)
- Related docs: `docs/tech/experiences.md` § Whom or what a place commemorates,
  `docs/security/llm-threat-model.md` (A2)
- Issues: #3365, #2507, #2418, #2473, #1964
