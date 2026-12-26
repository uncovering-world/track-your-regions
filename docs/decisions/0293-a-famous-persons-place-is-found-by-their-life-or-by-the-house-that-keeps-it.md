# ADR-0293: A famous person's place is found by their life, or by the house that keeps it

**Date:** 2026-12-22
**Status:** Accepted — decisions 3 and 6 narrowed by [ADR-0299](0299-an-article-about-a-house-is-read-once-for-everybody-it-names.md), decision 4 by [ADR-0300](0300-an-article-about-a-house-is-read-from-wikimedias-weekly-search-index.md), decisions 2 and 3 by [ADR-0317](0317-a-house-is-given-to-a-person-only-where-its-article-means-them-and-no-namesake.md), decision 3 by [ADR-0327](0327-a-house-tells-of-a-life-and-not-of-a-post.md) and [ADR-0328](0328-a-house-of-somebody-on-no-list-has-to-draw-a-traveller-for-them.md); decision 7 narrowed by [ADR-0331](0331-a-place-with-a-name-of-its-own-is-shown-by-it-and-only-a-list-is-by-the-person.md): a place with a name of its own is shown by it

---

## Context

Famous people's places (ADR-0281) holds only what a marker on a wall led to: 611 places, none in Cairo or
Delhi. A traveller goes to such a place for the house, the street and how the person lived. A marker is
one way to find it.

