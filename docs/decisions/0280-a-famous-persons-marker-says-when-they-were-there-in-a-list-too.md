# ADR-0280: A famous person's marker says when they were there, in a list too

**Date:** 2026-12-22
**Status:** Accepted — decision 4 narrowed by [ADR-0281](0281-famous-peoples-places-are-a-kind-named-by-what-happened-there.md): the name says what happened, and the line under it only when, and by [ADR-0290](0290-a-famous-persons-place-says-who-they-were-in-wikidatas-words.md): the line says who they were too

---

## Context

A marker of a famous person's life is named by the person and what it is (ADR-0277): *Franz Schubert
plaque*. In a list nothing else tells one from another. Of the 610 markers the first run offered, 201 share
a name with another. Vienna lists six *Franz Schubert plaque*: the schoolhouse where he
helped his father, the garden where he wrote a song, the house he died in, and three more.

The card says what happened there (ADR-0279), but a reader has to open each one. The act alone is not
enough for the list: four *Kurt Gödel plaque* in Vienna all say he lived there. The inscriptions tell them
apart by the years.

Reading the years by a pattern alone fails on whose they are. "Dr. Theodor Herzl (1860-1904)" is a life,
"1896 bis 1898" beside it is his stay in the house. A marker names the year of its unveiling too.

Measured on 2026-12-22 on jev-1.16.0, over the 613 inscriptions of the markers held:

- Two more questions, asked together with the six of ADR-0279, pick among the years written in the
  inscription. On 70 drawn at random and read by hand, two were wrong: Salvador de Madariaga's two stays in
  Oxford, 1929–1931 and 1940–1973, came back as one, and Dietrich Bonhoeffer's "1933-5" lost its end. The
  years offered now hold such a short end.
- 494 of the 613 name at least one year surely enough. Every one of the 31 with a last year alone was read
  by hand, and so were the 38 least sure.
- Of the 252 inscriptions whose person has another marker, 10 stay alike by the acts and the years.
- The acts themselves came back differently on 9 of the 613 from the reading ADR-0279 measured, all near
  the line of 0.6. Three now read the inscription better, and six lost an act or a *near* it says.

## Decision

1. **Jev picks the years, and only from those the inscription writes.** Code finds the years in the text,
   the short end of a span included ("1904-08", "1933–5", "1835/36"). Jev is asked in which of them the
   person was first at the place and in which last, or that none is said. A year no one wrote cannot come
   back.
2. **Each year counts at 0.6 or more, on its own.** With only the last one sure, the line says "until 1903".
   A birth alone keeps no later year, and a death alone no earlier one.
3. **The questions go in the one call of ADR-0279,** so its decision 1 now reads as eight questions, and
   the acts are asked again once under the new version.
4. **The line under a marker's name in a list says what happened and when:** "Died here in 1828", "Lived
   and worked here, 1818–1825", "Here, 1832–1833". The card's line carries the same years. A marker that says neither
   an act nor a year has no line.
5. **The line is worded when it is read, from the acts and the years the place holds.** It is no subtitle of
   the place's own, so a curator's correction of an act moves the list and the card together. A subtitle a
   curator writes stands in its place.
6. **A curator corrects the years where they correct the acts,** and the rule of ADR-0279 decision 6 holds
   for both.

## Alternatives Considered

| Alternative | Pros | Cons | Why rejected |
|---|---|---|---|
| Name the marker by its street | Every name differs | Few markers carry an address, and an old one is not today's | The data is not there |
| The first words of the inscription | Nothing is read | Bulgarian or Georgian tells most visitors nothing, and most begin with "In this house" | Does not tell them apart |
| Years by a pattern alone | No model | Takes the years of a life for a stay | Wrong on most inscriptions with a birth and a death |
| Store the line as the place's subtitle | One field, every screen shows it already | A curator's change of an act leaves the old line standing, and the edit form offers our words as theirs | Two truths |
| A call of its own for the years | The acts would not be asked again | Sends each inscription twice for good | One ask is simpler, and the change it made is small |

## Consequences

**Positive:**
- A traveller tells the six Schubert plaques apart without opening them.
- About 4 cents to ask all the markers again, and nothing after that.

**Negative / Trade-offs:**
- Two stays at one place are said as one span: Fyodor Dostoevsky's house in Saint Petersburg, 1846 and
  1878 to 1881, reads "1846–1881". The inscription on the card says it whole.
- Ten markers in 252 still look like another in the list.

## References

- Related ADRs: ADR-0277, ADR-0279
- PR / issue: #1884
