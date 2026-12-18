# ADR-0246: A no to lying within is a pair's answer, and a claimed part is counted by no list

**Date:** 2026-12-07
**Status:** Accepted — decision 3 narrowed by [ADR-0255](0255-a-places-shape-follows-what-it-holds-never-the-order-it-arrived-in.md): a whole already an area or none no longer keeps that shape; its shape follows the parts, outline and line it holds; decision 3 narrowed by [ADR-0269](0269-a-curator-certifies-a-groups-complete-list.md) for explicitly certified groups
**Built by:** #2652, #2842, #2847, #3157, #3158
**Narrows:** [ADR-0232](0232-a-place-holds-its-ground-each-sources-geometry-is-its-records-and-the-point-tables-go.md)
decision 6 (where a curator's no is kept, and which places are an area type); decision 3 says what
a part a Wikidata statement or a curator claims changes

---

## Context

ADR-0232 decision 6 derives "lies within" from geometry: the Alexander Column stands on Palace
Square, and a visit to the column counts the square. It keeps a curator's no to a pair in a column
of its own (`refused_at`), and leaves the area types to the pull request that builds it.

[ADR-0225](0225-the-catalogue-has-one-model-of-records-sources-time-relations-works-regions-and-visits.md)
decision 22 holds every answer about two places in one store, the near-places pair and its answer
(`experience_merge_proposals`). A second store for "not within" would be a second answer to the
question "what are these two places to each other", which the history and its take-back would have
to know about too.

A pair's answer *two places* is also given for another reason: two places whose names are alike.
Saint Basil's Cathedral and the Moscow Kremlin, or Saint Basil's and Red Square, are two places by
their names, and Saint Basil's still stands on Red Square. A *two places* given to the names'
question cannot keep the cathedral off the square.

ADR-0225 decision 20 lets a Wikidata statement or a curator make a part. Before this change a whole
with any part was counted "k of N" over its parts, and a World Heritage site with any part had no
pin of its own. The Town Hall and Roland on the Marketplace of Bremen, which Wikidata says has the
Roland as a part (`P527`), would have read "1 of 1" after a visit to the Roland and lost its own
point. The site has no list of parts to count against: Wikidata names two of the marketplace's
buildings, and the World Heritage list names none.

## Decision

**1. A curator's no to a place lying within another is the pair answered *two places*, found by the
question of lying within** (`found_by` = `within`). It is written from the inner place's card
(`POST /api/experiences/:id/lies-within/:outerId/refuse`), under both places' locks and in the
scope of both, and logged on the lower id's history like any pair answer. Taken back from the
history, the row is deleted, since it was never a question on the review queue, and the pair is
derived again in the same transaction; where the no replaced a *two places* on the names (decision
2), the history row keeps that answer and the take-back gives it back instead. `refused_at` is not
built.

**2. Only an answer given to the question of geometry keeps a pair from lying within**: an open
pair, *one place*, *part of*, and *two places* found by `within` or `outline`. A *two places*
found by the names' rules (`similar`, `words`) does not: Saint Basil's stands on Red Square whatever
the pair's answer about their names. A no to lying within over a pair already answered two places
by its names becomes the within answer, since the curator has now said no to both questions, and
its take-back gives the names' answer back (decision 1).

**3. A part a Wikidata statement or a curator claims makes "Part of X" and counts the visit, and
nothing else.** Only a World Heritage site's listed components count "k of N" (`listedWholeSql`),
and only listed components take a World Heritage site's pin away for its record alone
(`default_shape()`); otherwise a whole is shaped by its parts as ADR-0218 decided, whoever made
them: a `point` that gains parts lying more than a kilometre apart gives its pin up, one whose parts
lie closer becomes an `area` and keeps it, and a whole already an `area` or `none` keeps that
shape, after a curator's pinned shape and the kinds' types. The Roland's card reads "Part of
Town Hall and Roland on the Marketplace of Bremen", a visit to it visits the marketplace, and the
marketplace, whose parts stand close, keeps its pin and reads no count. A whole that holds a serial site is counted
over its leaves, since they are listed components.

**4. The area types that are never the inner place by their point alone** are: any place with a
World Heritage record, an Archaeology place of type `site`, and a `square`; with every whole and
every listed component, as decision 6 says. The rest lies within by its point.

## Consequences

- One store answers every question about two places; the history shows the no ("Palace Square:
  this place is not within it") and takes it back as it takes back any pair answer.
- The near-places pass asks two places drawn with one outline as one place, two or a part
  (`found_by` = `outline`) where their names are not alike; where they are, the names' rule asks
  them as before.
- A whole a statement makes is not a serial site: no "k of N", and its pin is lost only as any
  whole's is, by parts that lie more than a kilometre apart (decision 3). A part claim
  that would close a loop, or names a whole another place was merged into (ADR-0203: a place made
  of parts is never merged), writes no record.

## Alternatives considered

- **`refused_at` on a lies-within table, as ADR-0232 decision 6 said.** A second store of answers
  about two places, with its own take-back and history line; rejected for decision 22's one store.
- **Every *two places* blocks.** Simpler, and wrong on the ground: Saint Basil's would lose Red
  Square because a curator said it is not the Kremlin.
- **Count every whole "k of N".** Bremen's "1 of 1" and Museum Island's "3 of 3" over the museums
  Wikidata happens to name tell the traveller a completeness no list stands behind.
