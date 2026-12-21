# Whose life places a traveller would look for (2026-12-22)

A plaque where a famous person lived is little known itself, so it has to enter the catalogue on the
person's fame (#1884). This report measures how to decide who is famous enough, and what a marker says
happened at its spot. The rule it led to is
[ADR-0277](../decisions/0277-a-marker-of-a-famous-persons-life-enters-on-the-persons-fame.md).

**Data:** the Wikidata dump of 2026-12-07; Wikimedia's page views for December 2025 and March, June and
September 2026; the development database's OpenStreetMap layer and its copy of English Wikivoyage. Every
read was read-only.

## Summary

- **No ranking by readers gives a place its own people.** Over 21 areas, a local would accept 4 of the
  lists such a ranking makes.
- **Whom a place honours does better.** It finds 86 of 117 names from banknotes and guides, against 45.
- **Known everywhere is measured across ten parts of the world,** so English readers alone lift nobody.
- **An inscription has to be read, not searched for words.** Jev reads 44 of 45 right.
- **The markers are European** whatever the list: 124 of 127 and 484 of 487.

## Who a place would call its own

The pool is 19,410 people with 40 or more Wikipedia articles. Each method was first drawn over the world:

| Method | People | Europe's share | Why not |
|---|---:|---:|---|
| 150 or more Wikipedia editions | 219 | 57 % | A footballer with 182 editions is read in 3 of them |
| Ten per country of citizenship | 2,957 | 47 % | Wikidata names 596 dissolved states as citizenships |
| Ten per country of birth, by editions that are read | 1,183 | 36 % | It needs a list of countries, and any such list is contested |
| Ten per Wikipedia language, by its readers | 1,339 | 39 % | The Philippines, Nigeria and India read in English |
| Ten born within 300 km, or three within 100 km | 2,655 | 31 % | Locals reject it: see below |

The last one needs no division of the world. Its lists were judged as a local would judge them, over 21
areas from Slovenia to Kerala: accepted in 4, grudgingly in 6, rejected in 11. Slovenia keeps nobody, since
Trieste and Carinthia are near. Scotland loses Burns, who ranks 35th within 300 km of his birthplace.

**Honour near home** was measured instead: the places within 300 km of a person's birthplace, more than
200 m apart, that honour them. These are OpenStreetMap's monuments, busts and plaques (graves and
Stolpersteine left out), Wikidata's monuments that commemorate or depict them, and the streets, schools and
airports named after them. The check is 117 people from banknotes and from a guide's first five, born in the
21 areas. Every row includes the 219 people of 150 or more editions.

| Rule | People | Of the 117 |
|---|---:|---:|
| Ten within 300 km and three within 100 km, by readers | 2,616 | 45 |
| Honoured at 2 or more places, OpenStreetMap only | 3,118 | 72 |
| Honoured at 3 or more places, all sources | 4,750 | 86 |
| Honoured at 2 or more places, all sources | 6,053 | 92 |

In the last three, areas where fewer are honoured were filled up by readers. ADR-0277 drops that filling,
which leaves 2,719 local people beside the world list.

## Who is known everywhere

38 Wikipedia editions are grouped into ten parts of the world: English, Western Europe, Northern Europe,
Iberia and Latin America, Eastern Europe, the Middle East, South Asia, East Asia, South-East Asia, Africa.
In each edition people are ranked by the median of the four months. A part's rank is the median of its
editions' ranks, and a person's score is their third-worst part. Robert Burns comes 2,360th.

The median of four months does not remove a recent death: 23 of the first 500 had died within two years,
Charlie Kirk 57th and Diogo Jota 150th among them.

## Who is left out

Wikidata's *convicted of* cannot decide it. It names Jesus, Galileo, Joan of Arc and Alan Turing. The first
542 of the ranking were read by hand, and Jev was asked the same question of each. It agreed on 38 of the 42
people read as villains by hand. It then read the 2,735 people honoured near home: 10 villains, 62 disputed.

What a guide does with a person's places tells the disputed apart. English Wikivoyage lists no home, museum
or tomb of Adolf Hitler. It sends visitors to Lenin's house museums, Mao's birthplace in Shaoshan, Trotsky's
house in Mexico City and Stalin's birthplace in Gori.

## What a marker says

OpenStreetMap holds 467 plaques, stones, steles and tablets that name one of the 500, and 1,315 that name one
of the local people. 308 and 826 carry an inscription.

A search for *lived*, *born*, *worked* and their like in 12 languages fails both ways. It takes a García
Márquez quotation ("La vida no es la que uno vivió") for his home, and misses "Jane Austen went to school
here" and Göttingen's "Carl Friedrich Gauss 1808–1816".

Jev was asked one closed question with three answers. The wording was settled on the world list:

| Answer | World | Local |
|---|---:|---:|
| The marked place was part of the person's life | 137 | 523 |
| The person was there only briefly | 98 | 82 |
| The person is merely honoured there | 73 | 221 |

On 45 random *life* answers of the local list, which the wording had not seen, 44 were right. The wrong one,
"1253" for King Mindaugas, stood at 0.31. At 0.6 or more, one per person within 150 m, they make:

| List | Life places | People |
|---|---:|---:|
| World | 127 | 76 |
| Local | 487 | 380 |

## What this does not show

- The 648 markers with no inscription were not read. Einstein's stone at Haberlandstraße 8 is one.
- Honour is recorded best in Europe, and a banknote is itself an official honour, so the check favours it.
- The 45 answers were judged by one reader, from the inscription and not at the place.
- The guide is one edition in one language.
- The scripts and their extracts are on the development host, not in the repository.
