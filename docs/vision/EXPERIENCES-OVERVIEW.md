# EXPERIENCES OVERVIEW

Everything users can discover, learn, track, and do within regions — from UNESCO sites to local food to quiz-based memory games. This is the master reference for the experience system.

---

## What Is an Experience?

An **experience** is anything a user can engage with in connection with a region. It's the atomic unit of engagement — the thing that turns a colored shape on a map into a place with meaning.

The defining property: an experience is **trackable**. You can mark it as done, visited, read, watched, tried, learned — some form of "I engaged with this." If something is purely informational and can't be checked off, it belongs in context layers (see [`REGIONAL-PROFILE.md`](REGIONAL-PROFILE.md), [`LOCALS-PERSPECTIVE.md`](LOCALS-PERSPECTIVE.md)), not experiences.

---

## Core Concepts

### Kinds

Experiences are organized into **kinds** — what a traveller browses by, what they would call the thing in front of them ([ADR-0045](../decisions/0045-a-traveller-browses-by-kind-a-source-is-how-a-kind-is-filled.md)). Each kind is its own list, pin colour and count, with its own natural tracking verb, sources and UI needs. Kinds are the real structure of the system — all other concepts (type, significance, treasures) exist within them. The code and the database say *kind* since #819 (`experience_kinds`, `kind_id`) and *source* for what fills one (`experience_sources`); the glossary in [`experiences.md`](../tech/experiences.md#glossary) maps the words.

Examples of kinds: World Heritage sites (visited), Art museums (visited), Archaeology museums (visited), Public art & monuments (visited), Books (read), Films (watched), Regional Food (tried), Languages (learned), Festivals (attended), Hiking Trails (walked), Wildlife (observed). Kinds are siblings: an art museum and an archaeology museum are two lists to a person who wants one and not the other, not two entries under "Museums".

Some kinds are **location-bound** (museums — you go there), some are **not** (books — read anywhere), some are **mixed** (food — authentic in the region, but you can cook at home). Some are **time-dependent** (festivals, seasonal wildlife). Seasonality is an availability property of the experience, not a separate kind of experience.

A **source** is a list we read to fill a kind — the UNESCO API, a Wikidata query, curator input — and is never what a visitor sees. A kind may be filled from several sources (art museums: the works-first selection and, later, a regional list that asks nothing about famous works) and one source may feed several kinds. A kind appears to readers only once it has a sync of its own and a rule that says what complete means for it — one rule per tier, because a kind is filled in three: a **world tier** from a global source that ranks the world on one signal (badged Iconic), a **surroundings tier** from the same global sources, measuring a place against the places around it of its own density, and a **regional tier** from sources native to a region — a register, a city list, a curator — that complete it with what the region holds worth a visit ([ADR-0048](../decisions/0048-a-kind-is-filled-in-two-tiers-each-from-its-own-kind-of-source.md), [ADR-0178](../decisions/0178-a-kind-is-filled-in-three-tiers-the-world-a-places-surroundings-and-its-region.md); the rules are `docs/tech/filling-a-kind.md`).

### Locations

An experience's relationship with physical locations varies:

| Relationship | What it means | Examples |
|-------------|--------------|---------|
| **No location** | Region-associated but not place-bound | Books, films, languages, music |
| **Single location** | One physical point on the map | A museum, a monument, a viewpoint |
| **Multiple locations** | Several distinct sites, each independently trackable | UNESCO serial nominations (e.g., "Forts of Rajasthan" with 6 forts) |

### Type & Significance

Every experience is classified along two orthogonal axes, following the pattern UNESCO already uses (Cultural/Natural/Mixed + significance assessment).

**Type** — a closed enum describing *what kind of thing* something is. Type applies at two independent levels:

- **Experience (venue) type** — a distinction *inside* a kind whose members a traveller still browses together, with a closed vocabulary of the kind's own: a World Heritage site is cultural, natural or mixed; a piece of public art is a sculpture, a religious statue, an equestrian statue, a fountain, street art, a clock, an installation or work of land art, or a roadside giant; a monument is a memorial, an arch, a column, an obelisk or a monument; a place of worship is a cathedral, church, chapel, baptistery, monastery, mosque, temple, shrine, synagogue, sacred mountain or holy site. Used for filtering inside the kind: tap "Natural" in World Heritage to get the natural sites. A kind whose members a traveller would want as separate lists has no types — an art museum and a history museum are two kinds, so a museum carries none
- **Treasure type** — what kind of treasure is inside a venue (artworks, species, etc.). Independent of the venue's kind and type — a cathedral and an art museum can both hold artworks

These are separate enums. A venue's type describes the venue; a treasure's type describes the treasure. See [`EXPERIENCE-TYPE-AND-SIGNIFICANCE.md`](EXPERIENCE-TYPE-AND-SIGNIFICANCE.md) for the full model.

