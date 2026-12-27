# ADR-0260: The World Heritage list answers a series question whose offered places are its components

**Date:** 2026-12-16
**Status:** Accepted — the words "? of N" replaced by [ADR-0338](0338-a-visit-that-names-no-part-says-some-of-its-places.md)
**Narrows:** [ADR-0218](0218-a-record-states-its-shape-and-its-pin-is-derived-from-what-it-holds.md)
decision 14 ("becoming a record with parts is a curator's answer");
[ADR-0255](0255-a-places-shape-follows-what-it-holds-never-the-order-it-arrived-in.md)
decision 4 (a Wikidata statement's part never makes a whole shown by its parts on its own);
[ADR-0250](0250-a-confirmed-series-is-marked-by-its-curators-pinned-none-and-the-series-question-records-only-the-question.md)
decision 1 (a confirmed series is a place whose shape a curator pinned `none`)

---

## Context

The series check asks a curator whether a place is one place or a group of places (#2126,
ADR-0250). It offers as the group's parts the catalogue places among the parts the place's
Wikidata item names (P527 on it, P361 on them). ADR-0218 decision 14 holds that becoming a record
with parts is a curator's answer: only the World Heritage list gives a record its first part
without one. ADR-0255 decision 4 keeps the near-places drain from making a whole shown by its parts
out of a statement's part, for the same reason.

So a fresh catalogue holds Hadrian's Wall as one pin until a curator answers *A group of places*
and ticks its 182 stretches, though every one of them is a listed component of the Frontiers of
the Roman Empire (5800). Exit check 3 of queue #2458 asks that Hadrian's Wall reads "? of 182"
after a direct tick, on a fresh catalogue, with no curator step.

Some questions have an answer the World Heritage list already gives: the places offered as parts
are listed components of one serial site (`experience_parts.reason = 'component'`). Measured on
the development catalogue on 2026-12-16, read-only, over the 234 open questions:

| Bar | Answered | Right | Wrong |
|---|---|---|---|
| ≥ 10 offered parts, almost all listed components of one site | 3: Hadrian's Wall (182), the Upper Germanic-Rhaetian Limes (220), the Mozu Kofun Group (19 of 20) | 3 | 0 |
| ≥ 3 (rejected) | 7 | 6 (also Thebes, Chaco's park, Augusta Emerita) | 1: Zvartnots would take the churches of St Hripsime and St Shoghakat, 4 km off in Vagharshapat, as its parts |

Read again the same day with the rule of decision 1, the first row holds exactly: question 119,
Hadrian's Wall, 182 of 182 offered places components of the Frontiers of the Roman Empire (5800);
question 161, the Upper Germanic-Rhaetian Limes, 220 of 220 (5800); question 163, the Mozu Kofun
Group, 19 of 20 (the Mozu-Furuichi Kofun Group, 1341). Each of their parts has a statement of the
subset that names it. Question 190, Zvartnots, 3 of 3, is under the bar. A curator had answered
question 119 already, and the list leaves it as it stands.

The other questions (monasteries with their towers, Valaam and the Athos monasteries, streets,
bridges) have no signal that separates the two answers without false ones. The maintainer's call
(2026-12-16): automate the answer where a criterion gives no false positives, and keep a
curator's correction easy.

## Decision

**1. The World Heritage list answers *A group of places* where at least 10 places are offered as
parts and at least 90 % of them are listed components of one site.** The site is the one most of
the offered places are components of. The group's parts are those components, never the other
offered places: the Mozu Kofun Group takes its 19 tombs and not the 20th place. Below the bar a
curator answers: Zvartnots's three would be wrong. The answer is given after a run of the Wikidata
place kinds, by the run's after-step, once the series check has written its questions
(`answerSeriesFromTheList`, `controllers/experience/seriesListAnswers.ts`), so a fresh catalogue
gets it with no curator.

**2. It takes a curator's path, under the same locks, and differs in whose word it is.**
- Each part is written by the record of the Wikidata statement that names it a part of the place
  (the source of Wikidata part-of statements, keyed by the statement's id), never by a curator's
  record, which names a curator. The statements are what offered the places; the list is what
  makes them enough. This narrows ADR-0255 decision 4: these statements' parts make the place a
  whole shown by its parts, as a curator's *A group of places* does.
- The shape is not pinned. The place's shape follows the parts it now holds (ADR-0255): Hadrian's
  Wall, its stretches kilometres apart, is `none`.
- The curator rules hold as for a curator's answer: a part they keep apart (a loop, a chain of
  wholes too deep, a whole another place stands merged into) rolls the whole answer back, and the
  question waits for a curator.

**3. The answer names no curator and carries what it rests on.** The question's `answered_by` is
null and `answered_by_catalogue` marks it, as ADR-0150 does for a near pair; `answer_basis` holds
the site, the components among the offered places and how many were offered. A schema check holds
the columns to each other. The history row `series_question_answered` names no curator, carries
`catalogue: 'world-heritage-list'` and the basis with the site's name, and reads *The catalogue, from
the World Heritage list*, with "The World Heritage list: 19 of the 20 places Wikidata names as its
parts are components of …". The curation log's check admits that action without a curator.

**4. A curator takes it back as any series answer.** The history row offers *Take back this
answer*. The take-back withdraws the statement records the answer wrote that still stand, and the
question returns to the review queue. The list never answers a place whose history holds a
curator's series answer or a take-back: the place's history keeps that word, since the check
deletes an unanswered question it stops asking, a taken-back one too, and asks the place anew
on a fresh row once it asks again.

**5. A group the list answered is a confirmed series** (narrowing ADR-0250 decision 1): it holds
no pin, so `confirmedSeriesSql` reads it from the question's answer, and its *Parts* section
offers the remaining places Wikidata names, as a curator's group does.

## Departure from the target model

The target model (`docs/research/2026-11-28-catalogue-target-model/concepts.md` § 2.2) leaves a
series to the curator, its series question answered "`series` (the curator states its parts as
`part_of` members in the same step, and withdraws a class mark […])". Decision 1 departs from it:
the catalogue answers *A group of places* itself where at least 10 places are offered as parts and
at least 90 % of them are listed components of one World Heritage site. That is the maintainer's
decision of 2026-12-16, "maximum automation without plainly false positives, and an easy curator
fix": the bar keeps Zvartnots's wrong three out, and the fix is *Take back* in the place's history
(decision 4), after which the list never answers the place again.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| A bar of 3 places offered | 7 of 8 answers right; Zvartnots's answer is wrong on the ground, two churches 4 km off in Vagharshapat. A wrong group shows a traveller a count of places that are not the place. |
| At least 10 components rather than 10 offered places | It differs only where 10 places are offered and 9 are components, which nine in ten already vouches for. The issue states the bar on the places offered. |
| Write the parts as curator's records with no curator | A curator's record is keyed by its curator (`curator-<user>-<n>`), and the history would read a curator's word nobody gave. The statement records name what the answer stands on. |
| Pin the shape `none`, as a curator's answer does | A pin is a curator's word (`shape_pinned_by`). Without it the shape follows the parts, which is what ADR-0255 asks of every place. |
| Take every offered place as a part once the bar is met | The places that are not listed components are the ones nothing vouches for: the Mozu Kofun Group's 20th place. A curator adds it from the *Parts* section. |
| Keep the refusal on the question's row (`taken_back_at`), and spare a taken-back row from the check's deletion | A row the check no longer asks would stay in the review queue with what it last read, until the place is asked again. The history already holds every curator's answer and take-back, keyed by the place, and nothing deletes it. |
| A migration answering the three on the development catalogue | The answer reads the local Wikidata subset, a workbench table a migration does not depend on; the next run of the place kinds answers them. |

**Amended before the pull request that accepts it lands (2026-12-16, #3088's review):**
- *Where the refusal is kept.* Decision 4 first read the refusal off the question's `taken_back_at`.
  The check deletes an unanswered row it stops asking, a taken-back one too: a curator who took the
  list's group of Hadrian's Wall back and then made one stretch its part by hand would see the row
  deleted, and once that part went, the place asked anew and answered by the list again. The
  refusal is now read from the place's history.

## Consequences

**Positive:**

- A fresh catalogue holds Hadrian's Wall, the Upper Germanic-Rhaetian Limes and the Mozu Kofun
  Group as groups of their listed components with no curator step, and Hadrian's Wall reads
  "? of 182" after a direct tick.
- A curator who disagrees takes the answer back from the place's history in one click, and the
  list does not answer it again.

**Negative / Trade-offs:**

- The answer is only as right as Wikidata's part statements and the list's components. A wrong
  P527 toward a listed component answers a place wrongly until a curator takes it back.
- A group the list answered whose parts all go later stands at its sources' point again, where a
  curator's group keeps its pinned `none`.
- The parts' own histories carry no row of the answer; the place's history lists them.

**Neutral:**

- Hadrian's Wall, which a curator answered on the development catalogue, is untouched: the list
  never answers over a curator.

## References

- Related ADRs: ADR-0150 (the catalogue's answer to a near pair, the pattern followed),
  ADR-0218, ADR-0246, ADR-0250, ADR-0255
- Related docs: `docs/tech/experiences.md` § The series check
- Issue: #3080, queue #2458