What was measured on 2026-12-22 (#3349):

- **A person's own data names buildings.** Wikidata's statements on birth, death, residence and work place
  445 of the 3,219 listed people in 506 buildings. 114 of these stand outside Europe.
- **They are not the places guides name.** The coverage surveys file 60 places under this kind. A person's
  statements, together with an earlier measure of buildings, find 3 of them.
- **A house's item seldom says whose it was.** 31 of the 51 surveyed places with an item link no person:
  Finca Vigía, Yasnaya Polyana. The person is named in the article alone.
- **A class says little.** Of 120 museums and houses drawn from 3,808 whose class or words suggest a home, 42
  are known as a place of somebody's life. A *house museum* is one about half the time.
- **Many are of people who are not on the lists.** 23 of the 42: Mao Dun, Osamu Dazai, Hayyim Nahman Bialik.
  Mikhail Bulgakov and Lu Xun, whose museums the surveys name, are not on them either.
- **The article's own words tell whose it was.** Jev was asked of each person an article links whether the
  place was part of their life. On the 120, read by hand before the question was written, it admits 37 of the
  42 at 0.6 and names the right person at each. It also admits 9 of the other 78. Three of those are homes
  known for something else (Hever Castle), and two are rebuilt where the person's house stood.
- **It finds what guides name.** Of the 52 surveyed places that are no tomb, the article's opening admits 26
  under decision 3, Casa Azul, Yasnaya Polyana, Finca Vigía and Bulgakov's flat among them. Six more have no
  item and seven no article that could be read.
- **Reading further helps for some.** The first 4,000 characters, read where the opening admits nobody, add the
  Keats-Shelley House and Lu Xun's museum. They also add a director who filmed in Palazzo Viti and a historian
  who filmed a series in Bristol's Georgian House. Taken as decision 3 has it, they bring the surveyed
  places to 28. Of the 120 they bring 40 in: 31 were read as lived in, 4 the hand reading of the opening had left
  unclear, 2 are rebuilt on the spot, 1 is a home the opening does not tell of (Harvington Hall), and 2 are
  wrong (the Royal Palace of Genoa, the Ramones Museum).
  The last limit was chosen on these same places, so a run's first list is read before it is trusted.
- **Which articles are read decides as much.** Museums and houses chosen by class alone hold 21 of the 52. The
  pool of decision 4 has 10,599 articles and holds 25 of the 28 that the reading admits. Lost are the Bishop's
  Palace in Kraków, the Indira Gandhi museum in Delhi and Jorge Amado's house in Salvador.
- **Markers cannot fill the kind.** A list of whose places a traveller would seek was made by hand for Vienna,
  London, Mexico City, Moscow, Saint Petersburg and Berlin (#3362). Of its 186 people worth going for, 40 are
  held, and 64 would be if everybody on a marker entered. 149 of their 213 places can be entered.

## Decision

1. **A second source fills the kind, keyed by the place's Wikidata item.** Famous people's markers stays as
   it is, keyed by the map's object.
2. **A place enters by the person's life** when a statement of a listed person names it as where they were
   born, died, lived or worked, and it is a building with a coordinate.
3. **A place enters by the house** when its own Wikipedia article says that it was part of the life of a
   person the article links. For a listed person that is enough. For anybody else the house itself has to
   have an article in three or more Wikipedias. This narrows ADR-0281 decision 1: the kind is no longer held
   to the two lists. A wall with a marker has no fame of its own, and a house kept for visitors can have.
   The article's opening is read first. Where it admits nobody, its first 4,000 characters are read, and they
   admit a listed person, or somebody the place itself is named after. A tomb is no such place.
   Jev reads the article, one closed question for each person it links and names in the text read: part of
   their life, made or owned by them, about them elsewhere, or none of these. A listed person is found in the
   text by their name and needs no link. Links are asked only of a house with three or more Wikipedias. "Life" at 0.6 or more admits,
   as ADR-0277 decision 5 has it for an inscription. An answer is kept by the article's text, so a text that
   did not change is not asked again. Where a listed person is among those admitted, the place is named for
   the listed ones alone: Sabarmati Ashram is Gandhi's, though his family lived there too.
4. **The articles read are those that may be a home:**
   - English Wikipedia's categories of biographical and literary museums, historic house museums, birthplaces
     and homes;
   - an item of a house museum's class, or with a word for a home in its name or description, with three or
     more Wikipedias;
   - a museum, or an item with such a word, that holds a listed person's surname. A surname that 120 items or
     more hold says nothing and is left out;
   - the buildings of decision 2.

   They are read live and kept by revision, so a later run reads what changed. This is an exception to
   ADR-0101 decision 1, which takes a read of more than 50 requests from a dump: no dump held here carries the
   text of an article.
5. **Only the world list gives the badge.** A house of a person who is on neither list carries none.
6. **One person's marker and house within 150 m are one place.** The house gives the place its record, and
   the visits stay.
7. **The name in this kind is computed when it is shown and is not stored:** the title of ADR-0289,
   then the place's own name in brackets, "Isaac Newton: born here (Woolsthorpe Manor)". The place keeps its own
   name, and every other kind shows that. This is how ADR-0281 decision 7 is built.
8. **The place is the spot, and a building pulled down does not end it** (the maintainer, 2026-12-22). The
   value is not in the building, unless it is a house museum, but in the place where the life happened. The
   house Einstein lived in in Berlin is long gone, and people still walk in that quarter. So in this kind:
   - no run reads that a building ended. Where the place stands in another kind too, that kind reads the end for
     its own list, and the place stays open here. This narrows ADR-0217 decision 5: a place this kind
     offers is not gone by its building's end;
   - a museum that has closed is still a place of this kind;
   - no curator is asked whether a spot is gone or closed. Whether it is closed is asked only of a place
     one enters: one whose own item an OpenStreetMap object with opening hours carries. The question names the
     house;
   - the card does not say yet that the house is gone. What stands there today is a later slice.

   A curator's own word that a place no longer stands holds here too, since no run writes over it.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| The person's statements alone | They find 3 of the 60 places the surveys name. |
| Every house museum by its class | About half of those read were nobody's home: town houses, manors, a cave dwelling. |
| Hold the kind to the two lists | It leaves out Bulgakov's flat and Lu Xun's house, which guides name. |
| Anybody's house, however little known | Every small town keeps one. Of the 23 off the lists, 13 have an article in one or two Wikipedias. |
| End the place with its building, as every other kind does | A traveller who seeks Einstein's Berlin loses the quarter he lived in, though they can walk there today. The case for it is strong: someone who comes to the door of a house that is not there feels misled, and the card does not warn them yet. The title says "lived here" and promises no house, and the later slice gives the warning. |
| Store a name for each kind | The name follows from facts already held, and a second copy has to be kept in step. |

## Consequences

**Positive:**
- The kind reaches places no marker leads to, in Asia, Africa and the Americas too.
- A curator who corrects whose life it was, or what happened there, corrects the name in the same step.

**Negative / Trade-offs:**
- Until the card says what stands there today, a traveller learns only on the spot that a house is gone.
- Three Wikipedias is a line drawn on 23 places. The Senghor museum in Dakar and Amália Rodrigues's house in
  Lisbon fall under it, and a curator adds such a place by hand.
- About half of what guides name is still missed. The code finds 26 of the 52, Tolstoy's house in Khamovniki
  among them: the others are a house with no article, one outside the pool, or one whose article does not say
  that its person lived there (Jan Matejko's manor in Kraków). A curator adds such a place.
- The first run makes about ten thousand requests of Wikipedia, one at a time: 631 for the openings of 11,776
  articles, and some 7,800 for whole articles, which the service gives one a request, since the opening
  admits nobody at two places of three. Measured on the 120 places and scaled to the list. A later run asks
  about 250 times which articles were edited, and reads those.

## References

- Related ADRs: ADR-0277, ADR-0279, ADR-0281, ADR-0101, ADR-0214, ADR-0217, ADR-0267
- PR / issue: #3349, Epic #3332
