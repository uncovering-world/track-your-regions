# ADR-0307: The kinds the catalogue lacks stand in one order, which the survey lists give

**Date:** 2026-12-23
**Status:** Accepted

---

## Context

The survey lists say which kinds of place, dish or event travellers expect and the catalogue does
not have. Three things were out of step with them on 2026-12-23, over 37 regions:

- The choice of kinds (#2016) was written over 21 regions, and the table of their epic (#599) over
  nineteen.
- The order was printed by the coverage report, which needs a database, when somebody ran it. It put
  the kinds the most regions ask for first, while the rule decided on 2026-11-16 puts demand first.
- Of the 59 kinds the rule leaves in, the register named an issue for six. Three more had one that
  the register did not name, and 50 had none.

ADR-0081 decision 8 says that the report orders the kinds and changes no priority: the issue decides.
Nothing made anybody carry the order over to the issues. The maintainer decided on 2026-12-23 that a
new list or a change of a kind sets the recount off by itself, and that the issues follow.

## Decision

1. **There is one order of the missing kinds, and it is a generated file.**
   `db/catalogue-coverage/missing-kinds.md` is computed from the survey lists and the register alone,
   with no database. The coverage report prints its proposed kinds in that order.
2. **The order is the rule of #2016**, stated in `docs/tech/catalogue-coverage.md` § The order of the
   missing kinds. Demand comes first: the entries filed under a kind that no live kind holds. The
   number of regions breaks a tie. Between kinds within 10 % of each other, one that an existing way
   of filling a kind fits goes first. The 10 % are taken from the first kind of a group, since
   "within 10 % of each other" alone can chain every kind to the next. A kind fewer than three regions ask for is left off, and so is
   one that another kind covers.
3. **A kind that waits for a model keeps its place.** How a dish belongs to a region is not built
   yet, so #2016 left it for the next milestone. It now stands in the order and names the issue that has
   to close first, and the file says which kind is the next that can be built.
4. **What the rule reads of a kind is in the register**: `waits_for`, `pipeline` and `covered_by`.
5. **A stale file fails the gate `kinds:rank`.** It compares the text of the file, so that a corrected
   coordinate turns nothing red. It says which kinds moved, and names the skill that follows.
6. **The issues follow the order.** #599 stays open and holds an issue for every kind of the order, and
   nothing else, in the same order. `/coverage-check kinds` corrects the issues of the kinds that
   moved and files a missing one, and it puts them in order from `main`. A pull request in which a kind moved says what
   was done about the issues.
7. **The maintainer keeps what the rule cannot decide.** Splitting a kind or joining two is proposed
   with named places and never done alone.

This narrows three decisions, and only for the kinds of the register:

- **ADR-0081 decision 8.** The measure now orders the kinds' issues under their epic. It still sets no
  Priority field and no milestone.
- **ADR-0081 decision 2.** The order of a proposed kind no longer stays in its issue: it is computed. The
  record also carries what the computation reads, `waits_for` among it, which its issue holds as a
  blocker too. Priority and milestone stay in the issue.
- **ADR-0079 decision 1.** The order of the missing kinds is a generated file and not an issue. What to
  do, why and its priority are issues as before.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep the order in the coverage report | It needs a database, so CI cannot say that it is stale, and the last saved one was two months old |
| Fail the gate where the lists' bytes changed | A closed reference city corrects some 30 lines of a list, mostly coordinates and notes, and none of them moves a kind |
| A hook of the agent's harness | It sees its own session alone, and a contribution by hand not at all |
| Check the issues in CI too | An issue closed today would turn a pull request red that has nothing to do with it. A gate answers from the change's own files (ADR-0062) |
| Rank only the kinds that can be built | Food, the kind asked for most, would be out of sight, and with it the reason to build the model it waits for |
| Keep the order in the epic's text | Nothing recomputes it, which is how it came to be over nineteen regions |

## Consequences

**Positive:**
- A new region's list cannot merge with the old order.
- The next kind to build is read from one sentence of one file, and from the epic.

**Negative / Trade-offs:**
- Two branches that each change a list conflict in the generated file. The second makes it again.
- `pipeline` and `waits_for` are judgements about a kind that is not built. They act only within 10 %
  of demand, and on what is called buildable.
- The survey lists differ in length, so the entries of a long list weigh more. The region count breaks
  ties alone. ADR-0081 names this under its trade-offs.
- An issue closed by hand is found when the skill is run next, not at once.

## References

- Related ADRs: [ADR-0079](0079-each-kind-of-project-information-has-one-home.md),
  [ADR-0081](0081-a-kind-is-a-record-before-it-is-code-and-an-expectation-is-listed-before-the-catalogue-holds-it.md),
  [ADR-0062](0062-a-gate-runs-only-when-its-inputs-changed.md)
- Related docs: `docs/tech/catalogue-coverage.md`, `docs/tech/gates.md`
- PR / issue: #3472, #2016, #599
