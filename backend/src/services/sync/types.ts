/**
 * Types for experience sync services
 */

import type { AdmissionWhy } from '@tyr/shared/admission';
import type { PlaceTypeOf, TypedKindSlug } from '@tyr/shared/placeTypes';
import type { Commemorates, Depicts } from '@tyr/shared/commemorates';
import type { Maker } from '@tyr/shared/makers';
import type { MadeDate } from '@tyr/shared/lifetime';
import type { Operation } from '../operationProgress.js';
import type { LiveRequests } from '../liveRequests.js';
import type { PaidQuestions } from '../ai/paidQuestions.js';
import type { UnreadWhy } from '../jev/askPairs.js';
import type { FieldChange } from './changeSet.js';
import type { LinkPeriod } from '../../db/linkPeriodsWriter.js';
import type { WikidataReading } from './fieldEvidence.js';
import type { StatedValues } from './heldValues.js';

/**
 * Progress tracking for background sync operations
 */
export interface SyncProgress {
  cancel: boolean;
  /**
   * What is running: a sync, a repair of the stored pictures, or a search for
   * the Wikidata items of World Heritage components (#1272), all started from
   * the same card. Sent with the status so the panel says which it is following
   * after a reload, rather than remembering what button was pressed — a repair
   * ends with its own count, a sync with what happens next.
   */
  kind: 'sync' | 'repair' | 'components';
  status: 'fetching' | 'processing' | 'complete' | 'failed' | 'cancelled';
  statusMessage: string;
  progress: number;
  total: number;
  created: number;
  /**
   * How many of `created` are casts given a place of their own, and of how
   * many works (#2790): what the run's line says beside the count.
   */
  castsCreated?: { places: number; works: number };
  /** How many of `created` are parts of serial sites, and of how many sites (#2652). */
  partsCreated?: { places: number; sites: number };
  updated: number;
  /** Rows the run touched that turned out identical — counted, never stored. */
  unchanged: number;
  /** Rows still present that this run did not see. */
  missing: number;
  /** Field-level divergences the curated_fields guard refused to apply. */
  curatedConflicts: number;
  /**
   * Rows a reader can already see whose every proposed change the source's
   * gate kept out, so a verdict is waiting on each (#523). A subset of
   * `unchanged` — nothing was written — counted again so a gated run stops
   * reading as one that touched nothing.
   */
  held: number;
  /** Entities the source offered that this source does not hold. Not errors. */
  filtered: number;
  errors: number;
  currentItem: string;
  logId: number | null;  // ID of the sync log entry in DB
  /** A preview run: the changeset is computed, experiences are not written. */
  dryRun: boolean;
  /**
   * What the run said of the curators' pins on admission (#1370), once it has:
   * how many it asked about again, how many it agrees with, and how many it
   * disagrees with in the very words the curator answered, left standing.
   */
  pins?: PinTally;
  /**
   * What the run asked of the places its source offers (#1770), once it has:
   * how many it read, how many fewer than two visit witnesses vouch for, and
   * how many it asked a curator about.
   */
  visitQuestions?: VisitQuestionTally;
  /** What the run asked outside services, by host (`liveRequests.ts`); set as it ends. */
  liveRequests?: LiveRequests;
  /** What the run's paid questions cost, by model (`ai/paidQuestions.ts`); set as it ends. */
  paidQuestions?: PaidQuestions;
  /**
   * A model a step asked that its provider no longer serves (#3086), once one
   * answered so: the step, the AI Settings row its model is picked on (null
   * for a model the code names, Claude's half of the dedication pair), the
   * model, and how many places it left unread. The run ends `partial`.
   */
  unavailableModel?: { step: string; setting: string | null; model: string; unread: number };
  /** What the check of the run's *Commemorates* lines against their articles came to (#3365), where the run checks them. */
  lineChecks?: LineCheckTally;
  /**
   * Whether the run is asking about its offered places (#1770): its last step,
   * after the items, which a Cancel stops on its own (`isCancellable`).
   */
  askingVisitQuestions?: boolean;
  /** Whether the run is dating the parts of extended sites (#3562): a last step too, which a Cancel stops on its own. */
  datingParts?: boolean;
  /**
   * What the run proposed of its offered places' closures and seasons from
   * OpenStreetMap's opening hours (#2649), once it has: nothing where no
   * object of the layer carries any.
   */
  timeProposals?: TimeProposalTally;
  /** What a run of a source of `ADDRESSED_SOURCES` changes of its places' addresses (#1193), once it has read them. */
  addresses?: Record<'wikidata' | 'osm', AddressTally>;
  /** The places keeping an outline whose relation is broken on OpenStreetMap now, by name and id (#3876), once Archaeology's are written. */
  brokenOutlines?: string[];
  /** What Famous people's markers could not read of the layer's markers (ADR-0277), once it has asked. */
  lifeMarkers?: LifeMarkersTally;
  /** What Famous people's houses read of the places that may be a home, and could not (ADR-0293), once it has. */
  lifeHomes?: LifeHomesTally;
  /** What the World Heritage run knows of when each part of an extended site joined (ADR-0322), once it has read it. */
  partYears?: PartYearsTally;
  /** The built places whose articles a run read for the year they were finished (ADR-0362), and those it could not, once it has. */
  articleYears?: ArticleYearsTally;
  /**
   * The step the run is on, of how many, and how far through it (#1356), for
   * a run that reports through the shared shape: the component item finder
   * and the picture repairs so far.
   */
  operation?: Operation;
  /**
   * The sources of the pass this run is part of, in the order they run
   * (ADR-0132): a Cancel on any of them stops the pass. Absent on a run that
   * shares no gather.
   */
  passSources?: number[];
  /**
   * A dry run of some of its pass's sources alone (`SyncRunOptions.alone`),
   * which its closing line says, so it is never read as the whole pass.
   */
  alone?: boolean;
  /**
   * The pass's shared steps a dry run read back rather than made (#2424,
   * ADR-0196), which its closing line says: one object for every source of
   * the pass, filled as each step is read.
   */
  keptGather?: KeptGatherNote;
  /**
   * The run's own steps go on after its items (#1805, `afterRun.ts`): the
   * items of the components it left without one, the near-places pairing.
   * Set once the run's writer has ended, before its entry would be dropped,
   * so the release the writer scheduled leaves the entry to those steps,
   * which release it when they end.
   */
  continues?: boolean;
  /**
   * The places the run created or moved: set as the run ends, for the steps
   * after the run, which read their outlines from the OpenStreetMap layer
   * (#3293). Empty on a preview, which moves nothing.
   */
  moved?: number[];
}

