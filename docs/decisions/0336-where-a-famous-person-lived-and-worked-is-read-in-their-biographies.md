# ADR-0336: Where a famous person lived and worked is read in their biographies

**Date:** 2026-12-27
**Status:** Accepted

---

## Context

*Famous people's places* finds a place by a plaque (ADR-0277) or by the article about a house (ADR-0293, ADR-0300).
Neither names the studio in Montmartre where Picasso painted, the Petit Trianon of Marie Antoinette, or Gatchina, where
Alexander III lived. The article about the person names them, and links them.

A biography links many buildings that are no part of the life: a cathedral with a relic, a museum with a portrait, a
fortress an army took. The Russian articles of 90 people of the world list link 486 buildings, 5.4 a person. Of these, 300
were put to Jev and the answers read by hand on 2026-12-27:

| | Pairs |
|---|---:|
| Taken as a place of the life | 51 |
| Right | 43 |
| On the line: a legend, or a part beside its whole | 7 |
| Wrong | 1 |
| Right ones missed, among 60 drawn from the 213 pairs the first form left far below the line | 3 |

Two faults of the first form were repaired for these figures. An article links a building once, so a later paragraph that
names it without a link was not sent: the Tower for Anne Boleyn. And a link can lead to another place of the name: an
article on Vlad the Impaler means Visegrád in Hungary and links Vyšehrad in Prague.

Of the 43 right pairs of the first form, 28 were news to the catalogue. In 10 it held the place without the person,
and in 18 it held no such place.

## Decision

1. **The people are the 500 of the world list.** The local lists wait until these are read.
2. **The texts are taken from Wikipedia's monthly multistream dumps,** never from the live site. An index says where in
   the file an article stands, so only the blocks that hold these people are read, by byte range: some 3 GB, where the
   search index of the same editions is over 100 GB. ADR-0300 turned the XML down for houses, since its text has to be
   rendered. Here the links are what is looked for, and a paragraph is stripped to words.
3. **Ten editions are read, and each person's two longest articles are kept,** by letters and not bytes, whatever the
   person's own language. English and Russian together named 35 of 43 places of the reference, English alone 27.
4. **A candidate is a linked building or site with a point.** Redirects are followed. Countries, towns and islands,
   streets, squares, monuments, tombs and cemeteries are none.
5. **Jev is asked in one call** whether the text means this very place, what ties the person to it, and which of five acts
   it tells: born, lived, worked, studied, died. It is sent the place's kind, town and country, up to five paragraphs that
   name the place, linked or not, and the one after the first.
6. **A place is taken** where it is this very place (at least 0.5), a part of the life went on there (at least 0.5), and an
   act other than studying is told (at least 0.6). A visit, a grave, a museum about them and a building they only ordered
   are none.
7. **A place held already gains the person,** and stays one place with one visit. A place nobody holds enters as a
   famous person's house does, by the same source.
8. **No answer is asked twice.** It is kept with the words it was given for, as the houses' are.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| The live site | Some 5,000 requests, and Wikipedia refused at one every 0.8 seconds (ADR-0101). |
| The weekly search index | It lists an article's links apart from its text, and has to be read whole. |
| Every linked building, unasked | About five in six are no place of the life. |
| Ask a curator about each | Some 390 questions for one language, nearly all of which would be answered yes. |
| The article in the person's own language | The longest is often another: Mozart's is in German, Beethoven's in French. |

## Consequences

**Positive:**
- For one article a person, some 390 places of a life, about 250 of them news. The figure is carried over from 90 people.
- Where somebody worked is found, not only where a plaque hangs.

**Negative / Trade-offs:**
- About a quarter of the places a biography links to and tells of are still missed.
- A legend can pass as a fact: the Holy House of Loreto.
- A full reading of one article a person costs about 0.26 USD at Jev, and of two about 0.50.
- Wikimedia calls the XML dumps of a wiki's own run deprecated. Their replacement has no index into an article, so this
  way ends if they do.

## References

- Related ADRs: ADR-0101, ADR-0277, ADR-0281, ADR-0293, ADR-0300, ADR-0309
- Related docs: `docs/tech/dumps.md`, `docs/tech/experiences.md` § Famous people's places
- PR / issue: #3384