**Significance** — a binary flag: an experience is either **Iconic** (world-class, a global reference point in its kind) or it isn't. Iconic drives must-see lists, badge display, and the highlights system. Everything without an Iconic badge is still valuable — it's just not globally famous.

Iconic is computed from automated signals (Wikipedia language count, visitor numbers, UNESCO connection, iconic collection treasures) with curator override. The threshold is deliberately high: only experiences that are unambiguously world-class. More granularity (national, regional tiers) can be added later if the data supports meaningful distinctions.

### Venues, Treasures, and Highlights

Some experiences act as **venues** — they hold independently trackable **treasures** inside them. A museum contains artworks. A zoo contains species. A cathedral contains notable features.

Treasures exist independently of their venues. The relationship is **many-to-many**: the Mona Lisa is in the Louvre (one venue), but a Giant Panda can be found in 20 zoos, and Rodin's The Thinker has casts in Paris, Tokyo, and Philadelphia. "Where can I see a panda?" is a valid query across venues.

Treasure types and venue types are **independent enums** — they are not 1:1. A single treasure type can appear in many venue types, and a venue type can hold multiple treasure types:

| Treasure type | Examples | Found in venue types |
|---------------|---------|----------------------|
| Artworks | Paintings, sculptures, artifacts, architectural features | Museums, galleries, cathedrals, palaces, public spaces |
| Species | Animals, plants | National parks, zoos, aquariums, wild reserves |

More treasure types will be defined as new kinds are built. These are orthogonal to venue types — the same Rodin sculpture is an artwork whether it's in a museum, a park, or a cathedral. Most venues hold one treasure type in practice, but the model doesn't enforce this — a venue with both artworks and species is structurally valid.

Both experiences and treasures can have **tags** — cross-cutting properties that enable curated browsable lists across kinds, venues, and regions:

| Tag | Level | What it enables |
|-----|-------|-----------------|
| Endemic | Experience | "What can I only experience here?" — food, traditions, languages found exclusively in this region |
| Lazarus | Treasure (species) | "Lazarus species and where to find them" — animals rediscovered after presumed extinction, browsable across venues worldwide |
| Endemic | Treasure (species) | "Species you can only see here" — animals and plants found exclusively in this region |

Tags are not types — a Lazarus species is still a species, an endemic dish is still a food experience. Tags enable cross-cutting queries that work across kinds and regions. More tags will emerge as new kinds are built.

**Highlights** are a globally curated top tier of treasures per type — e.g., "Top 100 Artworks." This is a single global list, not per-region. Treasures appear in two browsing contexts:

- **Inside a venue** — viewing a museum shows all its treasures; treasures on the global highlights list get a badge
- **By region** — "Top artworks you can see in Paris" shows only the highlights located in that region's venues. Not "top artworks in Paris" — "which of the world's top artworks are in Paris"

The system collects broader treasure data than what qualifies as highlights (e.g., ~1000 artworks across 100 museums). This serves two purposes: computing venue significance (a museum with famous artworks ranks higher) and providing the pool from which the global highlights list is curated.

### Terminology

| Term | Meaning |
|------|---------|
| **Experience** | Anything a user can engage with in connection with a region — must be trackable |
| **Kind** | What a traveller browses by: World Heritage sites, art museums, archaeology museums, books, films, food, languages, etc. Each its own list, pin colour and count. Called a *kind* in the code and the database since #819 (`experience_kinds`, `kind_id`); the list a sync reads to fill one is a *source* (`experience_sources`) |
| **Source** | A list we read to fill a kind — the UNESCO API, a Wikidata query, curator input. Never what a visitor sees; a kind may have several |
| **Treasure** | An independently trackable thing inside a venue (artwork, species, artifact). Many-to-many with venues |
| **Venue** | An experience that holds treasures (museum, zoo, national park) |
| **Highlight** | A treasure on a globally curated top list (e.g., Top 100 Artworks). Badged inside venues, browsable by region |
| **Type** | Classification at two levels, each a closed vocabulary: venue type inside a kind whose members are browsed together (cultural / natural / mixed; sculpture / religious statue / equestrian statue / fountain / street art / clock / installation and land art / roadside giant; cathedral / church / chapel / baptistery / monastery / mosque / temple / shrine / synagogue / sacred mountain / holy site — none for a museum) and treasure type (artworks, species...). Independent enums |
| **Tag** | Cross-cutting property on experiences or treasures enabling curated lists (endemic, Lazarus). Not a type — orthogonal |
| **Significance** | Binary: Iconic (world-class) or default. For treasures, Iconic = highlight |
| **Connection state** | User's relationship depth with a region. Visit-based states first; Aware state added with quiz system |

