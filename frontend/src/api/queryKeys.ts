/**
 * Every TanStack Query key the web builds, by entity (#790, ADR-0008).
 *
 * A key is a claim about what a cached answer is an answer *to*, and an
 * invalidation is a claim about which answers a write made stale. Both are
 * built here, so a key and the invalidation that reaches it are the same
 * expression and cannot come to name different caches;
 * `frontend/eslint.config.mjs` refuses a literal key array anywhere else.
 *
 * Each entity has its whole-entity prefix (`all`, or the name of the family)
 * beside the builders for single answers. TanStack matches by prefix, so
 * invalidating `experience.locationsAll` reaches every object's locations and
 * `experience.locations(id)` reaches one; the arrays are the ones the web has
 * always used, so a prefix reaches exactly what it reached before.
 *
 * **An answer that depends on who is asking carries the caller** (`forCaller`,
 * the `visited` family): the world-view list is filtered by the caller's role,
 * and visited state is per user. Signing in or out clears the whole cache as
 * well (`useAuth`), but a key that names the caller is right on its own rather
 * than because a clear happened to run.
 */

import type { GroundsQuery } from './experiences';
import type { WorldPointsQuery } from './worldPoints';

type Id = number | null | undefined;
/** Whoever is asking: a signed-in user's id, or `anon`. */
type Caller = number | null | undefined;
const caller = (userId: Caller) => userId ?? 'anon';

