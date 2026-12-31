/**
 * What a sync service hands the orchestrator, and what the orchestrator hands
 * back: the config a service is run from, the result of its fetch and of each
 * item, and the context every item is processed in.
 *
 * A module of its own so that the orchestrator's parts — the item outcome, the
 * admission step, the run log — read these shapes without importing the module
 * that runs the loop, which would be a cycle.
 */

import type { AdmissionWhy } from '@tyr/shared/admission';
import type { ChangeSetResult } from './changeSet.js';
import type { SourceCompleteness } from './missingDetection.js';
import type { SyncProgress, ErrorDetail, ContentsByKind } from './types.js';
import type { LifetimeView } from './lifetimeWrites.js';
import type { LifetimeReading } from './places/lifetime.js';

/**
 * An entity the source offered that is not of the kind this source holds —
 * a Wikidata collection answering a museum query, say. Nothing failed, so it is
 * counted apart from errors and leaves the run's status alone.
 */
export interface FilteredEntity {
  externalId: string;
  name: string;
  /** The rule's code and what it read (#2650). */
  why: AdmissionWhy;
  /**
   * Where the rule found it held, when it refused it as another place's:
   * item ids, nearest first (ADR-0102). Written on the refusal, where a works
   * kind that admits one of those places takes the work.
   */
  heldIn?: string[];
  /**
   * On a work cast more than once, the keys of the casts those places hold
   * (`castKey`), whose visits go to the museum's work (ADR-0355 decision 4).
   */
  heldCasts?: string[];
  /**
   * The type the kind's rule reads from the candidate's classes, which decide
   * nothing about admission: a refusal a curator put back is filed under it
   * (`filePutBackTypes`, ADR-0135). Absent from a source whose kind declares
   * no vocabulary (`FetchResult.typeVocabulary`).
   */
  type?: string;
  /**
   * Named only because the source holds the membership refused (#2650): the
   * run writes its code and figures, and neither counts it nor keeps a
   * changeset row for it, since a refusal that stays one is no change.
   */
  standing?: true;
}

/** A row of the source a run neither admitted nor named, as the table holds it. */
export interface UnnamedRow {
  externalId: string;
  type: string | null;
  /** Why it stands refused already; null on a row still admitted, or refused with no reason. */
  refusedFor: AdmissionWhy | null;
}

/**
 * Name a refusal once in `named`, keyed by its id: the first one named, unless
 * that one stands and this one is news, which a changeset has to keep (#2650).
 */
export function nameOnce<E extends FilteredEntity>(named: Map<string, E>, entry: E): void {
  const first = named.get(entry.externalId);
  if (!first || (first.standing && !entry.standing)) named.set(entry.externalId, entry);
}

/** How many refusals a run's line counts, with those named again only for their code (`FilteredEntity.standing`) apart. */
export function refusedWords(refusals: readonly FilteredEntity[]): string {
  const standing = refusals.filter((entry) => entry.standing).length;
  const again = standing ? `, ${standing} still refused from before` : '';
  return `${refusals.length - standing} refused${again}`;
}