/** What a run asked of the places its source offers (#1770). */
export interface VisitQuestionTally {
  read: number;
  short: number;
  asked: number;
  /** Of `asked`, the places Jev reads as gone, asked for their end rather than offered a refusal (#3085). */
  gone?: number;
  /** A Cancel stopped the asking: the places not read are read by the next run. */
  stopped?: boolean;
  /** Places the map or their article's lead could not be read for, left for the next run. */
  unread?: number;
  /** The asking failed (a source not answering, a write refused): nothing was asked, and the next run asks. */
  failed?: boolean;
  /** The AI spending limit stopped Jev's reads (#2955): the places it left unread, read by the next run, and which limit. */
  limited?: { notRead: number; period: 'day' | 'month' };
}

/** What a run proposed of its offered places' closures and seasons (#2649). */
export interface TimeProposalTally {
  /** The layer's objects with opening hours that carry an offered place's item. */
  objects: number;
  /** Proposals written for a curator (on a preview, those it would write). */
  proposed: number;
  /** Unanswered proposals taken back, as the objects no longer say them. */
  withdrawn: number;
  /** The step failed: nothing was proposed, and the next run proposes. */
  failed?: boolean;
}

/** The places whose *Commemorates* line a run checked against the lead of its article (`places/lineCheck.ts`). */
export interface LineCheckTally {
  /** Both models answered about the line. */
  checked: number;
  /** The check refused a name of the line, or one a step would have put on it. */
  dropped: number;
  /** The lead could not be fetched, or a model gave no answer: the place's line stands as it was. */
  unread: number;
  /** The AI spending limit that stopped the run's calls, where one did. */
  limited?: 'day' | 'month';
  /** The run asked the most questions one may (`LINE_CALLS_PER_RUN`) and left lines for the next. */
  spent?: true;
}