export const queryKeys = {
  /** Who runs this deployment, the same for every caller (#1177). */
  site: ['site'] as const,

  preferences: {
    /** The signed-in visitor's own choices (#1604). */
    mine: (userId: Caller) => ['preferences', caller(userId)] as const,
  },

  worldViews: {
    all: ['worldViews'] as const,
    /** The world views this caller may see: public ones, and theirs. */
    forCaller: (userId: Caller) => ['worldViews', caller(userId)] as const,
  },

  regions: {
    /** A world view's regions, as the editor and the tree read them. */
    all: ['regions'] as const,
    list: (worldViewId: Id) => ['regions', worldViewId] as const,
    rootsAll: ['rootRegions'] as const,
    roots: (worldViewId: Id) => ['rootRegions', worldViewId] as const,
    /** A region's children; `root` for the top of a world view. */
    subregionsAll: ['subregions'] as const,
    subregions: (parentId: number | 'root' | 'all-leaf' | null | undefined) => ['subregions', parentId] as const,
    membersAll: ['regionMembers'] as const,
    members: (regionId: Id) => ['regionMembers', regionId] as const,
    /** The editor's outline of one region; a display mode narrows it further. */
    geometryAll: ['regionGeometry'] as const,
    geometry: (regionId: Id) => ['regionGeometry', regionId] as const,
    geometryAs: (regionId: Id, displayMode: string) => ['regionGeometry', regionId, displayMode] as const,
    ancestors: (regionId: Id) => ['regionAncestors', regionId] as const,
  },

  divisions: {
    children: (worldViewId: Id, divisionId: Id) => ['divisions', worldViewId, divisionId] as const,
    metadata: (parentId: number | 'root' | null | undefined) => ['divisionMetadata', parentId] as const,
    ancestors: (divisionId: Id) => ['divisionAncestors', divisionId] as const,
  },

  search: {
    divisions: (query: string, worldViewId: Id) => ['search', 'divisions', query, worldViewId] as const,
    regions: (query: string, worldViewId: Id) => ['search', 'regions', query, worldViewId] as const,
    experiences: (query: string) => ['search', 'experiences', query] as const,
    /** The editor's division search, which adds members to a region. */
    editor: (query: string, worldViewId: Id) => ['search', 'editor', query, worldViewId] as const,
  },

  /** One object and what it is made of. */
  experience: {
    all: ['experience'] as const,
    one: (id: Id) => ['experience', id] as const,
    /** One object's picture and credit on one of its places, for the world map's hover card (#927): under `one`, so what makes the object stale reaches it. */
    picture: (id: Id, placeId: Id) => ['experience', id, 'picture', placeId ?? null] as const,
    /** Where a card id leads now, which a merge may have moved (#1247): never the card's own detail. */
    survivor: (id: Id) => ['experience', 'survivor', id] as const,
    locationsAll: ['experience-locations'] as const,
    locations: (id: Id) => ['experience-locations', id] as const,
    /** An object's pins with `in_region` asked of one region: a crowded-out place's card, which the region batch leaves out (#2201). */
    locationsIn: (id: Id, regionId: Id) => ['experience-locations', id, regionId] as const,
    contentsAll: ['experience-contents'] as const,
    contents: (id: Id) => ['experience-contents', id] as const,
    siteFinds: (id: Id) => ['site-finds', id] as const,
    /** A curator's search for a work to add to the place, and what Wikidata says of one (#3741). */
    workToAddAll: (id: Id) => ['work-to-add', id] as const,
    workSearch: (id: Id, words: string) => ['work-to-add', id, 'search', words] as const,
    workItemFacts: (id: Id, item: string) => ['work-to-add', id, 'item', item] as const,
    /** The finds a site's curator is asked about, and those linked to it (#2242). */
    findSiteLinks: (id: Id) => ['site-finds', id, 'links'] as const,
    /** The finds named like a curator's words that may be linked to the site by hand (#2242). */
    findSiteCandidates: (id: Id, words: string) => ['site-finds', id, 'candidates', words] as const,
    curationLogAll: ['curation-log'] as const,
    curationLog: (id: Id) => ['curation-log', id] as const,
    /** The place's identifiers and the curator's words on them (#1896). */
    identifiers: (id: Id) => ['experience', 'identifiers', id] as const,
    /** A part's records in its sites with their Wikidata items (#1944), and what one item would give it. */
    partItems: (id: Id) => ['experience', 'partItems', id] as const,
    partItemPreview: (id: Id, recordId: Id, item: string) => ['experience', 'partItems', id, recordId, item] as const,
    /** Jev's suggestion for the sources card (#1260), for the views the card shows (serialised). */
    viewSuggestions: (id: Id, views: string) => ['experience', 'view-suggestions', id, views] as const,
    /** Jev's judgement of a site's candidate component items (#1272), for the candidates the card shows (serialised). */
    componentItemSuggestions: (id: Id, candidates: string) => ['experience', 'component-item-suggestions', id, candidates] as const,
    /** Jev's judgement of the hints of a site's rough points (#1913), for the hints the card shows (serialised). */
    pointHintSuggestions: (id: Id, hints: string) => ['experience', 'point-hint-suggestions', id, hints] as const,
    /** Jev's judgement of a place's pairs of near places (#1249), for the pairs the card shows (serialised). */
    mergeProposalSuggestions: (id: Id, pairs: string) => ['experience', 'merge-proposal-suggestions', id, pairs] as const,
    /** Jev's reading of an arriving place (#1768), for the place as the card shows it (serialised). */
    visitSuggestion: (id: Id, place: string) => ['experience', 'visit-suggestion', id, place] as const,
    kindSuggestion: (id: Id, place: string) => ['experience', 'kind-suggestion', id, place] as const,
    /** The Commons pictures geotagged near one point (#1341). */
    nearbyPictures: (placeId: Id) => ['experience', 'nearby-pictures', placeId] as const,
    /** Whether the official websites a place's review card shows still answer (#2165). */
    websiteChecks: (id: Id) => ['experience', 'website-checks', id] as const,
    /** What the pictures a place's review card shows are, as Commons states it (#2192). */
    pictureClasses: (id: Id) => ['experience', 'picture-classes', id] as const,
    /** Where the place's Wikipedia article says it stands, for the point dialog (#2206). */
    articlePoint: (id: Id) => ['experience', 'article-point', id] as const,
  },

  /** What OpenStreetMap holds at a point, for the point dialog (#2206), by the coordinate to about a metre. */
  placeAtPoint: (latitude: number, longitude: number) =>
    ['place-at-point', latitude.toFixed(5), longitude.toFixed(5)] as const,

  /** The lists objects appear in, and the points that place them. */
  experiences: {
    all: ['experiences'] as const,
    /** A region's list, its sections and its tails. */
    inRegion: (regionId: Id) => ['experiences', 'by-region', regionId] as const,
    /**
     * A region's list with each kind's section (ADR-0217 decision 7), today's
     * or as of a past year (#2653): the year, the traveller's own, is held in
     * the query cache's memory with the answer and in no address. One kind's
     * own list where the region's is cut (#3410).
     */
    byRegion: (regionId: Id, year: number | null = null, kindId: number | null = null) =>
      ['experiences', 'by-region', regionId, 'list', ...(year === null ? [] : [year]), ...(kindId === null ? [] : [{ kindId }])] as const,
    /** The rows of the places in one view of a region too large for one list, under the list's prefix, so a write that refetches the list refetches them. */
    byRegionInView: (regionId: Id, box: { west: number; south: number; east: number; north: number } | null) =>
      ['experiences', 'by-region', regionId, 'list', 'in-view', box] as const,
    /** What a crowded city leaves out of a region's list, one kind's or every kind's (`null`), under the list's prefix so a write that refetches the list refetches it (#2201). */
    tail: (regionId: Id, kindId: Id, includeChildren = false) =>
      ['experiences', 'by-region', regionId, 'tail', kindId, includeChildren ? 'with-children' : 'alone'] as const,
    /** The works a region's places show, all of them or as asked. */
    works: (regionId: Id, asked: { venueId: Id; search: string }) => ['experiences', 'by-region', regionId, 'works', asked] as const,
    tailCounts: (regionId: Id, query: GroundsQuery | null) =>
      ['experiences', 'by-region', regionId, 'tail-counts', query] as const,
    /** What one row of a long list is drawn with (#3718): under the lists' prefix, so what makes them stale reaches it. */
    card: (id: Id) => ['experiences', 'card', id] as const,
    search: (query: string) => ['experiences', 'search', query] as const,
    kinds: ['experience-kinds'] as const,
    regionLocationsAll: ['region-locations'] as const,
    /** A region's location batch, both `includeChildren` variants of it. */
    regionLocationsIn: (regionId: Id) => ['region-locations', regionId] as const,
    regionLocations: (regionId: Id, includeChildren: boolean) =>
      ['region-locations', regionId, includeChildren] as const,
    /**
     * A region's outlines and lines in one view (ADR-0241), under its batch's
     * key, so every write that refetches the batch refetches them. The box is
     * snapped (`groundsView.ts`), which makes two views that ask the same
     * question one cache entry.
     */
    regionGrounds: (regionId: Id, includeChildren: boolean, query: GroundsQuery) =>
      ['region-locations', regionId, includeChildren, 'grounds', query.zoom, query.box] as const,
    worldPointsAll: ['world-points'] as const,
    /**
     * The key a world-points answer is cached under: the whole question,
     * nothing else. React Query hashes it structurally, so two views that ask
     * the same question are one cache entry — which is what snapping the box
     * (`worldPointsView.ts`) is for.
     */
    worldPoints: (query: WorldPointsQuery) =>
      ['world-points', query.kindId, query.detail, query.box] as const,
  },

  discover: {
    experiencesAll: ['discover-experiences'] as const,
    /** One kind's list in a region, today's or as of a past year (#2653). */
    experiences: (regionId: Id, kindId: Id, year: number | null = null) =>
      (year === null ? ['discover-experiences', regionId, kindId] as const
        : ['discover-experiences', regionId, kindId, year] as const),
    regionCountsAll: ['discover-region-counts'] as const,
    /** One level of the tree's counts, today's or as of a past year. */
    regionCounts: (worldViewId: Id, parentId: Id, year: number | null = null) =>
      (year === null ? ['discover-region-counts', worldViewId, parentId] as const
        : ['discover-region-counts', worldViewId, parentId, year] as const),
  },

  curation: {
    /** Every page of the queue, under whatever filter: what an answer invalidates. */
    seriesCandidates: (id: Id, readAt?: string) => ['curation', 'seriesCandidates', id, readAt] as const,
    reviewQueueAll: ['curation', 'reviewQueue'] as const,
    reviewQueue: (...page: readonly unknown[]) => ['curation', 'reviewQueue', ...page] as const,
    /** The names of the places a short list on the queue's map shows (#2501): outside `reviewQueueAll`, since an answer renames nothing. */
    reviewQueueMapNames: (placeIds: readonly number[]) => ['curation', 'reviewQueueMapNames', ...placeIds] as const,
    /** The regions a review Region chip found by name (#1920, #2349), for the text typed. */
    reviewRegionSearch: (query: string) => ['curation', 'reviewRegionSearch', query] as const,
    /** The people and events a name finds on Wikidata, for whom a place commemorates (#2144). */
    commemorationSearch: (query: string) => ['curation', 'commemorationSearch', query] as const,
    /** The places a name finds on Wikidata, for where a famous work is shown (#1751). */
    workVenueSearch: (query: string) => ['curation', 'workVenueSearch', query] as const,
    /** The admission pins in scope (#1369): every one, or one place's. What a hand-back invalidates. */
    admissionPinsAll: ['curation', 'admissionPins'] as const,
    admissionPins: (experienceId: Id | null) => ['curation', 'admissionPins', experienceId] as const,
    /** Every kind of one place and where it stands (#2022). A keep-out or a put-back invalidates the place's;
     *  a hand-back and a separation, which change a kind's standing from elsewhere in the dialog, every one. */
    placeKindsAll: ['curation', 'placeKinds'] as const,
    placeKinds: (experienceId: Id) => ['curation', 'placeKinds', experienceId] as const,
    /** What the List says of a World Heritage Site, for the curator's card (#2648). A correction invalidates the place's. */
    placeHeritage: (experienceId: Id) => ['curation', 'placeHeritage', experienceId] as const,
    placeClosures: (experienceId: Id) => ['curation', 'placeClosures', experienceId] as const,
    pastPositions: (experienceId: Id) => ['curation', 'pastPositions', experienceId] as const,
    /**
     * The dated facts of a place a curator corrects (#3353), its standing among them. A change invalidates the place's, since
     * one fact moves another: a ruin closes a gap in the standing; so does whatever changes its kinds, which decide what may be
     * added: a crowded city's Apply, which takes many places out of theirs, invalidates every one.
     */
    datedFactsAll: ['curation', 'datedFacts'] as const,
    datedFacts: (experienceId: Id) => ['curation', 'datedFacts', experienceId] as const,
    /** A place's parts and the wholes it is a part of (#2118). A word on a pair invalidates every place's, since it moves two cards. */
    placePartsAll: ['curation', 'placeParts'] as const,
    placeParts: (experienceId: Id) => ['curation', 'placeParts', experienceId] as const,
    /** The places a part section's search offers, by place, role and the name typed (#2118). */
    partCandidatesAll: ['curation', 'partCandidates'] as const,
    partCandidates: (experienceId: Id, role: 'part' | 'whole' | 'line' | 'same', q: string) =>
      ['curation', 'partCandidates', experienceId, role, q] as const,
    scopes: ['curator-scopes'] as const,
    /** Every read of the crowded-city window (#2282): what an answer invalidates, since a pin recounts its neighbours. */
    crowdingWindowAll: ['curation', 'crowdingWindow'] as const,
    /** A group's places as its region page shows them, by the group's key (`crowdKeyOf`, #2358). */
    crowdingGroup: (groupKey: string) => ['curation', 'crowdingWindow', 'group', groupKey] as const,
    /** One place in its own circle, by its membership (#2358). */
    crowdingPlace: (membershipId: Id) => ['curation', 'crowdingWindow', 'place', membershipId] as const,
    /** Every crowded city, by region, kind and type (#2282, #3084): every read of them, what an Apply invalidates. */
    crowdedGroups: ['curation', 'crowdedGroups'] as const,
    /** Those within one region, or placed in none (#2349). */
    crowdedGroupsWithin: (region: number | 'none') => ['curation', 'crowdedGroups', region] as const,
    /** The Wikivoyage articles that use a membership's item (#2520), read when a curator opens them. */
    guideArticles: (membershipId: number) => ['curation', 'guideArticles', membershipId] as const,
    articleLead: (placeId: number, article: string | null) => ['curation', 'articleLead', placeId, article] as const,
    /** Under `reviewQueueAll`: an answer, or a place's card closing, changes which neighbour a kind has kept or turned away. */
    /** Outside `reviewQueueAll`: an answer changes no kind's rule, only a run does. */
    kindRule: (kindId: number) => ['curation', 'kindRule', kindId] as const,
    /** Under `reviewQueueAll`: a run moves a membership's figures and lines, and an answer that publishes or refuses a place moves its kind's best-known place. */
    admissionFigures: (membershipId: number) => ['curation', 'reviewQueue', 'admissionFigures', membershipId] as const,
  },

  /** Per user: each key names the caller. */
  visited: {
    experiencesAll: ['visited-experiences'] as const,
    experiences: (userId: Caller, kindId: Id) => ['visited-experiences', caller(userId), kindId] as const,
    treasuresAll: ['viewed-treasures'] as const,
    treasures: (userId: Caller, experienceId: Id) => ['viewed-treasures', caller(userId), experienceId] as const,
    regionsAll: ['visited-regions'] as const,
    regions: (userId: Caller, worldViewId: Id) => ['visited-regions', caller(userId), worldViewId] as const,
    /**
     * The reader's ticks an edit moved and asks about, under the view's key, so
     * a tick on a region that answers one reads them again (ADR-0219 decision 6).
     */
    movedRegions: (userId: Caller, worldViewId: Id) => ['visited-regions', caller(userId), worldViewId, 'moved'] as const,
    /**
     * The reader's places in two or more regions of the view and their sides
     * (ADR-0219 decision 5), under the view's key, so a region tick or untick
     * there reads them again.
     */
    placeSides: (userId: Caller, worldViewId: Id) => ['visited-regions', caller(userId), worldViewId, 'sides'] as const,
    tripsAll: ['visit-trips'] as const,
    /** A visit's trips, by its key (`visitKey`): a place's, a work's or a region's. */
    trips: (userId: Caller, visit: string) => ['visit-trips', caller(userId), visit] as const,
    /** The mutation key every write of a visit carries, so one read says whether any is on its way (#2120). */
    write: ['visit-write'] as const,
  },

  ai: {
    settings: ['ai-settings'] as const,
    usage: ['ai-usage'] as const,
    rules: ['ai-rules'] as const,
    jevUsage: ['ai-jev-usage'] as const,
  },

  admin: {
    sources: ['admin', 'sources'] as const,
    experienceCounts: (worldViewId: Id, sourceId: Id) => ['admin', 'experienceCounts', worldViewId, sourceId] as const,
    dataAssertions: ['admin', 'data-assertions'] as const,
    dumps: ['admin', 'dumps'] as const,
    curators: ['admin', 'curators'] as const,
    /** Every read of one curator's trail, and of the feed across curators: what a take-back invalidates, being an act of its own. */
    curatorActivityAll: ['admin', 'curatorActivity'] as const,
    curatorActivity: (userId: Id, filters: object = {}) => ['admin', 'curatorActivity', userId, filters] as const,
    curationActivityAll: ['admin', 'curationActivity'] as const,
    curationActivity: (filters: object) => ['admin', 'curationActivity', filters] as const,
    userSearch: (query: string) => ['admin', 'userSearch', query] as const,
    regionSearch: (worldViewId: Id, query: string) => ['admin', 'regionSearch', worldViewId, query] as const,
    coverageRegionSearch: (worldViewId: Id, query: string) =>
      ['admin', 'coverageRegionSearch', worldViewId, query] as const,
    gapMoveSearch: (worldViewId: Id, query: string) => ['admin', 'gapMoveSearch', worldViewId, query] as const,
    syncLogsAll: ['admin', 'syncLogs'] as const,
    syncLogs: (page: number, rowsPerPage: number) => ['admin', 'syncLogs', page, rowsPerPage] as const,
    syncLog: (logId: Id) => ['admin', 'syncLog', logId] as const,
    syncChanges: (logId: Id, significantOnly: boolean, page: number) =>
      ['admin', 'syncChanges', logId, significantOnly, page] as const,
    wikidataCache: (sourceId: Id) => ['admin', 'wikidata-cache', sourceId] as const,
    wvExtractStatus: ['admin', 'wvExtract', 'status'] as const,
    wvImport: {
      importStatus: ['admin', 'wvImport', 'importStatus'] as const,
      matchTree: (worldViewId: Id) => ['admin', 'wvImport', 'matchTree', worldViewId] as const,
      matchStats: (worldViewId: Id) => ['admin', 'wvImport', 'matchStats', worldViewId] as const,
      coverage: (worldViewId: Id) => ['admin', 'wvImport', 'coverage', worldViewId] as const,
      childrenCoverage: (worldViewId: Id) => ['admin', 'wvImport', 'childrenCoverage', worldViewId] as const,
      rematchStatusAll: ['admin', 'wvImport', 'rematchStatus'] as const,
      rematchStatus: (worldViewId: Id) => ['admin', 'wvImport', 'rematchStatus', worldViewId] as const,
      mapCredits: (worldViewId: Id, urls: readonly string[]) => ['admin', 'wvImport', 'mapCredits', worldViewId, urls] as const,
    },
  },
} as const;
