# ADR-0319: The register names the kinds the product will not have

**Date:** 2026-12-24
**Status:** Accepted

---

## Context

The survey lists hold what travel guides send a visitor to, and the register sorts it into kinds. A kind was
live or proposed. On 2026-12-24 the maintainer decided on three groups of entries that neither word fits:

- **Restaurants and bars.** The catalogue will hold historic cafes and bars and no ordinary ones. They close
  often, what to eat in a region is answered by a dish (*Regional food*), and a list of addresses sends
  everybody to one door.
- **Shopping centres.** *Markets* keeps a mall or an arcade only where it is worth going into without buying
  anything: GUM, the Queen Victoria Building. Galeria Krakowska beside the station is not.
- **Hotels.** *Historic hotels* holds those worth going into without staying: the Pera Palace. A Hilton is not.

The guides do name the others, some of them often, and a list is written from the traveller's chair
(ADR-0081): an entry is not removed because the product changed its mind. Filed under a proposed kind, they
would rank as demand for a kind nobody will build. That kind would also be offered on a curator's card, where every
reader of the register's planned kinds asks for `status = 'proposed'`.

## Decision

1. **A kind has a third status, `declined`: the product will not have it.** Its record says what it holds, in
   the same words as any other. It names no issue and no way of being built.
2. **An entry of a declined kind stays on its region's list**, filed under it. Where it is also filed under
   another kind, that kind counts it as before.
3. **The order of the missing kinds leaves a declined kind off**, and the generated file says why and how many
   entries it holds, so that the decision can be read again with its size.
4. **The coverage report counts such an entry as `declined`**: neither missing nor part of what the region
   demands. No reader of planned kinds is offered it.
5. **Only the maintainer declines a kind.** The record's reason is this ADR or one that follows it.

## Alternatives Considered

| Alternative | Why not |
|---|---|
| Remove the entries from the lists | The lists would say what the product has, not what a traveller expects, and nobody could see later how much was declined |
| File them under no kind | "Not sorted" means that nobody has looked, and the report asks a person to sort them |
| A field of the file, as `covered_by` is (ADR-0307) | The database would still call the kind proposed, and an arrival's card would offer it |
| `covered_by` *Regional food* | A restaurant is no dish, and the entries would count as held once dishes are |

## Consequences

- `coverage_kinds.status` takes one more word (migration 364). No row changes with it.
- A proposed kind that is parted into a kept and a declined one is refiled entry by entry, in the lists and in
  the reference cities' files, in one change.
- The first two are `restaurants-and-hotels` and `shopping-centres`. Of the 310 entries filed under Historic
  hotels, cafes & restaurants, 225 are declined, 26 are historic hotels and 47 historic cafes and bars; 12 stay with
  another kind that fits them. Of the 224 under Markets, 27 are declined.
- A region's share of what is offered rises a little, since its restaurants leave the demand.

## References

- [ADR-0081](0081-a-kind-is-a-record-before-it-is-code-and-an-expectation-is-listed-before-the-catalogue-holds-it.md), [ADR-0307](0307-the-kinds-the-catalogue-lacks-stand-in-one-order-the-survey-lists-give.md)
- #3472, where the three decisions are recorded, and #2016, which keeps the list of kinds