/** The photos of Commons given to famous people's places whose source names no picture (`lifeMarkers/placePhotos.ts`). */
export interface PlacePhotosTally {
  /** Places written with one. */
  given: number;
  /** Places the kept copy was not looked through for, which keep the picture they hold. */
  unread: number;
}

/** The markers of famous people a run knows nothing of (ADR-0277): none of them is read as a no. */
export interface LifeMarkersTally {
  /** Markers the map gives no inscription of, and no photo beside them says anything of. */
  silent: number;
  /** Markers without an inscription a photo beside them speaks for (ADR-0294). */
  fromPhotos: number;
  /** Held markers without an inscription left as they are, since their photos were not read. */
  photosStanding: number;
  /** New ones left out for the same reason. */
  photosWaiting: number;
  /** Markers left out because the person only studied there (ADR-0294). */
  studied: number;
  /** Held markers left as they are, their inscription unread. */
  standing: number;
  /** New markers left for the next run, their inscription unread. */
  waiting: number;
  /** Why any was left unread; null where every inscription was read. */
  why: UnreadWhy | null;
  /** People of the markers written of whom it was not read what they did there: the card says what it said, or only that the place is of their life. */
  actsUnread: number;
  /** Why any was; null where every one was read. */
  actsWhy: LifeMarkersTally['why'];
  photos: PlacePhotosTally;
}

/** When the parts of the extended World Heritage sites joined the List, as a run left them (ADR-0322). */
export interface PartYearsTally {
  /** The parts those sites are listed with. */
  parts: number;
  /** Of them, those whose year is known, a curator's among them. */
  known: number;
  /** Of the others, those the run could not read of. */
  unread: number;
  /**
   * Why; null where every one was read. Beside Jev's own reasons: Wikipedia did
   * not give the articles, the run had no request of its share left for them, a
   * Cancel stopped the reading, or it failed.
   */
  why: NonNullable<LifeMarkersTally['why']> | 'articles' | 'requests' | 'cancelled' | 'step' | null;
  /** The years worked out that could not be written; the next run writes them. */
  unwritten: number;
  /** The step failed before it dated anything. */
  failed?: true;
}

/** What Famous people's houses read in the biographies of famous people (ADR-0336). */
export interface LifeBiographiesTally {
  /** A person and a place their biography names, each asked about once. */
  pairs: number;
  /** Those read as a place of their life. */
  taken: number;
  /** Those Jev has not answered of yet, left for the next run. */
  unread: number;
  /** What this run paid for the reading, in US dollars. */
  usd: number;
}

/** The places a run reads the finishing year of in their Wikipedia articles (#3477, ADR-0362). */
export interface ArticleYearsTally {
  /** The built places with an item, which may have an article. */
  places: number;
  /** Of them, those whose article was not read or asked about: they keep the year they have. */
  unread: number;
  /** Why; null where every one was read. */
  why: PartYearsTally['why'];
}

/**
 * What one run of Famous people's houses read (ADR-0293): the articles of the
 * places that may be somebody's home, and the houses it had to leave as they are.
 */
export interface LifeHomesTally {
  /** Articles read, out of the copy of them (ADR-0300). */
  articles: number;
  /** Held houses left as they are, unread. */
  standing: number;
  /** New places Jev did not answer of, left for the next run: whose home they were, or whether the article means that person. */
  waiting: number;
  /** How many times a person was refused a house whose article means somebody else of their name (ADR-0317). */
  namesakes: number;
  /** How many times somebody on no list was refused a house, as there for a post alone: a museum's director (ADR-0327). */
  posts: number;
  /** Houses left out, as no list names anybody there and none of them draws a traveller (ADR-0328). */
  undrawn: number;
  /** Houses left out because the person only studied there (ADR-0294). */
  studied: number;
  /** New places whose article the copy does not hold, left for a build of it that does. */
  noArticle: number;
  /** Linked items the Wikidata copy does not hold, which nobody was asked about. */
  unknown: number;
  /** Why Jev left any unread; null where it answered of every person. */
  why: UnreadWhy | null;
  /** What was read in the biographies; null where their copy is not built, so that none was. */
  biographies: LifeBiographiesTally | null;
  /** People of the houses written, there by their own statement or biography, of whom the article was not read for what they did. */
  actsUnread: number;
  /** What the run changes of the houses' addresses, by who says them (#1193). */
  addresses: Record<'wikidata' | 'osm', AddressTally>;
  /** The calls the run made to Jev, what they cost in US dollars, and the most a run may spend. */
  calls: number;
  usd: number;
  limitUsd: number;
  photos: PlacePhotosTally;
}