export interface FetchResult<T> {
  items: T[];
  fetchedCount: number;
  filtered?: FilteredEntity[];
  /** The closed vocabulary of the kind the run fills, where it declares one (`KindRule.types`). */
  typeVocabulary?: readonly string[];
  /**
   * Objects an admitted row holds that the kind's rule turned down — what the
   * venue-side read refused (#890, `museum/venueSide.ts`): the film in an art
   * museum's collection, the conclave a cathedral's `P276` names. Reported on
   * the run's changeset as `filtered` rows, so a person reads which classes
   * the pool never asked for, and **never marked**: `filtered` is matched
   * against the source's own rows by external id, and an object is not a row
   * of the source — a relic that is also a chapel of the same kind would have
   * its place refused for a verdict taken on the object.
   */
  refusedContents?: FilteredEntity[];
  /**
   * Works part of which another kind's place holds although the run did not
   * refuse them as that place's: the casts in a museum of a group of casts that
   * passed the rule, whatever the line decided of it (#2036). Recorded with the
   * refusals' hand-overs (ADR-0102), so the museum takes the work while the run
   * shows any casts outdoors; never marked through this list.
   */
  handOvers?: FilteredEntity[];
  /**
   * Why this run may not withdraw the contents it stopped seeing, or absent
   * when it may.
   *
   * A collector that measures what it fetched against a floor answers here —
   * the museum run does, over its works (ADR-0044) — and the answer goes three
   * places: onto the log row, so a run that marked nothing because it saw too
   * little is not read as one that found nothing to mark; into every
   * `processItem` call through the context, so the writer marks nothing behind
   * it; and into the run's status, which cannot be `success` while the source's
   * departures are unrecorded. A source whose contents need no floor — points
   * are paired per object — leaves it out.
   */
  withdrawalSkippedReason?: string | null;
  /**
   * Why the run may not withdraw at some of the places it writes contents at,
   * under a floor of their own that the source's own step applies there, or
   * absent: Art Museums' and Archaeology's floor over the venues the source
   * holds a record of and does not write (#3236, #3252). It goes onto the log row and into the run's status as
   * `withdrawalSkippedReason` does, and never into the context, so the places
   * outside that scope withdraw as their own floor allows.
   */
  scopedWithdrawalSkippedReason?: string | null;
  /**
   * The source's rows this run could not read at all, so it says nothing
   * about them: on the local Wikidata subset, an item the subset does not
   * keep on a row a run listed on or after the dump's date — created, or
   * given a coordinate, since (#1462); a marker whose inscription Jev did not
   * read (ADR-0277).
   * Missing detection, the admission sweep, the badge's clear and the pin
   * questions leave them as they are, and the run names them, rather than
   * reading "no answer" as "gone".
   */
  unread?: Array<{ externalId: string; name: string }>;
  /**
   * Why each row the source holds, and the run neither admitted nor named, is
   * out (#3887). It only words what the sweep decides: a row it gives a reason
   * for is refused by the sweep alone, under the sweep's own guards, and one it
   * gives none for is said to be out for no reason the run knows (`not-in-run`).
   */
  whyOut?: (rows: readonly UnnamedRow[]) => Promise<ReadonlyMap<string, AdmissionWhy>>;
  /**
   * A tier of the source's admissions this run did not read (#2178): the
   * surroundings tier, whenever the run did not read it (`surroundings.skipped`). The sweep leaves that tier's admitted memberships as they are —
   * no answer is not a refusal — and they are no arrival of the world tier
   * either, so nothing badges them.
   */
  spareTier?: 'surroundings';
}


/** What a run's `afterItems` step moved in one place's contents, recorded as an item's contents are. */
export interface AfterItemsContents {
  experienceId: number;
  /** The source's own id for the place, as `getItemId` would give it. */
  externalId: string;
  nameSnapshot: string;
  contents: ContentsByKind;
}

/** A place whose contents a run's `afterItems` step failed to write, counted as a failed item is. */
export interface AfterItemsFailure {
  experienceId: number;
  externalId: string;
  nameSnapshot: string;
  error: string;
}

/** What a run's `afterItems` step answers of one place. */
export type AfterItemsOutcome = AfterItemsContents | AfterItemsFailure;

/** What a run is doing, handed to every processItem call. */
export interface SyncRunContext {
  dryRun: boolean;
  syncLogId: number | null;
  /**
   * Register that a place's ground was just written, so the steps after the
   * run read its outline from the OpenStreetMap layer (`SyncProgress.moved`,
   * #3293). Its regions are its commit's (`settle_place_ground()`).
   *
   * Called at the write, not carried back on the result. A service can throw
   * *after* moving a point — the museum one does, since treasures are upserted
   * afterwards — and a returned field is lost when it does. The point has
   * already moved on disk by then, so the object would keep the outline of
   * where it stood until the layer's next build.
   */
  onLocationsChanged: (experienceId: number) => void;
  /**
   * The collector's own verdict on withdrawing contents, carried back to the
   * writer: `FetchResult.withdrawalSkippedReason`, or null where the run may
   * withdraw. Threaded rather than remembered in module state so the order —
   * floor first, withdrawal second, never the reverse — is visible in one place.
   */
  withdrawalSkippedReason: string | null;
  /**
   * Each item's place's lifetime as the source sees it (#1719), keyed by the
   * item's id (`getItemId`), read once before the first item is written. An
   * item absent here is one the run read no lifetime of, and its record's view
   * is left as it stands.
   */
  lifetimes?: ReadonlyMap<string, LifetimeView>;
  /**
   * The day the run read its Wikidata answers, `YYYY-MM-DD`: the subset's dump
   * day for a source that reads the subset, the run's own day otherwise. Each
   * field the run proposes carries it with what it was read from
   * (`fieldEvidence.ts`, #2650).
   */
  readAt?: string;
}

