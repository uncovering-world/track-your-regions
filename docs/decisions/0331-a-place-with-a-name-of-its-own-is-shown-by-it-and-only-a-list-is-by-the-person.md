# ADR-0331: A place with a name of its own is shown by it, and only a list is by the person

**Date:** 2026-12-26
**Status:** Accepted
**Narrows:** [ADR-0281](0281-famous-peoples-places-are-a-kind-named-by-what-happened-there.md) decision 7, [ADR-0289](0289-a-famous-persons-place-is-titled-by-the-person-then-what-they-did-there.md) decisions 1 and 4, [ADR-0293](0293-a-famous-persons-place-is-found-by-their-life-or-by-the-house-that-keeps-it.md) decision 7

---

## Context

In Famous people's places a place with a name of its own is titled by its people, with that name last, in
brackets: "Isaac Newton: born here (Woolsthorpe Manor)". The form was made for plaques, of one person each.

On 2026-12-26 the kind took in the houses, 2,040 of them. 46 that are in this kind alone name three people or
more. The title of Kensington Palace takes seven lines of its card, and the palace is named in the last of
them. Discover cuts the title of Buckingham Palace before its name, so the card does not say what it is of.

Since #3462 the list of the map's page names each person once, over their places. The title no longer has to
say whose place it is there.

## Decision

1. **What stands for one point on the ground is called by the place's own name,** wherever it has one and
   however many people lived there: the card, the pin, the hover card, the page's title and the search. It is
   "Kensington Palace" in this kind as in every other.
2. **The people stand under the name.** The open card has a line for each. A row or a hover card has one line:
   what one or two people did there, "Isaac Newton: born here", and of more the first two and a count.
3. **A list of the kind is by the person.** A house of several people stands under each of them, and is one
   place with one visit.
4. **A place with no name of its own keeps the title of ADR-0289:** "**Ada Lovelace**: lived here".

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| The own name first only where there are three people or more | One kind would name its places in two ways, and a house would change its title when a person is added. |
| Cut the list of people in the title: "Queen Victoria and 5 others (Kensington Palace)" | A traveller stands before a palace, and the map would still not say which. |
| Keep the title and let it wrap | Seven lines on a card, and a label on the map has one. |

## Consequences

**Positive:**
- A place has one name in every kind and on every map.

**Negative / Trade-offs:**
- Discover's list is by the place, so a named house stands there by its own name, and its person is in the
  line under it.
- A house whose own name says nothing to a stranger, such as a street and a number, leads with that. Its line
  names the person.

## References

- Related ADRs: ADR-0153, ADR-0280, ADR-0281, ADR-0289, ADR-0290, ADR-0293
- Related docs: `docs/tech/experiences.md` § Famous people's places, `docs/tech/interface-writing.md` § 14
- PR / issue: #3462, #3349