/** How many places a run gives an address they had none of, another one, or none any more. */
export interface AddressTally {
  gained: number;
  changed: number;
  lost: number;
}

/** When each of the place pass's shared steps a dry run read back was kept, and the builds its key names. */
export interface KeptGatherNote {
  places?: Date;
  pool?: Date;
  builds?: string;
}

/** What a run said of the source's pins on admission (#1370). */
export interface PinTally {
  /** Asked anew this run. */
  asked: number;
  /** A question standing from an earlier run that this run still asks (`stillAsks`). */
  waiting: number;
  agreed: number;
  standing: number;
}

/**
 * How a run of a source is started from the admin panel: a preview, a full
 * collection that uses nothing kept, and whether to ask again about every pin
 * it disagrees with (#1370), not only the ones whose reason has changed.
 */
export interface SyncRunOptions {
  dryRun?: boolean;
  refreshCache?: boolean;
  askAboutPins?: boolean;
  /**
   * The sources of a pass a dry run runs, the rest of the pass left out
   * (#2424): the shared gather is made whole, as every run of the pass makes
   * it, and only these sources take their share. Absent, every source runs. A
   * real pass always runs every source (`runSyncPass` refuses otherwise).
   */
  alone?: readonly number[];
}

/**
 * Store for tracking running syncs by sourceId
 */
export const runningSyncs = new Map<number, SyncProgress>();

/**
 * UNESCO API record structure
 */
export interface UnescoApiRecord {
  id_no: string;
  name_en: string;
  name_fr?: string;
  name_es?: string;
  name_ru?: string;
  name_ar?: string;
  name_zh?: string;
  short_description_en?: string;
  short_description_fr?: string;
  /** The portal's own word for the site's type: `"Cultural"`, `"Natural"` or `"Mixed"`. */
  category: string;
  /**
   * The site's point, `{lon, lat}`. Not `coordinates`, which the dataset writes as
   * a GeoJSON MultiPoint of every component since 2026-10-20 (#1803).
   */
  geo_point_2d?: {
    lat: number;
    lon: number;
  };
  /** The year, as a string: `"2003"`. Every scalar this portal sends is one. */
  date_inscribed?: string | number;
  /** The years of the site's decisions, its extensions' among them: `"1993, 2015"`. Not which part came with which (#2662). */
  secondary_dates?: string | null;
  /** `"True"` / `"False"` — the portal's booleans are strings. See `isSet`. */
  danger?: string | number | boolean;
  /**
   * The dated listing: `"Y 2013"` for a site on the List of World Heritage in
   * Danger, and an explicit `null` for one that is not — including a site taken
   * off the list, whose entry the portal empties rather than negating.
   */
  danger_list?: string | null;
  /**
   * The inscription criteria, as "(i)(ii)(iii)(iv)".
   *
   * `criteria_txt` and not `criteria`: the latter is what this importer asked
   * for until 2026-08-21 and is a field the whc001 dataset does not have, so
   * every one of the 1272 imported sites carried no criterion tag at all.
   */
  criteria_txt?: string;
  /** The inscribed property's area in hectares; the dataset's 0.0 is no area (`unescoHeritage.ts`). */
  area_hectares?: number;
  // Multi-location support for serial nominations
  components_list?: string; // JSON: [{"name": "Hanklit", "ref": "1758-001", "latitude": 56.895649, "longitude": 8.751962}]
}

