# EXPERIENCE TYPE & SIGNIFICANCE MODEL

How experiences and treasures are classified by **what kind of thing they are** and **how significant they are**. Two orthogonal axes applied consistently across the experience system.

The words this document uses are the ones [ADR-0045](../decisions/0045-a-traveller-browses-by-kind-a-source-is-how-a-kind-is-filled.md) decided and the glossary in [`experiences.md`](../tech/experiences.md#glossary) maps onto the code:

| Word | Meaning |
|---|---|
| **Kind** | What a traveller browses by — what they would call the thing in front of them: a World Heritage site, an art museum, an archaeology museum, a monument. Each kind is its own list, pin colour and count |
| **Source** | A list we read to fill a kind — the UNESCO API, a Wikidata query. Not something a visitor sees |
| **Type** | A distinction *inside* a kind whose members a traveller still browses together — cultural, natural or mixed for a World Heritage site; sculpture, religious statue, equestrian statue, fountain, street art, clock, installation and land art or roadside giant for public art; cathedral, church, chapel, baptistery, monastery, mosque, temple, shrine, synagogue, sacred mountain or holy site for a place of worship (`@tyr/shared/placeTypes` holds every kind's list); site or museum for archaeology. A kind whose members a traveller would want as separate lists has no types: they are kinds |
| **Treasure type** | What kind of thing a treasure inside a venue is — an artwork, a species. Independent of the venue's kind and type |

---

## Why This Exists

The experience system will hold dozens of kinds (art museums, archaeology museums, food, wildlife, films, etc.). Within some kinds, experiences vary by **type** — a cultural World Heritage site and a natural one — and within every kind by **significance level**: the Louvre and a small-town gallery are both art museums but carry different weight.

We need a lightweight, consistent way to express both dimensions without creating an unmanageable tag soup — and without turning distinctions a traveller browses separately into filters inside one list. A natural history museum and a contemporary art gallery are both "museums" to a dictionary; to a person who wants one and not the other they are two kinds, which is why they are two lists rather than two types of one.

Parallel: UNESCO World Heritage already uses this pattern — every site is typed as Cultural, Natural, or Mixed, and separately assessed for significance. We adopt the same principle, for the kinds where it applies.

---

## Axis 1: Type

A type is a distinction *inside* a kind whose members a traveller still browses together. It is a **closed vocabulary per kind** — no shared mega-enum — and where a kind has one, every object of that kind carries one value from it. Type also applies independently to treasures inside venues — see [`EXPERIENCES-OVERVIEW.md`](EXPERIENCES-OVERVIEW.md) for the two-level type model.

### Key rules

- **A kind decides whether it has types at all.** The test is the traveller's: would a person who wants one of these still want to see the others in the same list? A cultural and a natural World Heritage site, yes — one list, a chip and a filter. An art museum and an archaeology museum, no — two lists, so two kinds and no type ([ADR-0045](../decisions/0045-a-traveller-browses-by-kind-a-source-is-how-a-kind-is-filled.md) decision 1). "Museums" is not one kind with a type chip. That `museum` is one of Archaeology's two types is the same rule read the same way and not an exception to it: what the museum is a type of there is *archaeology*, beside the dig, because a traveller planning Egypt wants Saqqara and the Egyptian Museum on one list ([ADR-0058](../decisions/0058-archaeology-is-one-kind-of-sites-and-museums.md) decision 1).
- Where a kind has types, the vocabulary is **closed and its own**. Types are designed for **filtering inside the kind** — tap "Natural" in World Heritage and get the natural sites — and for the chip on the card.
- One value per object, except in Famous people's places, which holds a place under each thing that happened there. A kind without types stores none.

### The vocabularies that exist today

| Kind | Types | Notes |
|---|---|---|
| World Heritage sites | `cultural`, `natural`, `mixed` | UNESCO's own classification, carried through from the source |
| Public art | `sculpture`, `religious-statue`, `equestrian-statue`, `fountain`, `street-art`, `clock`, `installation`, `roadside-giant` | What the work is, read from Wikidata's classes (ADR-0193): a public clock with a show as a clock, a fountain before a sculpture, a mural as street art, Christ the Redeemer as a religious statue, the Bronze Horseman as an equestrian statue, the Spiral Jetty as installation and land art, the Big Merino as a roadside giant |
| Monuments & memorials | `memorial`, `arch`, `column`, `obelisk`, `monument` | What was raised: the form first (an arch, a column, an obelisk), then a memorial, and a monument otherwise. A kind of its own since #1807, so its values are not public art's |
| Places of worship | `cathedral`, `monastery`, `mosque`, `synagogue`, `baptistery`, `chapel`, `church`, `shrine`, `temple`, then `sacred mountain` and `holy site` for a holy place that is no building (ADR-0161) | Read from Wikidata's class trees in that order, the first one a place's classes reach winning — so Durham, a cathedral and a monastery, is a cathedral, and the Hagia Sophia is a mosque rather than a church. A church its own name calls a cathedral is one, as St Basil's in Moscow (ADR-0318). Where the class graph and a guidebook disagree the guidebook wins: a Thai *wat* is a temple, so Wat Pho is a temple though Wikidata files it under monastery, and the Gesù in Rome a church though it files every Jesuit church under chapel. A place none of these words fits is stored with no type at all, which is a real answer rather than a gap ([ADR-0052](../decisions/0052-a-place-of-worship-is-admitted-for-itself-or-for-what-it-holds.md) decision 5) |
| Archaeology | `site`, `museum` | The dig a traveller stands in, or the museum that shows what came out of it — one kind, because they are one interest, and two chips inside it ([ADR-0058](../decisions/0058-archaeology-is-one-kind-of-sites-and-museums.md) decision 1). Both doors are built (#581): the museums from Wikidata and English Wikipedia, the sites from Wikidata with OpenStreetMap as the second signal. The source is gated and has never run live, so the kind holds no place and no reader surface draws it — the kinds list names it with a count of 0, and a curator's create dialog offers it |
| Famous people's places | `birthplace`, `residence`, `place-of-study`, `workplace`, `place-of-death` | What happened there in a famous person's life ([ADR-0281](../decisions/0281-famous-peoples-places-are-a-kind-named-by-what-happened-there.md)). The one kind where a place is found under several types: a house somebody lived and died in is both |
| Art museums | *none* | An art museum is a kind, not a type within "Museums" — the literal `art` every museum row once carried said nothing the kind does not (#814) |

### Kinds of museum

What an earlier version of this document listed as museum *types* are museum **kinds**: each is a list of its own to a traveller who collects one of them, with its own sync, its own rule of completeness, its own pin colour and count. The labels are kept because they are the right names for the lists:

| Kind | What the visitor gets | Status |
|---|---|---|
| Art museums | Paintings, sculpture, photography, design, decorative arts | Live — filled by the works-first source (ADR-0023); a second source that asks nothing about famous works is #628 |
| Archaeology museums | Ancient civilizations, excavations, material evidence of the past | Built, as one half of the **Archaeology** kind (#581, [ADR-0058](../decisions/0058-archaeology-is-one-kind-of-sites-and-museums.md)): a museum is admitted for what it is about, never for one famous find, and its finds are its treasures. The digs are the kind's other type, built as the site door (#581, PR 2): admitted through the `archaeological site` tree with OpenStreetMap as the judge where the classes cannot decide, and drawn on the map with the outline OSM traced. The first live run — the one that gives the kind a place a reader can see — is the maintainer's, and its arrivals wait for a curator |
| History museums | National/city/regional history, social change, everyday life, migration | Planned — a kind of its own with a rule of its own and its own issue. A history museum is visited for a story and an archaeology museum for what was dug up, so a museum whose nature is local or national history is not made an archaeology museum by a find it holds, and the Lion man and the Shigir Idol wait here (ADR-0058 decision 1) |
| Science & technology museums | Engineering, transport, space, medicine, computing, industrial heritage | Proposed |
| Ethnography museums | Cultures, traditions, crafts, costume, religious practices in cultural context | Proposed — should carry metadata about collection provenance and exhibition framing where available |
| Memorial & personal museums | House-museums, memorials, museums of specific people or events | Proposed |
| Religion & sacred heritage | Religious art, monastic collections, sacred material culture | Proposed |
| Natural history museums | Geology, paleontology, biodiversity, ecology, museum centres at national parks | Proposed — and now owed to real objects: a natural history museum **with nothing archaeological said about it** is not an archaeology museum whatever one find it holds (ADR-0058 decision 2), so the Venus of Willendorf in Vienna and the Venus of Lespugue in Paris reach a card only through a curator's yes in Archaeology (ADR-0103) until this one exists, and Lucy in Addis Ababa, a fossil rather than a find, reaches none: she waits for this kind and for its *Natural history specimens*. A museum of both natures is a museum of both and joins archaeology on that signal: the Yorkshire Museum is typed natural history and archaeological alike, is filed under *Archaeological museums in England*, and its draw is Roman York |
| Specialized & niche museums | Single-topic: food, music, cinema, sport, fashion, money, toys, espionage, etc. | Proposed — a catch-all to keep the list of kinds short; a niche that grows large enough (50+ music museums worldwide) becomes a kind of its own |

A kind appears to readers only once it has a sync of its own and a rule that says what complete means for it (ADR-0045 decision 2): a list of thirty-seven churches worldwide with none in Prague is a claim about the world, and a false one.

### Vocabularies for kinds not yet built

Each kind decides, when it is built, whether a distinction is a type inside it or a kind beside it — by the traveller's test above. Illustrative vocabularies for distinctions that would probably stay types:

- **Festivals**: `music`, `film`, `religious`, `seasonal`, `food_drink`, `arts`, `carnival`, `sporting`
- **Wildlife**: `mammal`, `bird`, `marine`, `reptile`, `insect`, `plant`
- **Food**: `dish`, `drink`, `ingredient`, `protected_product` (GI)

These are illustrative — final vocabularies are defined when each kind is built, and any of them may turn out to be kinds instead.

---

## Axis 2: Significance

A **boolean flag** on every experience: either **Iconic** (world-class) or not. Used for badge display, must-see lists, and the highlights system.

### The two tiers

| Code | Label | Meaning |
|---|---|---|
| `iconic` | Iconic | World-class. A global reference point in its kind. |
| *(default)* | — | Everything else. Still valuable, just not globally iconic. |

The threshold for Iconic is deliberately high — only experiences that are unambiguously world-class qualify. This keeps the badge meaningful and the must-see lists focused.

More granularity (national, regional tiers) can be added later if the data supports meaningful distinctions. For now, the binary split avoids the problem of fuzzy boundaries between "national" and "regional" significance.

The badge is one thing; **how a kind gets filled is another, and that has three tiers of its own** ([ADR-0048](../decisions/0048-a-kind-is-filled-in-two-tiers-each-from-its-own-kind-of-source.md), [ADR-0178](../decisions/0178-a-kind-is-filled-in-three-tiers-the-world-a-places-surroundings-and-its-region.md)). The *world tier* comes from a global source that ranks the whole world on one signal — the UNESCO list, a work's Wikipedia languages — and the Iconic badge is written on its places only, by each kind's own rule. The *surroundings tier* reads the same global sources and measures a place against the places around it of its own density, so the best-known church of a valley enters though the world's line is far above it. The *regional tier* comes from sources native to a region — a ministry's register of museums, a city's own list, a curator who has been there — and finds what a region holds that a traveller standing there would visit and the world does not know. The tiers differ in where their places are found, never in how much a place matters: a temple every Indian knows and the world does not is as much the kind's as one the whole world knows ([ADR-0126](../decisions/0126-the-two-tiers-differ-by-source-and-weigh-the-same.md)). What the Iconic badge marks beyond a famous work is open (#1737). A reader sees every tier in one list; a region no regional source covers yet says so rather than showing an empty list as a full one. Which sources qualify for each tier, how they are found and judged, and where what was found is kept are `docs/tech/filling-a-kind.md`.

### When Iconic is clear

- **Art museums**: Louvre, Met, Hermitage, British Museum — obvious global icons
- **Monuments**: Statue of Liberty, Christ the Redeemer, Taj Mahal
- **Hiking trails**: Camino de Santiago, Appalachian Trail, Inca Trail
- **Food**: Pizza, sushi, croissant as globally recognized culinary icons

### When Iconic is less relevant

- **Memorial / personal museums**: significance is driven by the person or event, not scale
- **Niche museums**: "key for the topic" may matter more than global fame
- **Local food**: regional specialties are valuable precisely because they're not global

---

## Computing Significance: Automated Signals

Significance should not be purely manual. The system can derive a suggested significance from available signals, with curator override.

### Signal sources

| Signal | Source | What it indicates |
|---|---|---|
| Wikipedia language count | Wikidata `sitelinks` | International recognition (Louvre: 90+ languages, local museum: 3–5) |
| Annual visitors | Published statistics, Wikidata | Scale and draw |
| UNESCO connection | Wikidata `heritage designation` | Site is or is on a World Heritage property |
| Flagship treasures | Wikidata entities with own articles linking to museum | Collection contains globally known works |
| Presence in "must-see" lists | Web sources, travel guides | Editorial consensus on importance |

### Suggested thresholds for Iconic

3+ strong signals. Typically: 50+ Wikipedia languages, 1M+ annual visitors, UNESCO connection or iconic collection treasures.

Everything else is default. Curators can manually promote experiences to Iconic or demote them.

These thresholds are starting points — they will be calibrated as data is populated.

---

## UI Implications

### Kind → List; Type → Filter

Kinds are siblings: art museums, archaeology museums and World Heritage sites are three lists, three pin colours and three counts, and a traveller chooses between them the way they choose between a museum and a cathedral. A type filters *inside* one of those lists, where the kind has types:

```text
World Heritage sites   [All] [Cultural] [Natural] [Mixed]
Public art             [All] [Sculpture] [Religious statue] [Equestrian statue] [Fountain] [Street art] [Clock] [Installation and land art] [Roadside giant]
Art museums            (no type filter — an art museum is the whole list)
```

### Significance → Badge

Iconic experiences get a prominent badge on their card. Default experiences get no badge.

Significance drives "Must-see" curated lists:

> "Iconic museums in Italy" → filter by `significance = iconic` + `region = Italy`

### Combined

Kind and significance work together:

> "You're visiting Florence. Here are its art museums: the ones the whole world knows and the ones Florence itself knows, in one list."

---

## Data Model

### Minimum fields for any experience

```text
name: string
kind: reference                # what a traveller browses by; the membership's kind_id (#819)
type: enum | null              # from the kind's own vocabulary; null for a kind without types
significance: enum | null      # iconic | null (default)
region_id: string              # link to region in geographic model
short_reason: string           # 1–2 sentences: why visit / why it matters
```

One type per object. A secondary type is not part of the model: a distinction worth a second value is a sign the kind's list is two kinds.

### Extended fields (optional, kind-dependent)

```text
format: enum                   # museum, gallery, house_museum, memorial, open_air, science_center
experience_style: enum         # encyclopedic, specialized, hands_on, kids_friendly
visit_context: enum            # on_site, industrial_site, heritage_site
access: enum                   # free_entry, ticket_required, reservation_recommended
time_to_visit_minutes: int
highlights: string[]           # 3–7 key things to see/do
audience: string[]             # who will appreciate this most
```

Note: `format`, `experience_style`, `visit_context`, and `access` are all **closed enums** — no free-form tags. This keeps the system predictable and filterable.

---

## Relationship to Other Systems

- **Connection Level Checklist**: "Visited museums" is a checklist item. Visiting an Iconic museum is a stronger signal than a default one for connection scoring.
- **Quiz System**: The kind informs question generation — art museums get visual/sensory questions, history museums get factual/contextual ones.
- **Kinds and sources**: Type and significance are fields *within* a kind, not a parallel system. Art museums is a kind; cultural is a type within the World Heritage kind; a source (the works-first selection, the UNESCO list) is how a kind is filled and is never what a reader browses by.
- **Locals' Perspective**: Local insights about museums ("skip the main hall, start from room 12") are linked to specific treasures, not to kinds.

---

## Cold Start & Population Strategy

| Kind | Automated sourcing | Manual curation needed |
|---|---|---|
| Art, history, science, natural-history museums | Good coverage via Wikidata (museum type properties, collection data) | Minimal — mainly significance validation |
| Archaeology museums | Measured 2026-09-13: Wikidata's class types only 28 of them at the world line and misses the best-known outright — the British Museum, the Pergamon, the Bardo, the Museo del Oro — so the rule reads English Wikipedia's `Archaeological museums in …` category beside the class (ADR-0058) | A museum famous as an institution whose holdings are not itemised (the Larco Museum, the National Museum of Korea) is the regional tier's and a curator's |
| Ethnography, religion | Moderate — Wikidata coverage varies by region | Sensitivity review recommended |
| Memorial & personal | Good for major memorials, patchy for personal museums | House-museums often need manual entry |
| Niche | Low — highly heterogeneous | Highest manual effort, but also lowest volume |

Priority: identify and badge Iconic experiences first (highest user value, most automatable). Default experiences are populated alongside — they just don't get the badge.

---

## Summary

Two axes, both simple:

- **Type** = a closed vocabulary per kind, for the kinds whose members a traveller still browses together; null for a kind without one. Used for filtering inside the kind
- **Significance** = binary flag (Iconic or default), used for badges and must-see lists. Extensible to more tiers later if needed

And one rule above both: a distinction a traveller wants as a separate list is a **kind**, never a type.

No free-form tags. No unbounded taxonomies. The system stays predictable as it scales from 100 to 100,000 experiences.

---

## Future Idea: Tags

Both experiences and treasures can carry **tags** — cross-cutting properties orthogonal to kind, type and significance. Tags enable curated browsable lists that cut across kinds, venues, and regions. See the Tags section in [`EXPERIENCES-OVERVIEW.md`](EXPERIENCES-OVERVIEW.md) for examples (endemic, Lazarus).

The **endemic** tag is the first candidate: some experiences can only be authentically had in a specific region — a valley cheese made nowhere else, lemurs in Madagascar, La Tomatina in Buñol. A dish can be Iconic + endemic (Neapolitan pizza) or default + endemic (obscure local cheese). Most useful for food, wildlife, traditions, festivals, languages — less useful for inherently location-bound kinds (museums, monuments) where everything is trivially "only here."

More tags will emerge as new kinds are built. Worth exploring when food, wildlife, and tradition kinds arrive.
