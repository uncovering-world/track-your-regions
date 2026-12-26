# ADR-0289: A famous person's place is titled by the person, then what they did there

**Date:** 2026-12-22
**Status:** Accepted — decisions 1 and 4 narrowed by [ADR-0331](0331-a-place-with-a-name-of-its-own-is-shown-by-it-and-only-a-list-is-by-the-person.md): a place with a name of its own is shown by it
**Narrows:** [ADR-0281](0281-famous-peoples-places-are-a-kind-named-by-what-happened-there.md) decisions 3 and 6

---

## Context

ADR-0281 decision 3 names a place in Famous people's places by what it is in the person's life: "Birthplace
of Franz Schubert", "Where Albert Einstein lived". Decision 6 names one whose act nobody has read "A place
in the life of …". Seen on the screen the same day, the form fails in a list. Of the 612 places held, 485
start with "Where", 75 with "Birthplace of" and 45 with "A place in the life of". The rows start alike, the
person stands in the middle, and a long name is cut before what happened there. The order by name is an
order by the first word of the form, so where somebody was born and where they lived stand apart.

A traveller looks for the person first, and asks what happened there second.

## Decision

1. **The title starts with the person's name, then a colon, then what they did there as a normal phrase.**

   | Case | Title |
   |---|---|
   | One act | **Ada Lovelace**: lived here |
   | Several acts, in the order of a life | **Elin Pelin**: lived, worked and died here |
   | Several people who did the same | **Paul Cézanne** and **Paul Signac**: lived and worked here |
   | People who did different things | **A**: born here; **B**: lived here |
   | A spot near the place | **Alfred Hitchcock**: born near here |
   | Nobody has read what happened | **Rigas Feraios**: spent time here |
   | A place with a name of its own | **Isaac Newton**: born here (Woolsthorpe Manor) |

   People who did different things are parted by a semicolon, since a name holds commas of its own: "Robert
   Gascoyne-Cecil, 3rd Marquess of Salisbury".
2. **The person's name is in bold and the rest is not.** Where no markup is shown, the search, the browser's
   title and a screen reader among them, the same words stand as plain text. Inside a sentence the title reads
   as a phrase, bold whole as any name there: "Is **the place where Ada Lovelace lived** in Westminster, or in
   Camden?". A place with a name of its own is that name: "Is **Woolsthorpe Manor** closed?".
3. **A list of the kind is ordered by the title,** so by the person, and one person's places stand together.
   A title too long for a row takes a second line there, since what is cut first is what they did.
4. **The rest of ADR-0281 stands:** the title names no plaque and no house, it is made from the facts held,
   a name a curator writes stays, the place's own name follows in brackets, and a place with no act read
   stands under no type.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Keep the form of ADR-0281 | Every row starts alike, and a long name hides what happened. |
| A sentence: "**Antonio Vivaldi** lived here", "**Isaac Newton** was born here" | Nothing but the bold parts the name from the phrase, and with several people it grows long. |
| "**Antonio Vivaldi** · lived" | A middle dot reads as a list of labels, not as a phrase. |
| "**Antonio Vivaldi** · residence" | It repeats the type, which stands under the title already. |
| Send the title as parts from the server | A visit, the search and a linked place carry the name alone, and each would need the parts beside it. |

## Consequences

**Positive:**
- The eye runs down a column of people.
- One person's places stand together in a list.

**Negative / Trade-offs:**
- The bold part is read off the title's words. A name somebody writes in the very same form is drawn the
  same way. None of the names the catalogue held on 2026-12-22 was in it.
- A place keeps the name stored for it until the source's next run, so both forms are recognised. Under this
  kind the new title shows at once. The search and the map of every kind show the old one until that run.

## References

- Related ADRs: ADR-0277, ADR-0279, ADR-0280, ADR-0281
- Related docs: `docs/tech/experiences.md` § Famous people's places, `docs/tech/interface-writing.md` § 14
- PR / issue: #3369, #3349, #3332