/**
 * Parsed location from UNESCO components_list
 */
export interface ParsedLocation {
  name: string;
  externalRef: string;
  lat: number;
  lon: number;
  /** Set where the list counts the longitude from an old meridian: `lon` is then the run's reading of it (`oldMeridians.ts`). */
  oldMeridian?: OldMeridianReading;
}

/** What a list line's coordinate was, where the run read it from an old national meridian (ADR-0360). */
export interface OldMeridianReading {
  /** The meridian the longitude is counted from: "Madrid". */
  meridian: string;
  /** The longitude as the list gives it. */
  publishedLon: number;
}

// =============================================================================
// Wikidata Museum Types
// =============================================================================

/**
 * Raw museum details from Wikidata SPARQL query
 */
export interface WikidataMuseum {
  museumQid: string;
  museumLabel: string;
  description: string | null;
  lat: number | null;
  lon: number | null;
  imageUrl: string | null;
  /** Every value the item states as equally good as the ones here, by fact (`heldValues.ts`). */
  stated: StatedValues;
  website: string | null;
  articleUrl: string | null;
}

/**
 * Artwork processed and ready for treasures insertion
 */
/** What a museum holds of a work made in several copies: the copy's own item and picture, each null where Wikidata has none (`museum/workCopies.ts`). */
export interface HeldCopy {
  item: string | null;
  imageUrl: string | null;
}

export interface ProcessedContent {
  externalId: string;       // Wikidata QID
  name: string;
  /**
   * The class the work was collected under, as a reader sees it: `painting`, `fresco`, `icon`.
   * Open rather than an enum since the bounded class closure replaced the hand-picked type list.
   */
  treasureType: string;
  /** Every maker the source names, in no asserted order. Empty where none is recorded (#720). */
  artists: string[];
  /** The names of `artists` held by attribution alone (ADR-0320); absent where nobody is in doubt. */
  attributedArtists?: string[];
  /** When it was made, as precisely as the source states it (`treasures.made_*`, #2651); null where none is stated. */
  made: MadeDate | null;
  imageUrl: string | null;
  /** Every value the item states as equally good as the ones here, by fact (`heldValues.ts`); absent where the reader names one alone. */
  stated?: StatedValues;
  sitelinksCount: number;
  /**
   * Where a find was dug up (`P189`), held as the work's `found_at_item` and
   * `found_at_label` so the card can say "found at Mycenae" (ADR-0058
   * decision 3). A work is global by `external_id`, so **absent** is a kind
   * whose works were made where they hang, which keeps what is stored;
   * **`null`** is a kind that read the item and found no discovery place,
   * which clears it; a place replaces it.
   */
  findSpot?: { qid: string; label: string } | null;
  /**
   * The source that handed the work to this venue and the line its changeset
   * shows, the refusing kind and its reason (ADR-0102): the placement it
   * makes says `hand_over` and names that source. Absent on a work the kind
   * kept itself.
   */
  handedBy?: { sourceId: number; words: string };
  /**
   * What placed the work where its own statements did not, which the
   * placement this run makes holds as its `evidence` (ADR-0225 narrowing
   * ADR-0166 decision 3): `'shelf'` where only English Wikipedia's
   * collection shelf names the venue, `'venue_side'` where the venue's
   * statements about what it holds found it (#890). Absent: the work's own
   * location or collection statement.
   */
  placedBy?: 'shelf' | 'venue_side';
  /**
   * The series the work stands for at this place, by their items
   * (`museum/seriesVersions.ts`, #1733): *Dance (I)* at MoMA, where the series
   * *Dance* was written. Absent on every other work.
   */
  versionOf?: readonly string[];
  /**
   * The museum's own copy of a print or a cast (#1733), which the link holds;
   * null for a work that is one original, which clears it. Absent on a kind
   * that does not ask, which keeps what the link holds.
   */
  copy?: HeldCopy | null;
  /**
   * The Wikipedia article the work links (#1608, #2717): English where it has
   * one, else the one most read
   * (`museum/workArticles.ts`). **Absent** where the run did not ask, and the
   * row keeps what it holds; **`null`** where the run asked and the work has
   * none; a URL otherwise, whose host is its edition (`treasures.wikipedia_url`).
   */
  wikipediaUrl?: string | null;
  /**
   * Whether the readership door opened for the work this run (ADR-0056): it is
   * Iconic below the sitelinks line. Absent on a run with no door.
   */
  readIconic?: boolean;
  /**
   * When the work was at this place, as the run reads it (`museum/linkPeriods.ts`,
   * #2622): an open period from the earliest start where it hangs today, the
   * departures where it left on a stated day, and an empty list where the
   * statements date nothing. **Absent** where the kind reads none, and the link
   * keeps what it holds.
   */
  linkPeriods?: readonly LinkPeriod[];
}

