# ADR-0344: A value a curator refused does not follow its record into a place of its own

**Date:** 2026-12-28
**Status:** Accepted

---

## Context

[ADR-0144](0144-a-curator-separates-one-kinds-membership-into-a-place-of-its-own.md) separates one source's record of a place into a place of
its own. Its decision 2 fills the new place with what the source last reported, and its decision 1 leaves a curator's refusals of a value with
the original. Together they undo a refusal. A cathedral and the museum inside it are one place; the museum's source proposes the description
"car park by the cathedral", and a curator refuses it. When the museum becomes a place of its own, it shows that description, and nobody is
asked: the refusal closed the question, and stays behind.

Since [ADR-0287](0287-a-places-shown-value-follows-the-fields-order-of-sources-over-accepted-views.md) and
[ADR-0329](0329-the-website-and-the-makers-follow-the-order-of-the-sources-and-ask-nobody-which-is-right.md) a place shows what is accepted of
its records. So the refused value appears only where nothing was ever accepted of the field: the place then keeps what it was made with.

On the development catalogue on 2026-12-28 no place with two records in a kind has a refused value. The rule is for the ones to come.

## Decision

Decided by the maintainer on 2026-12-28. It narrows ADR-0144 decisions 1 and 2.

**1. The new place does not show a value a curator refused for the original.** It shows what was accepted of the source for that field, or
nothing. This holds for every field a place shows from its records: name, subtitle, picture, coordinate, article, website and makers. A picture
and its credit are one: with either refused, neither is taken.

**2. A name and a coordinate are never empty.** Where the refused one is all the source gave, the new place takes the original's: it is what a
curator left standing for both.

**3. A curator is asked about it again, on the new place.** An answer given for the cathedral may be another for the museum. The refusal stays
with the original and answers nothing on the new place, and the source's proposal is open there from the moment of the separation. Until it is
answered, a run holds the value even where a first value would pass by itself, and a repair does not write it as a picture. A record
separated again before anybody answered is under the same refusal: the nearest place with an answer about the field speaks for it, and a merge of either place in between changes nothing.

**4. The undo brings the refusal back as it was.** It never left the original, so the question closes with the merge, and opens again if that
merge is undone.

The same holds for a separation the catalogue makes itself ([ADR-0301](0301-an-item-held-by-number-that-is-another-place-is-refused-on-jevs-reading.md)).

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Take the refusal along, so that nobody is asked | A curator answered about another place. A description wrong for the cathedral may be right for the museum, and it would stay hidden for good. |
| Start the new place from accepted values alone | A value nobody has looked at is the source's word about this very place, and ADR-0144 decision 2 shows it. Only a refusal is a person's word against it. |
| Copy the refusal to the new place and mark it as open | A second row for one answer, which the undo would have to find and take away. The separation's own record already says where the refusal is. |

## Consequences

- A separated place can start with no description, picture, article or website until a curator answers.
- Where one proposal held several values, all of them that nobody has answered on the new place are asked there, those of its works included.
- A curator's own text on the original is no refusal in this sense: the new place starts from its source's value there, as before.

## References

- Related ADRs: ADR-0037 (a held proposal), ADR-0070 (the moves of the gate), ADR-0144, ADR-0287, ADR-0301, ADR-0329
- Related docs: `docs/tech/experiences.md`
- Issue: #3746
