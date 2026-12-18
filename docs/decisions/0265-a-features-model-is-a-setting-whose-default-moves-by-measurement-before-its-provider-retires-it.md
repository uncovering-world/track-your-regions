# ADR-0265: A feature's model is a setting whose default moves by measurement, before its provider retires it

**Date:** 2026-12-18
**Status:** Accepted
**Built by:** #3086, #3140

---

## Context

Every AI feature asks a model of a provider: OpenAI for most of them (ADR-0016), and Anthropic
as well for the dedication reader, which takes an answer only where both providers' models name
the same link (ADR-0201 decision 2). A provider retires its models on its own schedule.

That schedule hit the product twice in one month:

- OpenAI retired `gpt-5-mini`, the dedication reader's default. Every call answered
  `404 The model gpt-5-mini has been deprecated`. The development stack's runs of 2026-12-16
  logged 570 such failures, and both runs ended `success` with no dedication read (#3086).
- OpenAI's own model list (`GET /v1/models`, read on 2026-12-17) gives a `shutdown_date` of
  2027-01-14 for `gpt-4.1`, `gpt-4.1-mini`, `gpt-4o` and `gpt-4o-mini`. Those were every other
  default the backend shipped, and `o4-mini`, the CV cluster match's, was already gone (#3140).

Nobody noticed the first retirement until the runs had failed for two days. The models were
named in code as constants and in ADR text as facts, and nothing in the product read whether the
provider still served them.

The choice of a model also had no rule. ADR-0201 names `gpt-5-mini` because #2472 measured it.
The other defaults were whatever model was current when each feature was written. When a default
has to move, the question is which model it moves to, and where the reason is kept.

The two providers say different things about retirement:

| | OpenAI | Anthropic |
|---|---|---|
| Model list | `GET /v1/models` | `GET /v1/models` |
| Shutdown date in the list | `shutdown_date` on a model being retired | none: the list carries capabilities and limits |
| Where a date is announced | the list, and the deprecations page | the model deprecations page |
| A retired model in the list | no longer listed | no longer listed |

The Claude model the dedication reader asks, Claude Haiku 5.5 (`CLAUDE_LEAD_MODEL`), is current.
Anthropic's deprecated list (Claude Opus 4.5, retiring 2027-01-22) does not hold it.

## Decision

1. **A feature's model is a setting with a default.** An admin picks an OpenAI feature's model in
   AI Settings. The default is the feature's own (`featureDefault`), and it names a model its
   provider serves today. Claude's half of the dedication pair (`CLAUDE_LEAD_MODEL`) has no setting
   yet: it is a default in code, moved by the same rule.
2. **A default moves only by a measurement on the feature's own sample.** The sample is the one
   the feature was judged on, with its verdicts: for the dedication reader, #2472's 64 leads. Every
   candidate is asked the product's current question on the same rows, and a failed or empty call
   counts as a miss. The candidates are ranked by the measure the feature was accepted on, then by
   price. A feature with no sample moves to its provider's current model of the same tier, and the
   pull request says that the choice is not measured.
3. **The measurement is recorded on the issue that moves the default.** The comment gives the
   sample, each candidate's right and wrong counts, its price per million tokens and the date it was
   read. The ADR that decided the feature is not amended: where it names a model, it names the
   default measured on its date, and the issue is added to its `Built by`. The feature's own
   technical doc names the current default (the dedication reader's: `docs/tech/experiences.md`).
4. **A default moves before its provider's shutdown date, and otherwise only for a measured gain.**
   - A shutdown date the provider names is the deadline. The backend reads OpenAI's dates from the
     model list (#3140), and the change lands at least four weeks before the date.
   - A newer model is taken when the measurement shows it right at least as often for no more
     money, or right more often for a price the feature's volume bears. `gpt-6-luna` replaced
     `gpt-5-mini` on 24 right and 0 wrong, the same as the pair measured in #2472, at $0.10 / $0.50
     against $0.25 / $2.00 (#3086).
   - A new release alone is not a reason. The defaults are looked at when a provider announces a
     retirement, or when the feature's own issue reopens the question.
5. **A retired model never fails a feature silently.** An admin's choice of a model the provider
   has retired falls back to the feature's default, and AI Settings says so under the feature:
   "OpenAI has retired X. This runs on Y until you pick another model." A retired model leaves the
   list of choices without a code change (#3140). A model that answers 404 is asked no more in that
   pass, and the run ends `partial` and names it, rather than ending `success` with nothing read
   (#3086). Where a setting picks the model, the run's line names that setting and AI Settings marks
   the model under it. Where the code names the model, as for Claude's half of the dedication pair,
   the line says a code change picks another, and AI Settings marks nothing.
6. **Anthropic's models are held to the same rule.** A Claude model is chosen and moved by
   decisions 2 to 4, and its measurement is recorded the same way. Anthropic's model list gives no
   shutdown date, and a model it no longer lists already answers 404, which decision 5 catches. So
   the date comes from Anthropic's deprecations page, read whenever the defaults are looked at
   under decision 4.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| A new ADR, or an amendment of the feature's ADR, for each change of a default | The decision is the feature's: which providers, which question, which answers count. The model is a setting, and it moves every few months. An ADR per move records a measurement that already lives on the issue, and leaves the feature's ADR reading as if its decision had changed. |
| Follow the provider's suggested replacement without measuring | OpenAI suggested `gpt-6-luna` for the 2027-01-14 retirements. On the dedication sample it happened to win, but `gpt-5.4-mini`, the costlier model of the tier above, was wrong once in each run where `gpt-6-luna` was never wrong. The provider does not know the feature's sample. |
| Always the newest model | A newer model costs more as often as less, and a feature's accuracy is measured, not assumed. The dedication pair writes catalogue data without a curator's yes (ADR-0201), so a model that writes one wrong dedication a pass is a regression whatever its age. |
| Read Anthropic's deprecations page from the backend | It is a web page, not an API. A change of the page would break the reader silently, the failure this ADR exists to prevent. |
| Read Anthropic's model list from the backend, as OpenAI's is read | Anthropic's list carries no shutdown date. A model drops out of it on the day it is retired, when its calls already answer 404 and decision 5 has marked it. Reading the list would add a request and no earlier warning. |

## Consequences

**Positive:**
- A provider's retirement shows in AI Settings and on the run before it costs a pass of data.
- Why a feature runs on a model is one comment on one issue, with the numbers.
- ADRs keep stating decisions. A changed default no longer makes an Accepted ADR wrong.

**Negative / Trade-offs:**
- A move needs the feature's sample and a few cents of calls. A feature without a sample moves
  unmeasured, which the pull request says.
- Nothing warns ahead of a Claude model's retirement. The deprecations page is read by hand when
  the defaults are looked at. A retirement missed there shows on the first pass after it: the pass
  stops asking the model, and its run ends `partial` with a line saying a code change picks
  another (#3086).

## References

- Related ADRs: ADR-0016 (the AI management layer and AI Settings), ADR-0201 decision 2 (the two
  providers of the dedication reader, whose named default this ADR governs)
- Related docs: `docs/tech/experiences.md` (the dedication reader's default and its stop on a 404),
  `docs/tech/external-services.md` (the OpenAI and Anthropic lines)
- Issues: #3086 (the dedication reader's model, measured), #3140 (every other default and the
  retirement dates), #2472 (the dedication sample), #1856 (each AI job on the provider measured best
  for it)