/**
 * Museum with its collected artworks, ready for processing
 */
export interface CollectedMuseum {
  qid: string;
  label: string;
  artworks: ProcessedContent[];
  details?: WikidataMuseum;
  /**
   * The most famous iconic work this museum holds — the reason it is in the catalogue at all,
   * and what makes that reason nameable on the curation screen.
   */
  admittedFor?: { qid: string; label: string };
  /**
   * The curator's question on a museum only the readership door admitted
   * (ADR-0056): the work and what it read, as a code and its evidence (#2650).
   */
  admissionWhy?: AdmissionWhy | null;
  /** True on a museum only the readership door admitted: it arrives held whatever the source's gate (`doorArrival`, ADR-0258). */
  arrivesHeld?: boolean;
}

// =============================================================================
// Wikidata Landmark Types (the place kinds with one point, and a work's casts)
// =============================================================================

/**
 * One cast of a work cast more than once, as the run writes it: a place of its
 * own, a part of the role copy, named for where it stands (ADR-0232 decision 4).
 */
export interface LandmarkCast {
  /** The id of the coordinate statement it is read from, its record's key in the work (`castKey`). */
  key: string;
  name: string | null;
  lat: number;
  lon: number;
}

/**
 * The kinds a landmark record carries a type of: every typed kind but the three
 * filled by records of their own (UNESCO's, Places of worship's, Archaeology's),
 * so a new place kind's types join the record by its vocabulary alone.
 */
type LandmarkKindSlug = Exclude<TypedKindSlug, 'world-heritage' | 'places-of-worship' | 'archaeology'>;

/**
 * Raw landmark record from Wikidata SPARQL query
 */
