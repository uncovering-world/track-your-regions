# ADR-0281: Famous people's places are a kind, named by what happened there

**Date:** 2026-12-22
**Status:** Accepted — decision 1 narrowed by [ADR-0293](0293-a-famous-persons-place-is-found-by-their-life-or-by-the-house-that-keeps-it.md): a kept house of a person on neither list enters too, and by [ADR-0294](0294-a-photo-says-what-a-marker-without-words-marks-and-a-place-of-study-alone-is-out.md): a place where the person only studied is out; decisions 3 and 6 narrowed by [ADR-0289](0289-a-famous-persons-place-is-titled-by-the-person-then-what-they-did-there.md): the title starts with the person, then says what they did there; decision 7 narrowed by [ADR-0331](0331-a-place-with-a-name-of-its-own-is-shown-by-it-and-only-a-list-is-by-the-person.md): a place with a name of its own is shown by it
**Narrows:** [ADR-0277](0277-a-marker-of-a-famous-persons-life-enters-on-the-persons-fame.md) decision 1, [ADR-0153](0153-a-field-belongs-to-the-place-or-to-one-kind.md) decision 1, [ADR-0280](0280-a-famous-persons-marker-says-when-they-were-there-in-a-list-too.md) decision 4

---

## Context

ADR-0277 put the markers of famous people's lives into Monuments & memorials and named each after the
marker. Of Vienna's 73 monuments and memorials, 69 are now such rows, six of them *Franz Schubert plaque*.
A traveller learns from the name neither what the place is nor why to go there.

A plaque is not what a traveller comes for. They come because Schubert was born there, or because Einstein
lived there. Often no building is left: Einstein's home at Haberlandstraße 5 in Berlin was destroyed in the
war, and a board and a stone mark the spot. The same interest leads to house museums, which nobody would
look for among memorials.

What others do is divided. ICOM's committee for house museums separates *personality houses* from *historic
event houses*. France labels *Maisons des Illustres*. The National Park Service of the United States keeps
both under *national historic site*. The coverage surveys file 60 entries under a proposed kind of famous
people's places in 25 regions, nearly all of them houses and house museums.

None of the 610 markers held is a place of another kind today (counted 2026-12-22). House museums will be:
one is often a history museum too.

## Decision

1. **Famous people's places is a kind of its own.** It holds a place where a person of ADR-0277's two lists
   was born, lived, studied, worked or died. How the place is known is evidence for it and no part of what
   it is: a plaque, a board, a stone, a museum, a house that stands. The rest of ADR-0277 stands.
2. **Monuments & memorials keeps what was raised to remember a person or an event,** the site of the event
   included: Checkpoint Charlie. A place is in both kinds where a monument stands on the spot, as the
   National McKinley Birthplace Memorial does. A plain plaque on a wall is no monument.
3. **The name says what the place is in the person's life:** "Birthplace of Franz Schubert", "Where Albert
   Einstein lived", "Where Falco worked". It never names an object, neither the marker nor a house. The
   place's common name follows in brackets where it has one: "Birthplace of Franz Schubert (Schubert
   Geburtshaus)".
4. **The name is made from the facts held,** the person and what they did there. A curator corrects the
   fact, and the name follows at once with no question of its own. A name a curator writes stays.
5. **The types are what happened:** birthplace, residence, place of study, workplace, place of death. A place
   where two of them happened is found under both.
6. **A place whose act nobody has read is "A place in the life of …"** and stands under no type. There are
   41 such markers, and nearly all of them mark a home, a school or a workplace in words the reading
   missed: "Julius Robert Oppenheimer, Physiker, 1926-1927".
7. **A place's name may differ by kind.** ADR-0153 makes the name the place's. In this kind it is the
   kind's, since it answers another question than the place's own name does. Every other kind keeps showing
   the place's own name. This is built with the first places that another kind holds too, the house museums.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Leave them in Monuments & memorials, better named | Schubert's birthplace and Checkpoint Charlie are not one list to a traveller, and a house museum is no memorial. |
| One kind of historical places, for people and events | It mixes the same two. People's homes are sought by the person, sites of events by the event. |
| A type *plaque* within a kind | It sorts places by what is screwed to the wall. |
| "Home of Albert Einstein" | It promises a house. This one is gone. |
| Keep the common name first, and what happened on a line below | In a list and on the map the name is what is read. Outside this kind the common name does come first. |
| Keep the 41 with no act read in Monuments & memorials | It would file Oppenheimer's Göttingen under memorials because of a gap in the reading. |

## Consequences

**Positive:**
- A list of the kind says where each person was born, lived and worked, with nothing opened.
- Monuments & memorials is about monuments again: four in Vienna, where it listed 73.
- House museums and places with no marker have a kind to enter.

**Negative / Trade-offs:**
- Two places of one person and one act carry the same name. Their years, on the line below, tell most of
  them apart (ADR-0280).
- Once names differ by kind, every screen that shows a place has to know in which kind it shows it.

## References

- Related ADRs: ADR-0131, ADR-0277, ADR-0279, ADR-0280
- PR / issue: #3333, #3332