export interface ProcessItemResult {
  outcome: 'created' | 'updated' | 'unchanged';
  experienceId: number | null;
  nameSnapshot: string;
  changeSet: ChangeSetResult;
  /** The row had been flagged missing and the source has produced it again. */
  returnedFromMissing: boolean;
  /**
   * What the run did to the object's contents, by kind (ADR-0026).
   *
   * Optional because a source with nothing to hold has nothing to report, and
   * absent is not the same as an empty delta: one says the question does not
   * apply, the other that it was asked and the answer was nothing.
   */
  contents?: ContentsByKind;
  /**
   * The places the item's write created beside its own: the casts of a work
   * cast more than once given a place of their own (ADR-0232 decision 4).
   * Each is counted as created and listed in the changeset as an arrival, and
   * the run's line says they are casts (#2790).
   */
  castsCreated?: CreatedCast[];
  /**
   * How many parts of a serial site the item's write created, one for each
   * line of the site's list no record held (#2652). Each is counted as
   * created; the site's own row lists them among its added lines.
   */
  partsCreated?: number;
}

/** A cast's place a run created: its place, its key in the work, and the name of where it stands. */
export interface CreatedCast {
  experienceId: number;
  externalId: string;
  /** Null where the source names nothing it stands at: the place is called by its work. */
  name: string | null;
}

export interface SyncServiceConfig<T> {
  sourceId: number;
  logPrefix: string;
  /**
   * Whether the source hands over its whole collection. Only `authoritative`
   * sources can have absence read as a delisting — a top-N Wikidata query drops
   * objects for reasons that have nothing to do with them existing.
   */
  sourceCompleteness: SourceCompleteness;
  /**
   * Whether every run recomputes the whole membership from the whole pool,
   * rather than fetching a published list. Only such a source may sweep: for it
   * "absent from the admitted set" is a decision, and for the others it is the
   * ambiguous silence ADR-0020 was written about (ADR-0024).
   */
  recomputesMembership?: boolean;
  /**
   * What the source does last, once the run's changeset is kept: World
   * Heritage's dating of the parts of extended sites (ADR-0322). A failure of it
   * is logged and the run ends as it would have. A step a Cancel is to stop
   * says so on the progress while it goes (`isCancellable`).
   */
  lastStep?: (progress: SyncProgress) => Promise<void>;
  /**
   * How often a run of this source may ask Wikipedia, Commons and Wikidata, where the
   * fifty of every run (`LIVE_REQUESTS_PER_RUN`, ADR-0303) are not enough.
   */
  liveRequestsPerRun?: number;
  /** Fetch and prepare items for processing. Can append to errorDetails for pre-processing errors. */
  fetchItems: (progress: SyncProgress, errorDetails: ErrorDetail[]) => Promise<FetchResult<T>>;
  /** Process a single item and describe what happened to it. Throw to count as error. */
  processItem: (item: T, progress: SyncProgress, context: SyncRunContext) => Promise<ProcessItemResult>;
  /**
   * What the run does once every item is processed and before missing
   * detection: what only the whole pass can do — the World Heritage run's
   * record of how its components resolved to Wikidata items (#1269),
   * Archaeology's outlines of the sites it refused (ADR-0236), or Art Museums'
   * and Archaeology's works at the venues the source holds a record of and does
   * not write (#3236, #3252). What it
   * moved in a place's contents, and a place it failed to write, it answers,
   * and the run records each as an item's (`recordAfterItemsOutcomes`). A
   * preview is told so by `context.dryRun`; a failure of the whole step is
   * logged and the run goes on, since the items' writes have landed.
   */
  afterItems?: (progress: SyncProgress, context: SyncRunContext) => Promise<void | AfterItemsOutcome[]>;
  /**
   * The Wikidata item each item's place's lifetime is read from (#1719); null
   * for an item the source read and found no one item to read, whose record's
   * view is then emptied; undefined for an item the run read nothing about,
   * whose record is left as it stands. Absent for a source that reads no
   * lifetime.
   */
  lifetimeItem?: (item: T) => string | null | undefined;
  /**
   * The type the run files the item under in its kind, which the place's
   * named uses are told against (#3133): a list whose every use is that type
   * says nothing more and is not reported.
   */
  lifetimeType?: (item: T) => string | null | undefined;
  /**
   * How the kind reads its places' ends (#2259, #2280, #2649): the rule of a
   * place's end, and whether a membership's own standing is read (Art Museums).
   * A kind with no end rule derives no end of the place.
   */
  lifetimeReading?: LifetimeReading;
  /** Display name for progress messages. */
  getItemName: (item: T) => string;
  /** External ID for error reporting. */
  getItemId: (item: T) => string;
}
