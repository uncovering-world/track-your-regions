# ADR-0318: A place of worship's type follows its rule without a curator

**Date:** 2026-12-24
**Status:** Accepted
**Issue:** [#3375](https://github.com/uncovering-world/track-your-regions/issues/3375)
**Narrows:** [ADR-0193](0193-public-art-files-its-works-under-eight-types-and-a-retype-passes-the-gate.md) decision 4

---

## Context

ADR-0193 lets a type moved to another word of its kind's vocabulary pass the gate, for the kinds that
declare one. Places of worship declared none, so a curator was asked about each new type.

The rule that reads the type was corrected twice in December 2026: a building is typed by what it is
today (#3255), and by the class it states itself before one the class tree reaches (#3375). The
preview of 2026-12-23 (log 223) held 88 places for a curator. Every one of them comes from those two
corrections, and none from a change on Wikidata: the five live runs between them asked about the
same 20 places or fewer, and about no new one. Until somebody answers, the Sacré-Cœur in Paris is a
chapel, and a traveller who filters by church does not find it.

All 88 were read against what Wikidata states on 2026-12-24:

| Read as | Places |
|---|---|
| Right | 82 |
| A church by the rule, though its name and a traveller call it a cathedral: the Peter and Paul Cathedral in St Petersburg, the cathedral of Saint-Pons, the ruins of Garðar, the old cathedral of Bragança, the cathedral of the Nizhny Novgorod Fair | 5 |
| A church by a wrong statement of Wikidata: the Herzgruft in Vienna, a crypt | 1 |

The five show a wider gap. 72 more places are filed as churches though their name says cathedral,
because Wikidata states no *cathedral* on them: St Basil's in Moscow, Saint Isaac's in St Petersburg,
the cathedrals of Frankfurt, Brunswick and Casablanca. Many were never a bishop's seat, and no
traveller calls them anything else.

Eight of the 82 change faith, from mosque to church or from cathedral to mosque. All eight buildings
changed hands, and the item dates it.

## Decision

**1. A place of worship's type is written without a curator.** The run declares the kind's
vocabulary on its records and on its result (`typeVocabulary` in `worshipSyncService.ts`), so a new
type passes the gate as ADR-0193 decision 4 has it for the other kinds. A change of faith passes the same way. A
curator's claim on the type stands, and the run's log names every change.

**2. No type is one of this kind's answers, and passes too.** An ashram is a place of worship none
of the kind's words fits. The kind's vocabulary holds `null` beside its words (`TypeVocabulary`).
For a kind that does not list it, a record that proposes no type stays a question.

**3. A church whose name holds the word *cathedral* is a cathedral** (`typeToday`), whatever Wikidata
states about a bishop. Every admitted place it moves was read by name: the five above stay
cathedrals, and the 72 become ones. It reads churches alone, so the Moscow Cathedral Mosque stays a
mosque. A former seat that is not called a cathedral is a church: Westminster Abbey, St Trophime in
Arles.

**4. A correction of the rule is measured on the whole kind before it is merged.** Every place whose
type it changes is read, and one that comes out wrong is a reason to correct the rule. Nobody sets a
type in the database by hand.

## Alternatives Considered

| Option | Why rejected |
|--------|-------------|
| Ask a curator about each, as before | 88 questions with one answer, again after every correction of the rule, and the card stays wrong meanwhile |
| Ask only where the faith changes | Eight questions, all with the answer yes. The item's dates carry the change, and a wrong one is seen in the log and corrected by a curator's claim |
| *Cathedral* for a bishop's seat alone | It is what the word means to a church lawyer. A traveller who filters by cathedral in Moscow looks for St Basil's |
| Keep every former cathedral a cathedral | Westminster Abbey was one for ten years, and no traveller calls it so |
| Give ashrams a word | Four places. A word of its own would be a filter with nothing to choose among |

## Consequences

**Positive:**
- A corrected rule reaches the cards with the next run.
- The review queue holds questions a person has to answer.

**Negative / Trade-offs:**
- A wrong edit on Wikidata can change a type unasked until somebody corrects it: a mosque may read
  *Church* on its card. A curator's claim stops it for that place.
- The Herzgruft is filed as a church for as long as its item says *church building*.
- The word looked for is the English one. A great church called by another word is typed by its
  classes alone: Altenberger Dom and Ulm Minster stay churches.
- A church called a cathedral by habit alone is one too: the Cathedral of Our Lady of Lourdes in Canela,
  "not a true cathedral" by its own description.
- A place a curator put back against a refusal is filed anew only where the refusal names its type:
  one held in a museum, one never built. A place that fell below the line and was put back keeps the
  type it had, since its refusal carries none. On 2026-12-24 a curator had put back no place of worship.
- Archaeology still declares no vocabulary: one question in five runs gives no measurement to decide on.