export interface WikidataLandmark {
  qid: string;              // e.g., "Q189764" (Statue of Liberty)
  label: string;
  description: string | null;
  lat: number;
  lon: number;
  /**
   * The casts of a work cast more than once — *Maman* in Bilbao, Ottawa,
   * London and Minato — each a place of its own and a part of the work
   * (ADR-0232 decision 4). Absent for a work that stands in one place;
   * `lat`/`lon` are then the point, and otherwise the kept one the verdict was
   * read on, the work's record's view.
   */
  casts?: LandmarkCast[];
  imageUrl: string | null;
  /** Every value the item states as equally good as the ones here, by fact (`heldValues.ts`). */
  stated: StatedValues;
  /**
   * Who made it and in what role, as the pass's gather read its item
   * (`places/attachMakers.ts attachMakers`, #2651). Absent where the gather read
   * none of it, and the place's list then stands as it is.
   */
  makers?: Maker[];
  sitelinks: number;
  /**
   * The type within the kind the run fills, in that kind's own vocabulary
   * (`@tyr/shared/placeTypes`). Parks & gardens' is here for its dry run
   * (#2254); no source writes it yet.
   */
  type: PlaceTypeOf<LandmarkKindSlug>;
  /** The tier that admitted it where it is not the world's: ADR-0171's surroundings tier (#2178). */
  tier?: 'surroundings';
  /**
   * Every `P31` the entity carries, as the rule read them. Stored on the run's
   * membership's rule reads (`ruleReads.ts`) so that Catalogue Checks can ask, of what is
   * admitted, whether a class the rule refuses is among them.
   */
  classes: string[];
  /**
   * Whether an artwork class answered the rule — the sculptural and fountain
   * closures or a pinned structure, what lifts a building's veto — or the
   * street-art rule admitted the place for the art painted on it (#2035).
   * Stored with the membership's rule reads (`ruleReads.ts`), so the check reads the
   * rule's own answer.
   */
  artwork: boolean;
  articleUrl: string | null;
  website: string | null;
  /**
   * The curator's question from the door that alone admitted the row under
   * the line: the readership door's, a work's year against the bar (#2033),
   * or the guide door's, that a Wikivoyage guide uses the place (the third bar of ADR-0175
   * decision 1, which the guide door of ADR-0167 became).
   * Absent on a row the line admits. A code and its evidence (#2650).
   */
  admissionWhy?: AdmissionWhy | null;
  /**
   * The English Wikipedia categories that named the place where no class of
   * the kind does (#2171): Monuments & memorials' monuments categories.
   * Stored with the membership's rule reads (`ruleReads.ts`), so a later run
   * keeps the place by them when it cannot read the categories again.
   */
  wikipediaCategories?: string[];
  /**
   * Whom or what the place commemorates, read once the kind has decided
   * (`places/commemorates.ts`, #2144): the place's own field, shown on its
   * card. Absent where no step of the reading names anyone.
   */
  commemorates?: Commemorates;
  /**
   * Whether the pass could not read whom the place commemorates: a lead it
   * could not fetch, a model could not answer about, or the two models read
   * differently (`CommemorationReadings`).
   * The run leaves the place's *Commemorates* as it is.
   */
  commemoratesUnread?: true;
  /**
   * The items the check of the line against the place's article dropped
   * (`places/lineCheck.ts`, #3365), an empty list where it dropped none.
   * Absent where the run checks no line.
   */
  commemoratesDropped?: readonly string[];
  /** Both models answered about the line as it is read (`LineCheck.checked`); absent where the check does not ask about it. */
  commemoratesChecked?: true;
  /**
   * The people and figures a work depicts, read with `commemorates`: the
   * holy figures a step reading what the work shows names (#2404), then
   * everyone else its `P180` names (#2436). Christ the Redeemer depicts Jesus
   * Christ, the Republic Monument its five founders. Absent where no one is
   * named.
   */
  depicts?: Depicts;
}

/**
 * Processed experience data ready for DB insertion
 */
export interface ProcessedExperience {
  sourceId: number;
  externalId: string;
  name: string;
  nameLocal: Record<string, string>;
  subtitle: string | null;
  description: string | null;
  /** The type within the kind; `null` for a museum (ADR-0045, #814). */
  type: string | null;
  tags: string[];
  /**
   * The record's coordinate; both null where the source sends none, as UNESCO does
   * for the Routes of Santiago de Compostela in France (868): the place is then of
   * shape none, a whole whose parts arrive from other sources (ADR-0218, #3068).
   */
  lat: number | null;
  lon: number | null;
  /** `lat`/`lon` is the anchor of a place of several components, not its own coordinate (ADR-0095). */
  locationIsAnchor?: boolean;
  imageUrl: string | null;
  /** Every value the item states as equally good as the ones here, by fact (`heldValues.ts`); absent with no item. */
  stated?: StatedValues;
  metadata: Record<string, unknown>;
  /** The item each field was read off, where the record does not hold it (`fieldEvidence.ts`, #2695). */
  readFrom?: Readonly<Record<string, WikidataReading>>;
  // Multi-location support
  locations: ParsedLocation[];
}

/**
 * Has this run stopped?
 *
 * One predicate rather than a list repeated at each call site: a copy that
 * missed a status would read a finished run as still running, blocking a retry
 * with 409 and spinning a poller against nothing.
 */
export function isTerminalSyncStatus(status: string): boolean {
  return status === 'complete' || status === 'failed' || status === 'cancelled';
}

/**
 * How a run ended. Lives here rather than in the orchestrator so the modules
 * that report a verdict do not have to import the module that runs the loop —
 * that direction is a cycle.
 */
export type RunVerdict = 'complete' | 'failed' | 'cancelled';

/** One entry in a run's `error_details`. */
export interface ErrorDetail {
  externalId: string;
  error?: string;
  [key: string]: unknown;
}

