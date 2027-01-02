For an overview of Domain-Driven Design (DDD) and key terms used in this document, please refer to the [DDD Overview](ddd-overview.md)

## Ubiquitous Language

- **User**: A person who uses the application to explore or track visited 
  regions and experiences.
- **Visitor**: A user who has not registered an account.
- **Registered User**: A user who has registered an account.
- **Administrative Division**: A specific administrative division, representing
  the formal geographic areas from GADM (Global Administrative Areas). The 
  administrative divisions are structured hierarchically, meaning an 
  administrative division can contain sub-divisions (e.g., Country → State → County).
- **World View**: A way of organizing administrative divisions into meaningful
  regions. The default World View is "GADM" which reflects the standard 
  administrative hierarchy. Admins can create custom World Views to organize
  regions by cultural, geographical, historical, or personal criteria.
- **Region**: An admin-defined grouping of Administrative Divisions or other 
  Regions within a World View. Regions are structured hierarchically, meaning
  a region can contain sub-regions. Examples: "Europe", "Baltic States", 
  "Nordic Countries".
- **Base substrate** and **base unit**: What the map is assembled from. The base
  substrate is all the ground at its finest: the units of every boundary provider
  loaded (GADM's are the first), the land those units miss, and the outlines added
  from a cited source. A base unit is one piece of it, for example one French
  commune. Once every cut a release or a view needs is made, the code and the
  target model call that piece a *brick*. A *base-layer* world view is another
  thing: a world view imported from a provider's units
  ([`world-views.md`](world-views.md) § Base Layer Import). What the substrate has
  to hold is [`base-substrate.md`](../vision/base-substrate.md).
- **Political territory set** and **political territory**: Whose land it is. A
  political territory is a piece of land that belongs whole to one country, or to
  none, under every point of view we support. Each of these is one: an ISO 3166-1
  entry (Italy, Greenland); land that two states call their own, however small
  (Kosovo, Crimea, the Senkaku Islands), where an authority that calls its land a
  state of its own counts as one (Somaliland); land no state claims (Bir Tawil).
  Antarctica is one territory in spite of the claims to it, and disputed land
  without a known outline, which holds no place and none that is expected, stays
  with whoever runs it. What a release has to hold is
  [`political-territory-set.md`](../vision/political-territory-set.md).
  **A separate political territory does not mean a separate country.** A country is
  all the political territories attributed to it under one point of view. The set is
  never a list to tick.
- **Travel canon** and **travel region**: Where people travel. The travel canon is
  one flat list of travel regions that covers the world, the list a traveller ticks
  and visits are counted on (ADR-0219 decision 3). A travel region is one entry of
  it, for example Tuscany, and lies in one political territory. The exception is
  disputed land that holds no place, and none that is expected: it joins a
  neighbouring region, which then spans both territories (ADR-0356).
  Groupings above it and divisions below it are optional; a tick on a smaller
  part of a travel region counts for the region (ADR-0358). It does not exist
  yet: until it does, the leaves of a world view are the regions counted, and one of
  them may lie in several political territories. How countries and counted regions are
  read together is ADR-0361.
  "Canon" alone names nothing: say which division is meant (ADR-0292).
- **Calibration list**: The famous places a kind's rule is checked against
  ([`catalogue-coverage.md`](catalogue-coverage.md)). It is never called a canon.
- **Experience**: An activity or sight that can be completed or seen in a
  region.
- **Cultural Context**: A design principle applied across experience descriptions,
  not a standalone entity. Cultural context means providing historical, social,
  and environmental background for experiences — helping travelers understand
  rather than judge. See [`EXPERIENCES-OVERVIEW.md`](../vision/EXPERIENCES-OVERVIEW.md).

## Entities

### User

- **Description**: A person who uses the application. Can be a Registered User or a Visitor.
- **Attributes**:
  - `ID`: Unique identifier (For Registered Users)
  - `Username`: User's chosen name (For Registered Users, optional for Visitors)
  - `Role`: User's role in the application (`user`, `curator`, `admin`)

### AdministrativeDivision

- **Description**: A specific administrative division from GADM, representing 
  the formal geographic areas (countries, states, provinces, counties, etc.).
- **Attributes**:
  - `ID`: Unique identifier
  - `Name`: Name of the administrative division
  - `ParentDivisionID`: ID of the parent division, if any
  - `HasSubdivisions`: Boolean flag indicating if this division has subdivisions
  - `Geometry`: Geographic boundary (MultiPolygon)

### WorldView

- **Description**: A way of organizing administrative divisions into meaningful
  regions. Represents a custom hierarchy or perspective for viewing regions.
- **Attributes**:
  - `ID`: Unique identifier
  - `Name`: Name of the world view (e.g., "Geographic Regions", "Travel Map")
  - `Description`: Optional description of the world view
  - `IsDefault`: Boolean flag indicating if this is the default GADM view
  - `IsActive`: Boolean flag indicating if this view is active

### Region

- **Description**: An admin-defined grouping of Administrative Divisions or other
  Regions within a World View. Enables custom organization beyond GADM hierarchy.
- **Attributes**:
  - `ID`: Unique identifier
  - `WorldViewID`: ID of the world view this region belongs to
  - `Name`: Name of the region (e.g., "Baltic States", "Nordic Countries")
  - `Description`: Optional description of the region
  - `ParentRegionID`: ID of the parent region, if any
  - `Color`: Display color for map visualization
  - `HasSubregions`: Boolean flag indicating if this region has subregions
  - `Geometry`: Cached merged geometry (computed from members)
  - `IsCustomBoundary`: Boolean flag if geometry is manually drawn

### Experience

- **Description**: Anything a user can engage with in connection with a region — must be
  trackable. May act as a venue (holding treasures, e.g. a museum with artworks) or stand
  alone (e.g. a UNESCO site, a monument). See [Experiences System](experiences.md) and
  [`EXPERIENCES-OVERVIEW.md`](../vision/EXPERIENCES-OVERVIEW.md) for the full model.
- **Attributes**:
  - `ID`: Unique identifier
  - `SourceID`: The source that first brought the place (UNESCO, etc.) — with `ExternalID`,
    provenance only: a place belongs to no source (ADR-0084), a run finds it by the id on its
    own membership, and what the place *is* to a traveller is its memberships
    (`SourceRecord`, ADR-0045 decision 4)
  - `ExternalID`: The id that first source knows the place by
  - `Name`: Name of the experience
  - `NameLocal`: Multilingual names (JSONB)
  - `Subtitle`: Wikidata's one-line description of the item, from the Wikidata kinds (#1795)
  - `Description`: The paragraph a reader opens: UNESCO's text for a World Heritage site, or a curator's
  - (The type within the kind is `SourceRecord.Type` since ADR-0084, #1253: a place in two kinds has a type in each)
  - `Tags`: Additional classification tags (JSONB)
  - `Location`: Geographic point (PostGIS Point, SRID 4326)
  - `Boundary`: Optional boundary geometry (PostGIS MultiPolygon)
  - (No country is stored: a place's country is read per point of view from the leaves it is placed in, `place_countries()`, ADR-0232 decision 5, #2135)
  - `ImageURL`: URL to representative image
  - `Metadata`: Source-specific data (JSONB)

### ExperienceKind

- **Description**: What a traveller browses by — World Heritage Sites, Art Museums,
  Public art, Places of worship, Archaeology, Monuments & memorials, Towers, Bridges & engineering marvels,
  Squares & streets, Skyscrapers, Famous people's places — a sibling of the
  others, never a parent
  (ADR-0045 decision 1).
  Seeded under the ids of the sources that fill them, so every reader keyed on ids
  needs nothing when #819 switches it; Skyscrapers (10) is the first whose source's id is
  not its own (13), since sources 10 to 12 fill no kind, and Famous people's places (11) is filled by two, 14 and 15. See [Experiences System](experiences.md) § Kinds
  and sources.
- **Attributes**:
  - `ID`: Unique identifier
  - `Name`: Kind name (unique)
  - `DisplayPriority`: Ordering (lower = first)

### SourceRecord

- **Description**: One source's record of a place, the table `source_records` (#2118):
  in a kind or in a whole, never both (ADR-0198). A record in a whole is a line of the
  World Heritage list, a record of World Heritage components under the line's reference:
  a serial site's part's in its site, one per (source, whole, place), or a site's own line
  in the site itself, which makes no part (ADR-0200). A record in a kind is a place's membership in
  a kind — one row per (place, kind), what
  one row of `Experience` carried until #822: the source that brought it, whether the
  kind's rule admitted it and why, the work that qualified a museum, the must-see badge
  (the world tier of that kind, ADR-0045 decision 5), the curator's pins on those, and
  the gate state of the arrival (ADR-0045 decision 7). Every reader-facing read asks
  admission and the gate of a place through its memberships (`backend/src/db/membership.ts`);
  a kind's count is of memberships, a region's count is of places (ADR-0046 decision 8).
- **Attributes**:
  - `ExperienceID`: The place
  - `KindID`: The kind, on a record in a kind
  - `WholeID`: The whole the place is a part of, on a record in a whole; the place itself
    on a site's record of its own line
  - `SourceID`: The source (`ExperienceSource`) that brought the membership
  - `ExternalID`: The id that source knows the place by, in the shape of the source's
    `IDScheme`; unique per source on a record in a kind — what a run
    finds the place through (ADR-0084)
  - `Type`: The type within the kind, one closed vocabulary per kind — 'cultural' /
    'natural' / 'mixed' for a World Heritage site, 'sculpture' / 'religious-statue' / 'equestrian-statue' / 'fountain' / 'street-art' / 'clock' / 'installation' / 'roadside-giant' for public art,
    'cathedral' / 'church' / 'chapel' / 'baptistery' / 'monastery' / 'mosque' / 'temple' / 'shrine' /
    'synagogue' / 'sacred mountain' / 'holy site' for a place of worship, 'site' / 'museum' for archaeology — and NULL for an
    art museum, whose kind has no types (ADR-0045, #814; on the membership since ADR-0084, #1253); every kind's list is `@tyr/shared/placeTypes` (#2319)
  - `MissingSince` / `SourceMembership`: Whether the membership's source still lists the
    place (ADR-0020's first axis, per source since #1251); the place's copy is derived
  - `Admission` / `AdmissionReason`: 'admitted' or 'refused', and the rule's reason
  - `Tier`: The tier of the kind that admitted the place, `world` or `surroundings`, NULL on
    a kind without tiers and on a curator's membership no run has judged yet (counted with the
    world tier until the kind's next run writes it); what the kind's rule read, and the item it admitted the place for,
    are the record's `record_rule_reads` row (`db/init/03-admission.sql`, #2650)
  - `WikidataItems`: The items a source that knows the place by another id resolves it to;
    on a record of World Heritage components, the item of its line (ADR-0156, ADR-0200)
  - `ListingOrdinal`: Where a record of World Heritage components' line comes in the list
  - `CuratedFields`: The curator's pins on `admission` and `type`, and on a
    record of World Heritage components its confirmed item (`wikidata_items`)
  - `CurationState` / `PublishedAt` / `PendingChangeSyncLogID`: The gate state of the
    arrival, when it was passed, and the run whose proposal is being held

### ExperienceSource

- **Description**: A *source*: the sync that fills a kind (UNESCO World Heritage
  Sites, Art Museums, Public art, Places of worship, Archaeology, Monuments &
  memorials). Named
  `experience_categories` until migration 055 (#819); a reader that means the kind
  reads the membership's `KindID`, and `Experience.SourceID` names the source that
  brought the place.
- **Attributes**:
  - `ID`: Unique identifier
  - `Name`: Source name (unique)
  - `KindID`: The kind this source fills (`ExperienceKind`), NULL for World Heritage
    components, whose records place parts in wholes (ADR-0198)
  - `IDScheme`: The shape of the ids the source knows a place by — `whc-site`,
    `whc-component`, `wikidata`, `wikidata-statement` or `curator` (`SOURCE_ID_SCHEMES`,
    `@tyr/shared/identifiers`)
  - `Description`: Human-readable description
  - `APIEndpoint`: External API URL for syncing
  - `APIConfig`: Configuration for sync process (JSONB)
  - `IsActive`: Whether the source is enabled
  - `LastSyncAt`: Timestamp of last sync
  - `LastSyncStatus`: how the last run ended — 'success', 'partial', 'failed' or 'cancelled' (`CLOSED_SYNC_STATUSES`, `@tyr/shared/runStatuses`)

### ExperienceRegion

- **Description**: Junction table linking experiences to containing regions.
  Computed automatically via spatial containment queries and propagated to
  ancestor regions in the hierarchy.
- **Attributes**:
  - `ExperienceID`: ID of the experience
  - `RegionID`: ID of the containing region
  - `AssignmentType`: 'auto' (computed) or 'manual' (user-specified)

### ExperienceLocation

- **Description**: A physical location belonging to an experience. An experience
  may have zero locations (region-associated but not place-bound, e.g. books),
  one location (a single point on the map), or many (serial nominations,
  distributed sites). Each location is independently trackable.
- **Attributes**:
  - `ID`: Unique identifier
  - `ExperienceID`: Parent experience
  - `Name`: Optional component/location name
  - `ExternalRef`: Source-specific component ID
  - `Ordinal`: Display order within the experience
  - `Location`: Geographic point (PostGIS Point, SRID 4326)

### Treasure

- **Description**: An independently trackable treasure inside a venue experience
  (artwork in a museum, species in a park). Treasures have a many-to-many
  relationship with venues via `experience_treasures` junction table — the same
  species can be found in multiple zoos. Iconic treasures (`is_iconic = true`)
  are called **highlights** and shown with a badge. Globally unique by `external_id`.
  DB table: `treasures`, junction: `experience_treasures`.
  See [`EXPERIENCES-OVERVIEW.md`](../vision/EXPERIENCES-OVERVIEW.md).
- **Attributes**:
  - `ID`: Unique identifier
  - `ExternalID`: Globally unique source identifier (e.g., Wikidata QID)
  - `Name`: Treasure title
  - `TreasureType`: Classification (painting, sculpture, etc.)
  - `Artist`: Optional creator name
  - `Year`: Optional creation year
  - `IsIconic`: Whether this is a highlight treasure

### CuratorAssignment

- **Description**: Scoped permission entry that allows curation.
- **Attributes**:
  - `UserID`: Curator user ID
  - `ScopeType`: `global` | `region` | `source`
  - `RegionID`: Present when scope is region-scoped
  - `SourceID`: Present when scope is source-scoped
  - `AssignedBy`: Admin who granted scope

### ExperienceRejection

- **Description**: Region-scoped suppression of an experience from public queries.
- **Attributes**:
  - `ExperienceID`: Rejected experience
  - `RegionID`: Region where it is rejected
  - `RejectedBy`: Curator/admin who rejected it
  - `Reason`: Optional text reason

### AdminDivisionReport

- **Description**: Represents a user's relationship with an administrative
  division. Can be unvisited, planned or visited.
- **Attributes**:
  - `UserID`: ID of the user
  - `AdminDivisionID`: ID of the administrative division
  - `Status`: Unvisited/Planned/Visited
  - `VisitDates`: Optional list of all visit dates
  - `NumberOfVisits`: Total number of visits

### RegionReport

- **Description**: Represents a user's relationship with a region. Can be
  unvisited, planned or visited.
- **Attributes**:
  - `UserID`: ID of the user
  - `RegionID`: ID of the region
  - `Status`: Unvisited/Planned/Visited
  - `VisitDates`: Optional list of all visit dates
  - `NumberOfVisits`: Total number of visits

### ExperienceReport

- **Description**: Represents a user's relationship with an experience. Can be either planned or completed.
- **Attributes**:
  - `UserID`: ID of the user
  - `ExperienceID`: ID of the experience
  - `RegionID`: ID of the region where the experience is located
  - `Status`: Planned/Completed
  - `CompletionDates`: Optional list of all completion dates
  - `NumberOfCompletions`: Total number of completions

## Aggregates

### RegionDescription

- **Description**: Represents a specific region along with the experiences available in that region.
- **Consists of**:
  - `Region`
  - List of `Experience`
- **Attributes**:
  - `RegionID`: ID of the associated region
  - `Experiences`: List of experiences available in the region

### CulturalContext

> **Note:** Cultural context is a design principle applied across experience descriptions, not a standalone entity. The original plan for a separate `CulturalContext` aggregate has been superseded — context is woven into experience metadata, regional profiles, and locals' perspectives instead. See [`EXPERIENCES-OVERVIEW.md`](../vision/EXPERIENCES-OVERVIEW.md).

### UserJourney

- **Description**: A collection of regions and experiences that a user has interacted with or plans to interact with.
- **Consists of**:
  - List of `RegionReport`
  - List of `ExperienceReport`
- **Attributes**:
  - `Visibility`: Public/Private (Determines if the journey can be seen by others)
  - `StartDate`: Optional start date of the journey
  - `EndDate`: Optional end date of the journey
  - `Status`: Planned/Ongoing/Completed

## Domain Events

### AdminDivisionInteracted

- **Description**: Triggered when a user marks an administrative division as
  visited or planned.
- **Attributes**:
  - `UserID`
  - `AdminDivisionID`
- **Effect**: Triggers a check and potential update of the parent entity's
  visit status.

### RegionInteracted

- **Description**: Triggered when a user marks a region as visited or planned.
- **Attributes**:
  - `UserID`
  - `RegionID`
- **Effect**: Triggers a check and potential update of the parent entity's
  visit status.

### ExperienceInteracted

- **Description**: Triggered when a user marks an experience as completed or planned.
- **Attributes**:
  - `UserID`
  - `ExperienceID`
  - `RegionID`