---

## What's Live Today

The first kinds implemented, each filled by one source so far and assigned to regions automatically (Archaeology, Towers, Bridges & engineering marvels and Squares & streets came later and are not in this table):

| Kind | Count | Types | Significance | Source today |
|------|-------|-------|--------------|--------------|
| World Heritage sites | ~1,250 | cultural, natural, mixed | — | UNESCO API; Wikidata only for the pictures (enrichment, not a second source) |
| Art Museums | ~100 | *none* — an art museum is a kind, not a type | iconic | Wikidata SPARQL, works-first (ADR-0023) |
| Public art | ~170 with Monuments & memorials, counted before the two were split (#1807) | sculpture, religious statue, equestrian statue, fountain, street art, clock, installation and land art, roadside giant | iconic | Wikidata SPARQL (class trees, a fame line) |
| Monuments & memorials | (counted with Public art) | memorial, arch, column, obelisk, monument | iconic | Wikidata SPARQL, read in one pass with Public art (ADR-0132) |
| Places of worship | ~1,080 (first live run pending; the rows arrive gated) | cathedral, church, chapel, baptistery, monastery, mosque, temple, shrine, synagogue, sacred mountain, holy site | iconic | Wikidata SPARQL, two doors (ADR-0052) |

Typing is live where a kind has types (cultural/natural/mixed for World Heritage, the eight words of public art (sculpture, religious statue, equestrian statue, fountain, street art, clock, installation and land art, roadside giant) and memorial/arch/column/obelisk/monument for Monuments & memorials, the words for a place of worship) and absent where it has none: the `art` every museum row used to carry went with #814. Art museums were the first kind to implement the significance model: the sync collects works above a fame threshold, then admits the museums holding them. Public art applies the same line to the objects themselves: an outdoor sculpture or monument at 22 Wikipedia-language sitelinks or more is the world tier and carries the badge, and a rule refuses what Wikidata calls a monument but a traveller would not — a cathedral, a cemetery, a museum, a work inside a church. The fourth kind is where those refused cathedrals and their works landed: a place of worship enters for its own fame *or* for the fame of a work it holds, one number cutting the building at the first door and the work at the second — so St Peter's and its *Pietà* arrive together, while the Church of Santo Tomé, at ten sitelinks, arrives because *The Burial of the Count of Orgaz* hangs in it. That line is the first a source states on its own row rather than in code, and an admin moves it from the sync panel; the kind's works — paintings, relics, tombs, one astronomical clock — are its places' treasures (a bell tower is not: nobody enters the church to see it, so the Leaning Tower waits for a kind of its own), and a place holding any says so with a "treasures inside" marker.

**Numbers**: 466 multi-location experiences with 6,519 individual locations (mostly UNESCO serial nominations). The same fame threshold decides both halves of the museum significance model: 326 works clear it, and the 100 museums holding at least one make up the kind — the global highlights list and region-scoped highlight browsing are planned.

**Browsing**: two complementary views:
- **Map mode** — select a region, see experiences grouped by kind below. Hover a marker for a preview card
- **Discover mode** — tree-based navigation with breadcrumbs, map + card list side by side, slide-in detail panel

**Curation**: curators reject bad assignments, edit metadata, add missing treasures, and create new experiences with AI-assisted lookup. See [`experiences.md`](../tech/experiences.md) for implementation details.

---

## Future Kinds

Beyond the current four, the platform can grow to cover many more dimensions of a region:

**Culture & Arts** — Books, Films, Music, Intangible Heritage, Architecture, Specific Artworks (street art and murals are part of the live Public art kind, #1994)

**Food & Drink** — Regional Food, Regional Drinks, Food Experiences (cooking classes, tastings, market tours)

**Nature & Outdoors** — Wildlife (with seasonality), Hiking Trails & Walks, Beaches & Swimming Spots, Viewpoints & Panoramas, Seasonal Phenomena

**People & History** — Famous Locals' Places (birthplaces, studios, graves — visitable), Cemeteries. Note: Notable People and Historical Events as pure knowledge are context layer material; they become experiences when they manifest as trackable places

**Daily Life** — Markets, Neighborhoods & Districts, Iconic Transport, Languages. Note: Cost Context is informational — belongs in Regional Profile (context layer)

**Niche** — Coins, Lazarus Species, Observatories & Planetariums, Regional Sports & Games

**Entertainment** — Entertainment Venues, Festivals & Events

**Hospitality** — Historic Hotels, Historic Cafes & Bars, Universities & Libraries

See [`PROPOSED-EXPERIENCE-CATEGORIES.md`](PROPOSED-EXPERIENCE-CATEGORIES.md) for detailed proposals with data sources and gamification ideas per kind.

---

## How Users Interact

### Tracking

Users mark experiences, their individual locations, and treasures as engaged — each level tracked independently. The system shows per-region completion counts ("12 of 47 experiences visited in Italy"), per-kind progress, and a personal travel map colored by visited regions.

Currently binary (engaged / not engaged). The connection state system (below) will add nuance.

### Connection States (Long-Term)

Experience engagement is one signal feeding into **connection states** — the user's depth of relationship with a region. Connection state is a region-level concept broader than experiences alone: it also considers checklist input (physical presence, language, interaction with locals, daily life) and eventually quiz performance.

The first implementation will derive connection state from visit-based signals — experience tracking, checklist items that require physical presence, and visit history. This supports the visit-based states: Stranger, Passed Through, Explored, Deep Connection.

The **Aware** state (knowledgeable but never visited) requires the quiz system to detect — you can't distinguish "knows about Florence" from "never heard of Florence" through experience tracking alone. Aware will be added when the quiz system is built.

See [`CONNECTION-LEVEL-CHECKLIST.md`](CONNECTION-LEVEL-CHECKLIST.md) for the full criteria framework, and [`QUIZ-SYSTEM.md`](QUIZ-SYSTEM.md) for how the quiz will eventually enable the Aware state.

---

## Onboarding & Data Input (Long-Term)

Instead of tedious data entry, a quiz system will let users reconstruct their travel history through play — inferring which regions they've visited and which experiences they've engaged with. The quiz is one of several input methods for experience tracking; it also serves broader purposes (connection state evaluation, entertainment) covered in [`QUIZ-SYSTEM.md`](QUIZ-SYSTEM.md).

Supplementary import methods: smart manual input (tap regions on a map), Google Takeout (Location History JSON), and photo GPS extraction. What we explicitly avoid: browser extensions, email parsing, always-on location tracking.

---

## Curation

Curators are the quality layer — local experts or subject-matter specialists who keep content accurate and relevant. They can reject bad assignments, edit metadata, add missing treasures, create new experiences, and remove permanently wrong entries. They also answer what a sync run could not decide for itself: whether an object the source stopped listing was delisted, destroyed, or never gone, and which version wins where the source disagrees with a curator's edit.

The system trusts curators: nobody approves their work and there are no drafts. The review page runs the other way round — the machine asking a curator, not a curator waiting on anyone. Actions are logged for accountability, and curator edits are protected from being overwritten by automated syncs. Curation is scoped — a curator might be responsible for a specific region, a specific source, or have global access.

What is still open for curators is tracked as issues: an admin's feed of all curation activity (#611), scope-aware buttons (#613), a curator home (#614), and applying to curate (#1183).

---

## Gamification

Engagement mechanics unified by a single philosophy: **progress over competition, depth over breadth**.

- **Per-region progress** — "23 of 47 experiences confirmed in Italy." Progress bars per region, per kind. Motivates exploration within a place, not just checking off countries
- **Cross-kind achievements** — "Visited a region with population under 100K", "Collected all Eurozone coins", "Saw a Lazarus species in the wild"
- **Connection map** — a personal world map colored by connection state. Vivid where memories are fresh, muted where they're fading
- **Curator recognition** — most active per region, quality metrics, path from contributor to curator
- **"Changes since visit" loop** — the Regional Profile's delta tracking is itself gamification — a reason to come back and check on "your" regions
- **Refresh streaks** — maintaining connection levels through periodic "Refresh Your Memory" mini-rounds. Not guilt — honest, gentle

---

## Beyond Tracking (Long-Term)

- **Journey planning** — curated lists of places to visit, shareable with friends. "Read more" links instead of "want to visit" buttons: curiosity without obligation
- **AI-assisted reflection** — guided conversation to articulate what made a trip meaningful. See [`user-stories-ai-interview.md`](user-stories-ai-interview.md)
- **Social features** — follow users, privacy controls, notifications, monthly digest emails

---

## Implementation Phases

A rough ordering based on dependencies and user value.

| Phase | What | Status |
|-------|------|--------|
| **1. Core Experiences** | Four kinds (World Heritage, art museums, public art, places of worship), sync, region assignment, browsing, tracking, treasure data collection, curation | Done |
| **2. Classification** | Type & significance model, automated significance computation, enhanced curation | Partially done |
| **3. New Kinds** | Archaeology and history museums (#581), books, films, food, festivals, notable people, wildlife, tags (endemic, Lazarus) | Planned |
| **4. Connection States** | Visit-based states (Stranger → Deep Connection), checklists, decay mechanics, visual map representation | Planned |
| **5. Quiz System** | Card types, rounds, adaptiveness, content pipeline. Enables the Aware connection state | Planned |
| **6. Social & Gamification** | Follow users, journey planning, achievements, connection map, refresh streaks | Planned |