/**
 * One thing an experience holds, as the record names it (ADR-0026 decision 4).
 *
 * Never a database id: the record has to stay legible after the row it names is
 * renamed, which is the same reason the changeset keeps `name_snapshot` per
 * object. Both halves are nullable because both are nullable in the tables —
 * most UNESCO components carry a reference and no name of their own.
 */
export interface ContentItem {
  name: string | null;
  ref: string | null;
  /** Who handed a work to its venue, and why (ADR-0102): only on a work the venue gained that way. */
  handed_by?: string;
}

/**
 * What a run did to one kind of contents of one experience.
 *
 * `returned` is separate from `added` because the row, its id, and the visit
 * record on it are the same ones as before (ADR-0022) — reported as an arrival
 * it would read as a component the object never had.
 *
 * A writer reports only what it actually performed. A withdrawal the gate is
 * holding until its replacement is published is absent: the point is still on
 * the map, and saying it had gone would be telling a curator the opposite of
 * what a reader sees.
 */
export interface ContentsDelta {
  added: ContentItem[];
  withdrawn: ContentItem[];
  returned: ContentItem[];
  /**
   * Rows the run kept and rewrote — a point that moved, a component renamed.
   *
   * Separate from the three above because it is a different question: those say
   * what a container holds now, and this says that something it already held is
   * not what it was. A queue reading only membership shows a site nothing has
   * happened to on the fortnight its coordinates were re-surveyed.
   *
   * Each carries the item as the record names it (never an id — see
   * `ContentItem`) and the fields `contentsChangeSet` found, in the object's own
   * `FieldChange` vocabulary.
   */
  changed: ContentItemChange[];
}

/** One item a run rewrote, and what it rewrote about it. */
export interface ContentItemChange {
  item: ContentItem;
  fields: FieldChange[];
}

/**
 * The kinds of contents an experience holds.
 *
 * The same two the curation gate already spans — `pending_locations` and
 * `pending_treasures` in the queue's `contents` kind. A list as well as a type,
 * because the response schemas enumerate it for the web (`ContentKind` in
 * `api/responses/curation.ts`).
 */
export const CONTENT_KINDS = ['locations', 'treasures'] as const;

export type ContentKind = (typeof CONTENT_KINDS)[number];

/**
 * What a run did to an object's contents, by kind (ADR-0026 decision 1).
 *
 * Keyed rather than one field per kind so a third kind of contents costs no
 * migration, and partial because a kind the run did nothing to is absent rather
 * than present and empty.
 */
export type ContentsByKind = Partial<Record<ContentKind, ContentsDelta>>;

/** Whether a delta says anything happened. */
function moved(delta: ContentsDelta | undefined): boolean {
  if (!delta) return false;
  return delta.added.length > 0 || delta.withdrawn.length > 0
    || delta.returned.length > 0 || delta.changed.length > 0;
}

/**
 * The contents record for a run's row, or `null` where the run moved nothing.
 *
 * Both halves matter. Dropping the kinds that did nothing keeps a museum's row
 * from claiming a points delta it never computed; returning `null` for the whole
 * thing is what keeps 1235 quiet objects of a UNESCO run out of the changeset,
 * which is the noise ADR-0020 refused to store.
 */
export function recordedContents(byKind: ContentsByKind): ContentsByKind | null {
  const kinds = Object.keys(byKind) as ContentKind[];
  const moving = kinds.filter(kind => moved(byKind[kind]));
  if (moving.length === 0) return null;
  return Object.fromEntries(moving.map(kind => [kind, byKind[kind]]));
}

/**
 * Whether the record carries a field of a part the gate held (ADR-0037).
 *
 * The one predicate behind the run's `held` counter and the changeset row's
 * word, for the part-level half of what `wasHeld` answers about the object's
 * own fields: a visible row the run proposed a change to and kept whole is held
 * whichever level the proposal sits at.
 */
export function contentsHeld(byKind: ContentsByKind | null): boolean {
  if (!byKind) return false;
  return Object.values(byKind).some(delta => delta?.changed.some(
    entry => entry.fields.some(field => field.held),
  ));
}
