/**
 * What the admin panel's calls answer (ADR-0066): the success bodies of the
 * endpoints `frontend/src/api/admin/index.ts` calls, declared once. That is
 * the sync screens: the sources and what each is holding, a run started,
 * followed and cancelled, its log and what it did object by object, what a
 * source keeps between runs, its curation gate and fame line, and a source's
 * backlog released. Then placing experiences into a world view's regions and
 * what it placed, and the curator directory: its curators and their
 * assignments, what a curator did, and the people an admin can make one.
 *
 * Each exported schema is the type of the same name in the web's generated client, and
 * the handler sends its body through `respond()`, which holds it to the schema.
 * Imports are held to the list in the header of `curation.ts` beside this file,
 * which also says why.
 */

import { CLOSED_SYNC_STATUSES, SYNC_LOG_STATUSES, SYNC_RUN_MODES } from '@tyr/shared/runStatuses';
import { CURATION_LOG_ACTIONS, CURATION_REASON_CODES } from '@tyr/shared/curationLog';
import { z } from 'zod/v4';
import { CHECK_VALUES } from '../../db/schema.generated.js';
import { CuratorScope, UserRole } from './auth.js';
import { OperationProgressAnswer } from './operation.js';
import { ChangedField } from './reviewQueue.js';
import { ImageCredit } from './imageCredit.js';

/** A timestamp as the wire carries it: the handler converts the driver's `Date`. */
const timestamp = z.iso.datetime({ offset: true });

// ---------------------------------------------------------------------------
// The sources and their runs
// ---------------------------------------------------------------------------

export const WaitingCounts = z.strictObject({
  arrivals: z.number().int().describe('Rows nobody has read yet.'),
  held: z.number().int().describe('Visible rows holding a change the gate kept out, answered per card rather than in a batch.'),
  contents: z.number().int().describe('Visible rows holding unread points or works.'),
}).describe('What one source is holding, in the three kinds the review queue asks about.');
export type WaitingCounts = z.infer<typeof WaitingCounts>;

const sitelinks = z.number().int().nullable();

export const ExperienceSource = z.strictObject({
  id: z.number().int(),
  name: z.string(),
  description: z.string().nullable(),
  is_active: z.boolean(),
  requires_curation: z.boolean().describe('Whether a run holds its new and changed content for review (ADR-0025).'),
  last_run_at: timestamp.nullable().describe('When the source\'s newest live run closed; null before its first. A preview is never it.'),
  last_run_status: z.enum(CLOSED_SYNC_STATUSES).nullable().describe('How that run ended.'),
  display_priority: z.number().int(),
  created_at: timestamp.nullable(),
  enter_sitelinks: sitelinks.describe('Wikipedia languages an item needs to enter this kind; null for a source with no line.'),
  stay_sitelinks: sitelinks.describe('Wikipedia languages an item already in this kind must keep, to stay.'),
  find_enter_sitelinks: sitelinks
    .describe('The finds line, for a source that admits famous finds beside its sites (ADR-0058 decision 5); null for a source with one door.'),
  find_stay_sitelinks: sitelinks,
  waiting: WaitingCounts.nullable()
    .describe('Three zeros for a source holding nothing, and null when the server could not count, so a panel never shows a count nothing checked.'),
  caches: z.boolean().describe('Whether this source keeps answers between runs, which decides whether "Without the cache" is offered among the ways to run the sync.'),
  repairsPictures: z.boolean().describe('Whether this source\'s pictures can be repaired from the panel (ADR-0043).'),
  findsComponentItems: z.boolean()
    .describe('Whether the panel can search Wikidata for the items of this source\'s components that no item records the reference of (#1272).'),
  wikidataReader: z.enum(CHECK_VALUES.experience_sources.wikidata_reader)
    .describe('Which Wikidata the source\'s runs read: the live query service, or the local subset built from the entities dump (#1459, ADR-0105).'),
  subsetReady: z.boolean().describe('Whether every question this source asks has a twin in the local subset, so its runs may be switched to read it.'),
  pass: z.array(z.number().int())
    .describe('The sources that fill their kinds from one gather with this one, itself included, in the order the pass runs them (ADR-0132); empty for a source that runs alone. Starting any of them starts them all, and the first one\'s Wikidata reader and cache are the ones the gather reads.'),
}).describe('One active source, with its gate, its line and what it is holding.');
export type ExperienceSource = z.infer<typeof ExperienceSource>;

export const ExperienceSources = z.array(ExperienceSource).describe('The active sources, in display order.');
export type ExperienceSources = z.infer<typeof ExperienceSources>;

export const SyncStarted = z.strictObject({
  started: z.literal(true),
  sourceId: z.number().int(),
  sourceName: z.string(),
  dryRun: z.boolean().describe('A preview: the changeset is recorded, experiences are not written.'),
  refreshCache: z.boolean().describe('Answers the source gave before are not used, so the collection runs at full length.'),
  askAboutPins: z.boolean().describe('Every curator\'s pin on admission the run disagrees with is asked about again (#1370).'),
  message: z.string(),
}).describe('A run of one source, started in the background.');
export type SyncStarted = z.infer<typeof SyncStarted>;

export const PictureRepairStarted = z.strictObject({
  started: z.literal(true),
  message: z.string(),
}).describe('A repair of one source\'s pictures, started in the background and followed through the sync status.');
export type PictureRepairStarted = z.infer<typeof PictureRepairStarted>;

export const ComponentItemSearchStarted = z.strictObject({
  started: z.literal(true),
  message: z.string(),
}).describe('A search for the Wikidata items of World Heritage components, started in the background and followed through the sync status (#1272).');
export type ComponentItemSearchStarted = z.infer<typeof ComponentItemSearchStarted>;

export const SyncLastRun = z.strictObject({
  logId: z.number().int(),
  status: z.enum(CLOSED_SYNC_STATUSES),
  dryRun: z.boolean(),
  startedAt: timestamp.nullable(),
  completedAt: timestamp.nullable(),
  phase: z.enum(CHECK_VALUES.experience_sync_logs.phase).nullable()
    .describe('The phase the run was last in; null on runs from before a run wrote its progress.'),
  progress: z.number().int().describe('Items the run had gone through.'),
  total: z.number().int().describe('Items it was given; 0 when it stopped while still collecting.'),
  created: z.number().int(),
  updated: z.number().int(),
  held: z.number().int(),
  errors: z.number().int(),
  stoppedByRestart: z.boolean()
    .describe('The server was restarted under the run and the startup sweep closed it, with its figures as they stood (#1131).'),
}).describe('A source\'s newest closed run, previews included, as its log row holds it.');
export type SyncLastRun = z.infer<typeof SyncLastRun>;

export const SyncStatus = z.strictObject({
  running: z.boolean(),
  cancellable: z.boolean().optional().describe('Whether a Cancel press would be acted on: the server\'s rule, not a copy.'),
  kind: z.enum(['sync', 'repair', 'components']).optional()
    .describe('A sync, a picture repair, or a search for the items of World Heritage components (#1272), started from the same card.'),
  status: z.enum(['fetching', 'processing', 'complete', 'failed', 'cancelled']).optional(),
  statusMessage: z.string().optional(),
  progress: z.number().int().optional(),
  total: z.number().int().optional(),
  percent: z.number().int().optional(),
  created: z.number().int().optional(),
  updated: z.number().int().optional(),
  unchanged: z.number().int().optional(),
  missing: z.number().int().optional(),
  curatedConflicts: z.number().int().optional(),
  held: z.number().int().optional().describe('Rows holding a change the gate kept out so far, counted beside their own bucket (`unchanged` or `updated`).'),
  filtered: z.number().int().optional(),
  errors: z.number().int().optional(),
  currentItem: z.string().optional(),
  logId: z.number().int().nullable().optional(),
  dryRun: z.boolean().optional(),
  operation: OperationProgressAnswer.optional()
    .describe('The step the run is on, of how many, and how far through it (#1356), for a run that reports through the shared shape.'),
  waitingBuilds: z.array(z.string()).optional()
    .describe('Sent for a running run: the copies built from a dump whose swap waits for this run to end, by their title (#2415).'),
  progressAt: timestamp.optional()
    .describe('Sent only for a run this server does not hold, read from its log row: when that run last wrote its progress. It cannot be cancelled from here.'),
  lastSyncAt: timestamp.nullable().optional()
    .describe('Sent instead of the run\'s figures when no run is going: the source\'s last real run as the database holds it.'),
  lastSyncStatus: z.enum(CLOSED_SYNC_STATUSES).nullable().optional(),
  lastRun: SyncLastRun.optional().describe('Sent with `lastSyncAt` when the source has run at all.'),
}).describe('A source\'s run as it stands: the figures of the run this server holds, a run another holds as its log row says, or the last run the database recorded.');
export type SyncStatus = z.infer<typeof SyncStatus>;

export const SyncCancelled = z.strictObject({
  cancelled: z.boolean().describe('False when no run was going that a stop could reach.'),
}).describe('A stop asked of a source\'s run.');
export type SyncCancelled = z.infer<typeof SyncCancelled>;

export const SourcesReordered = z.strictObject({
  success: z.literal(true),
  order: z.array(z.number().int()).describe('The source ids, first shown first.'),
}).describe('The sources\' display order, written.');
export type SourcesReordered = z.infer<typeof SourcesReordered>;

// ---------------------------------------------------------------------------
// What a source keeps between runs
// ---------------------------------------------------------------------------

export const WikidataCacheKind = z.strictObject({
  kind: z.string(),
  entries: z.number().int(),
  rows: z.number().int(),
  expired: z.number().int().describe('Answers past their expiry, which the next run fetches again.'),
  oldestFetchedAt: timestamp.nullable().describe('The oldest answer of this kind, which is what "how stale is this" means.'),
  nextExpiresAt: timestamp.nullable().describe('When the soonest answer stops being used.'),
  bytes: z.number().int(),
  labels: z.array(z.string()).describe('A few of the questions themselves, newest first, so a kind is not just a word.'),
  ttlMs: z.number().int().describe('How long an answer of this kind stays fresh, in force now.'),
  ttlSource: z.enum(['default', 'set by an admin']),
  answeredBy: z.enum(['cache', 'subset']).describe('Who answers this kind now. "subset": the source reads the local Wikidata subset, and these are answers its live runs left, which no run reads and which age out.'),
}).describe('One kind of question whose answers a source keeps.');
export type WikidataCacheKind = z.infer<typeof WikidataCacheKind>;

export const WikidataCache = z.strictObject({
  reader: z.enum(CHECK_VALUES.experience_sources.wikidata_reader).describe('Which Wikidata the source\'s runs read: the live query service, or the local subset.'),
  subsetDumpDate: z.string().nullable().describe('For a source that reads the subset, the date of the dump the subset in place was built from; null otherwise, or when no subset is built.'),
  kinds: z.array(WikidataCacheKind).describe('Every kind the source keeps, and any it kept before, by name.'),
}).describe('What a source keeps between runs.');
export type WikidataCache = z.infer<typeof WikidataCache>;

export const WikidataCacheCleared = z.strictObject({
  removed: z.number().int().describe('Answers dropped.'),
  kind: z.string().nullable().describe('The kind cleared, or null for all of them.'),
}).describe('Kept answers dropped, so the next run asks the source again.');
export type WikidataCacheCleared = z.infer<typeof WikidataCacheCleared>;

export const WikidataCacheTtlSet = z.strictObject({
  kind: z.string(),
  hours: z.number(),
  restamped: z.number().int().describe('Kept answers re-dated from their own fetch time, which says whether the next run re-fetches five things or five hundred.'),
}).describe('How long one kind stays fresh, changed.');
export type WikidataCacheTtlSet = z.infer<typeof WikidataCacheTtlSet>;

// ---------------------------------------------------------------------------
// A source's gate and line
// ---------------------------------------------------------------------------

export const CurationGateSet = z.strictObject({
  sourceId: z.number().int(),
  name: z.string(),
  requiresCuration: z.boolean().describe('The gate as it is now stored, which is what a switch that lost a race should show.'),
}).describe('A source\'s curation gate, switched.');
export type CurationGateSet = z.infer<typeof CurationGateSet>;

export const WikidataReaderSet = z.strictObject({
  sourceId: z.number().int(),
  name: z.string(),
  wikidataReader: z.enum(CHECK_VALUES.experience_sources.wikidata_reader),
}).describe('Which Wikidata a source\'s runs read, switched.');
export type WikidataReaderSet = z.infer<typeof WikidataReaderSet>;

export const SourceLineSet = z.strictObject({
  sourceId: z.number().int(),
  name: z.string(),
  enterSitelinks: z.number().int(),
  staySitelinks: z.number().int(),
  findEnterSitelinks: z.number().int().optional().describe('Sent only when the request wrote the finds pair.'),
  findStaySitelinks: z.number().int().optional(),
}).describe('The fame line a source\'s next run reads, written: the keys the request wrote.');
export type SourceLineSet = z.infer<typeof SourceLineSet>;

export const PublishedWaitingObject = z.strictObject({
  id: z.number().int(),
  name: z.string(),
  locationsPublished: z.number().int(),
  treasureLinksPublished: z.number().int()
    .describe('Works passed as being here. With `treasuresPublished`, because a work passed in one venue and unread in another moves the link and not the row.'),
  treasuresPublished: z.number().int(),
}).describe('One object a source\'s backlog released, and what came with it.');
export type PublishedWaitingObject = z.infer<typeof PublishedWaitingObject>;

export const RefusedWaitingObject = z.strictObject({
  id: z.number().int(),
  name: z.string(),
  error: z.string().describe('Why it was not published, in a sentence for the curator.'),
}).describe('One object the release did not publish.');
export type RefusedWaitingObject = z.infer<typeof RefusedWaitingObject>;

export const PublishWaitingResult = z.strictObject({
  sourceId: z.number().int(),
  published: z.array(PublishedWaitingObject),
  refused: z.array(RefusedWaitingObject),
  outOfScope: z.number().int().describe('Objects waiting outside the caller\'s scope, left as they were.'),
  heldLeftForReview: z.number().int().nullable()
    .describe('Held changes the caller\'s scope still has, left on purpose for their own cards; null when they could not be counted.'),
}).describe('A source\'s backlog released, object by object, except the changes it is holding.');
export type PublishWaitingResult = z.infer<typeof PublishWaitingResult>;

// ---------------------------------------------------------------------------
// A run's log and what it did
// ---------------------------------------------------------------------------

const count = z.number().int();

export const SyncLog = z.strictObject({
  id: z.number().int(),
  source_id: z.number().int(),
  source_name: z.string(),
  started_at: timestamp.nullable(),
  completed_at: timestamp.nullable(),
  status: z.enum(SYNC_LOG_STATUSES),
  total_fetched: count,
  total_created: count,
  total_updated: count.describe('Rows whose fields changed. Runs before change provenance counted every row the upsert touched.'),
  total_unchanged: count,
  total_missing: count,
  total_curated_conflicts: count,
  total_held: count.describe('Visible rows on which the gate kept a proposed change out, counted beside their own bucket: in `total_unchanged` where nothing was written, in `total_updated` where something passed beside the hold (#523, #1719).'),
  total_filtered: count,
  total_errors: count,
  mode: z.enum(SYNC_RUN_MODES).describe('live: the run wrote the catalogue; preview: it only recorded the changeset it would have written.'),
  detection_skipped_reason: z.string().nullable(),
  withdrawal_skipped_reason: z.string().nullable()
    .describe('Why the run withdrew none of the works where it no longer places them, or none in part of what it writes: the works coverage floor refused it (ADR-0044), or the floor over the venues this source holds a record of and does not write, where the museums the run writes still withdrew (#3236); both joined where both failed.'),
  admission_sweep_skipped_reason: z.string().nullable()
    .describe("Why the run's admission sweep delisted nothing its own rule would have: cancelled, errors, nothing admitted, or an admitted set below half the previous one (ADR-0024)."),
  closing_line: z.string().nullable()
    .describe('What the run said as it completed: its counts, what it left unread and why, and what the steps after it did. Null on a run that failed, was cancelled or is still going.'),
  triggered_by: z.number().int().nullable().describe('The admin who started the run; null once they asked for their account to be deleted.'),
  triggered_by_name: z.string().nullable(),
  has_changeset: z.boolean().describe('False on runs that predate change provenance, whose counters mean something else.'),
  changeset_lost: z.boolean().describe('The changeset insert threw, so the per-object record is missing or short.'),
  stopped_by_restart: z.boolean()
    .describe('The server was restarted under the run: its figures are how far it got, and its per-object record never left memory.'),
  pass_log_id: z.number().int().nullable()
    .describe('The first run of the pass this run was part of, whose gather it read (ADR-0132); null on the first run and on a run that shared no gather.'),
  pass_source_name: z.string().nullable().describe('The source of that first run.'),
  copies_read: z.array(z.strictObject({
    dump: z.string().describe('The dump the copy is built from.'),
    title: z.string().describe('What the copy is, as the Public Dumps page names it.'),
    dumpDate: z.string().describe('The dump date of the copy in place when the run started, an ISO day.'),
    revision: z.string().nullable().describe('What told the copy apart beyond its dump date, where that alone does not: '
      + 'for readership, which redirects builds folded its twelve months, as `build@redirectsDate×months` (#2415). Null otherwise.'),
    datedBy: z.enum(['day', 'month']).describe('Whether the date is a day\'s dump or the last month of counts.'),
  })).nullable()
    .describe('Each copy built from a dump that was in place when the run started (#2415), which no swap changes while the run is alive. Null for a run from before.'),
}).describe('One run of a source.');
export type SyncLog = z.infer<typeof SyncLog>;

export const SyncLogs = z.strictObject({
  logs: z.array(SyncLog).describe('Newest pass first, and the runs of one pass in the order they ran (ADR-0132).'),
  total: z.number().int(),
  limit: z.number().int(),
  offset: z.number().int(),
}).describe('A page of runs.');
export type SyncLogs = z.infer<typeof SyncLogs>;

export const SyncErrorDetail = z.strictObject({
  externalId: z.string().describe('The object the error is about, or a marker such as `changeset` for the run itself.'),
  error: z.string().optional(),
}).describe('One error a run recorded.');
export type SyncErrorDetail = z.infer<typeof SyncErrorDetail>;

export const ComponentItems = z.strictObject({
  resolved: z.number().int(),
  total: z.number().int().describe('Component points: two points sharing a reference count twice.'),
  failedSites: z.number().int().describe('Sites whose components could not be recorded this run; their points keep what they held.'),
  ambiguous: z.array(z.strictObject({ site: z.string(), ref: z.string(), items: z.array(z.string()) }))
    .describe('Component references more than one Wikidata item carries: resolved to none.'),
  notBelieved: z.array(z.strictObject({
    site: z.string(), ref: z.string(), name: z.string().nullable().describe('The component as the list names it.'),
    item: z.string(), label: z.string().nullable().describe("The item's English label."),
    refused: z.literal(true).optional()
      .describe('Set where the item was refused for the component, by a curator or by the catalogue, or taken back from it (ADR-0301), whatever the list says.'),
  })).optional()
    .describe("Components whose number Wikidata gives to an item that is not theirs: the site's own list says it is another part (ADR-0298), or it was refused for the component (ADR-0301). Resolved to none. Absent from a run made before the rule."),
  unresolvedSites: z.array(z.strictObject({
    site: z.string(), name: z.string(), resolved: z.number().int(), total: z.number().int(),
  })).describe('The sites with a component left without an item, most left first, at most fifty.'),
}).describe("How a World Heritage run's components resolved to Wikidata items (#1269).");
export type ComponentItems = z.infer<typeof ComponentItems>;

export const SyncLogDetail = SyncLog.extend({
  error_details: z.array(SyncErrorDetail).nullable(),
  component_items: ComponentItems.nullable(),
  live_requests: z.strictObject({
    total: z.number().int(),
    share: z.number().int().describe('The most questions the run might ask Wikipedia, Commons and Wikidata\'s items (ADR-0303).'),
    stopped: z.boolean().describe('Whether it asked them all and left something for the next run.'),
    by_host: z.array(z.strictObject({ host: z.string(), requests: z.number().int() })).describe('The most asked first.'),
  }).nullable()
    .describe('How many requests the run sent to outside services, without the steps after it. Null on a run from before it was kept, and on one a restart stopped.'),
  paid_questions: z.array(z.strictObject({
    model: z.string(),
    calls: z.number().int(),
    usd: z.number().describe('What the calls cost, in US dollars.'),
  })).nullable()
    .describe('What the run\'s paid questions cost, the dearest model first; empty where it asked none. On the last run of a pass, with what the steps after the pass asked. Null as `live_requests` is.'),
}).describe('One run of a source, with the errors it recorded and what it asked and paid.');
export type SyncLogDetail = z.infer<typeof SyncLogDetail>;

export const SyncContentItem = z.strictObject({
  name: z.string().nullable(),
  ref: z.string().nullable(),
  handed_by: z.string().optional()
    .describe('The kind that handed a work to this venue, and its reason (ADR-0102): only on a work the venue gained that way.'),
  placed_by: z.literal('wikipedia').optional()
    .describe("Set where only English Wikipedia's collection shelf places the work at this venue, Wikidata naming no holder (ADR-0166)."),
}).describe('One thing an object holds, as the record names it: never a database id (ADR-0026).');
export type SyncContentItem = z.infer<typeof SyncContentItem>;

export const SyncContentsDelta = z.strictObject({
  added: z.array(SyncContentItem),
  withdrawn: z.array(SyncContentItem),
  returned: z.array(SyncContentItem),
  changed: z.array(z.strictObject({
    item: SyncContentItem,
    fields: z.array(ChangedField),
  })).optional().describe('Items the run kept and rewrote, such as a point that moved. Absent on older records.'),
}).describe('What a run did to one kind of an object\'s contents.');
export type SyncContentsDelta = z.infer<typeof SyncContentsDelta>;

export const SyncChange = z.strictObject({
  id: z.string().describe('A bigint, sent as a string.'),
  experience_id: z.number().int().nullable(),
  external_id: z.string(),
  name_snapshot: z.string().nullable(),
  change_type: z.enum(CHECK_VALUES.experience_sync_changes.change_type),
  changed_fields: z.array(ChangedField).nullable(),
  contents: z.strictObject({
    locations: SyncContentsDelta.optional(),
    treasures: SyncContentsDelta.optional(),
  }).nullable().describe('What the run did to what the object holds (ADR-0026), or null where it moved none.'),
  significance: z.enum(CHECK_VALUES.experience_sync_changes.significance).nullable(),
  error: z.string().nullable(),
}).describe('What one run did to one object.');
export type SyncChange = z.infer<typeof SyncChange>;

export const SyncChanges = z.strictObject({
  changes: z.array(SyncChange).describe('The significant first.'),
  total: z.number().int(),
  limit: z.number().int(),
  offset: z.number().int(),
}).describe('A page of what a run did, object by object. Rows that came through unchanged are only a count on the log.');
export type SyncChanges = z.infer<typeof SyncChanges>;

// ---------------------------------------------------------------------------
// Placing experiences into regions
// ---------------------------------------------------------------------------

export const AssignmentStarted = z.strictObject({
  started: z.boolean().describe('False where the places of this world view were being placed already: the status follows that run.'),
  worldViewId: z.number().int(),
  worldViewName: z.string(),
  sourceId: z.number().int().nullable().describe('The one source placed, or null for every source.'),
  message: z.string(),
}).describe('A placement of experiences into a world view\'s regions, started in the background.');
export type AssignmentStarted = z.infer<typeof AssignmentStarted>;

export const PlacementWait = z.strictObject({
  reason: z.enum(['computing', 'outlines', 'empty', 'editing', 'due']).describe(
    'What the placement waits for: `computing`, a computation of the outlines, queued or running; `outlines`, regions that '
    + 'would hold places and have no outline; `empty`, no region has an outline; `editing`, the last change is under two '
    + 'minutes old; `due`, nothing, and the backend places them at its next look, within five minutes.'),
  regionsWithoutOutline: z.number().int().describe('How many regions hold it back under `outlines`, else 0.'),
  regionNames: z.array(z.string()).describe('The first few of those regions, by name.'),
}).describe('A world view whose regions changed since its places were last placed, and why they are not placed yet.');
export type PlacementWait = z.infer<typeof PlacementWait>;

export const AssignmentStatus = z.strictObject({
  running: z.boolean(),
  waiting: PlacementWait.optional().describe('Sent while nothing runs and a change of the regions waits to be placed.'),
  status: z.enum(['assigning', 'denormalizing', 'complete', 'failed', 'cancelled']).optional()
    .describe('The step: where each place\'s ground lies found, then each place\'s regions written from there.'),
  statusMessage: z.string().optional(),
  groundRows: z.number().int().optional().describe('Rows of the regions the places\' ground lies in, written or removed.'),
  placeRows: z.number().int().optional().describe('Rows of the regions the places are in, written or removed.'),
  errors: z.number().int().optional(),
  operation: OperationProgressAnswer.optional().describe('The step the run is on, of how many, and how long it has run (#1356).'),
}).describe('A world view\'s placement as it stands. Only `running`, and `waiting` where a change waits, are sent while no run is known since the server started.');
export type AssignmentStatus = z.infer<typeof AssignmentStatus>;

export const AssignmentCancelled = z.strictObject({
  cancelled: z.boolean().describe('False when no placement was running to stop.'),
}).describe('A stop asked of a world view\'s placement.');
export type AssignmentCancelled = z.infer<typeof AssignmentCancelled>;

export const PlacementCount = z.strictObject({
  regionId: z.number().int(),
  regionName: z.string(),
  count: z.number().int(),
}).describe('How many experiences are placed in one region.');
export type PlacementCount = z.infer<typeof PlacementCount>;

export const PlacementCounts = z.array(PlacementCount)
  .describe('Every region of the world view holding at least one experience, most first.');
export type PlacementCounts = z.infer<typeof PlacementCounts>;

// ---------------------------------------------------------------------------
// The curator directory
// ---------------------------------------------------------------------------

export const CuratorInfo = z.strictObject({
  user_id: z.number().int(),
  display_name: z.string().nullable(),
  email: z.string().nullable(),
  role: UserRole,
  avatar_url: z.string().nullable(),
  scopes: z.array(CuratorScope).describe('Newest first. An admin with none curates everything by role.'),
}).describe('One person who curates: every admin, and every curator with an assignment.');
export type CuratorInfo = z.infer<typeof CuratorInfo>;

export const Curators = z.array(CuratorInfo).describe('Everyone who curates, by display name.');
export type Curators = z.infer<typeof Curators>;

export const CuratorAssignmentCreated = z.strictObject({
  id: z.number().int(),
  userId: z.number().int(),
  scopeType: z.enum(CHECK_VALUES.curator_assignments.scope_type),
  regionId: z.number().int().nullable(),
  sourceId: z.number().int().nullable(),
  assignedAt: timestamp.nullable(),
  rolePromoted: z.boolean().describe('The person was a `user`, and is a `curator` now.'),
}).describe('A curator assignment granted.');
export type CuratorAssignmentCreated = z.infer<typeof CuratorAssignmentCreated>;

export const CuratorAssignmentRevoked = z.strictObject({
  success: z.literal(true),
  assignmentId: z.number().int(),
  userId: z.number().int(),
  remainingAssignments: z.number().int(),
  roleReverted: z.boolean().describe('The last assignment went, and the curator is a `user` again.'),
}).describe('A curator assignment taken back.');
export type CuratorAssignmentRevoked = z.infer<typeof CuratorAssignmentRevoked>;

export const CuratorActivityEntry = z.strictObject({
  id: z.number().int(),
  action: z.enum(CURATION_LOG_ACTIONS),
  created_at: timestamp.nullable(),
  details: z.record(z.string(), z.unknown()).nullable()
    .describe('What the act changed, in the shape its action writes.'),
  experience_id: z.number().int(),
  experience_name: z.string(),
  experience_image_url: z.string().nullable().describe("The place's picture, for the row's thumbnail."),
  experience_image_credit: ImageCredit.nullable().describe("The picture's credit, shown with it (ADR-0043)."),
  kind_id: z.number().int().nullable().describe('The kind the act was about; null where it names none.'),
  kind_name: z.string().nullable().describe('The kind the act was about, by name; null where it names none.'),
  reason_code: z.enum(CURATION_REASON_CODES).nullable().describe("The curator's why, from the reasons the act offers; null where they picked none."),
  batch: z.strictObject({
    id: z.uuid().describe("The batch's id: `batchId` reads its own acts."),
    count: z.number().int().describe('How many places the act was taken on in the one click.'),
    names: z.array(z.string()).describe('The names of the first of them, newest first.'),
  }).nullable().describe(
    'A batch this entry stands for (#957): the acts one click made over many places, of one action; null for an act on one place.',
  ),
  region_id: z.number().int().nullable(),
  region_name: z.string().nullable(),
  curator_id: z.number().int().nullable()
    .describe('Who acted; null for an act a sync run took itself (a `merged`), and once the curator asked for their account to be deleted.'),
  curator_name: z.string().nullable()
    .describe('The curator by name, or that their account is deleted; null where they gave none, and where no curator acted.'),
}).describe('One act of the curation log, on one experience.');
export type CuratorActivityEntry = z.infer<typeof CuratorActivityEntry>;

export const CuratorActivity = z.strictObject({
  activity: z.array(CuratorActivityEntry).describe('Newest first, a batch as one entry.'),
  total: z.number().int().describe('How many entries the filters keep, a batch counting once.'),
  counts: z.strictObject({
    againstTheRule: z.number().int().describe('Acts against what the rule decided: a place the rule kept out put back, a place it holds taken out of a kind.'),
    arrivalsTurnedAway: z.number().int().describe("Arrivals a curator answered no on the review page: the gate's routine review, not a dispute with the rule."),
    keptOutAsTheRuleSaid: z.number().int(),
    editedByHand: z.number().int(),
    published: z.number().int().describe('Places published, every place of a batch counted.'),
  }).describe("The filters' acts, counted by what an auditor reads them for (#956)."),
  limit: z.number().int(),
  offset: z.number().int(),
}).describe('A page of the curation log: what one curator did, or what every curator did.');
export type CuratorActivity = z.infer<typeof CuratorActivity>;

export const CurationActivityActor = z.strictObject({
  id: z.number().int(),
  name: z.string().nullable(),
}).describe('Someone the curation log names as having acted.');

export const CurationActivity = CuratorActivity.extend({
  curators: z.array(CurationActivityActor)
    .describe('Everyone the log names as having acted, by name: a curator whose scope was revoked included.'),
}).describe('A page of what every curator did, and who can be narrowed to.');
export type CurationActivity = z.infer<typeof CurationActivity>;

export const UserSearchResult = z.strictObject({
  id: z.number().int(),
  display_name: z.string().nullable(),
  email: z.string().nullable(),
  role: UserRole,
}).describe('One account whose name or email matched.');
export type UserSearchResult = z.infer<typeof UserSearchResult>;

export const UserSearchResults = z.array(UserSearchResult)
  .describe('Up to twenty accounts, by display name.');
export type UserSearchResults = z.infer<typeof UserSearchResults>;

const JevQuestionUsage = z.strictObject({
  question: z.enum(['views', 'componentItems', 'mergeProposals', 'visits', 'pointHints', 'kinds', 'lifeMarkers', 'lifeActs', 'lifeHomes', 'lifeHomeActs', 'lifeBiographies', 'partYears', 'articleYears']).describe(
    'What asked: the sources card (#1260), the component-items card (#1272), the near-places card (#1249), '
    + 'an arriving place\'s card on what a visitor finds (#1768), the Where is it? card\'s hints (#1913), an '
    + 'arriving place\'s card on which kind it belongs to (#2342), or a run of Famous people\'s markers on whether an '
    + 'inscription says a place was part of a person\'s life (`lifeMarkers`) and what they did there (`lifeActs`, #1884),'
    + ' or of Famous people\'s houses on whether an article says so of a house (`lifeHomes`) and what they did there (`lifeHomeActs`, #3349)'
    + ' and on what a person\'s biography tells of a place it names (`lifeBiographies`, #3384),'
    + ' or of World Heritage Sites on when each part of an extended site joined the List (`partYears`, #3562),'
    + ' or of any source on the year a place was finished, by its Wikipedia article (`articleYears`, #3477),'
    + ' none of which a curator answers, so their compared and agreed are 0.',
  ),
  calls: z.number().int().describe('Suggestions asked for: one call each on the sources card and per reading of an arriving place, one question each on the component-items and near-places cards and per hint on the Where is it? card.'),
  inputTokens: z.number().int(),
  usd: z.number(),
  compared: z.number().int().describe("Curators' answers for which Jev had suggested one for the same question."),
  agreed: z.number().int().describe('Of those, the answers that took what Jev suggested.'),
});

export const JevUsage = z.strictObject({
  configured: z.boolean(),
  calls: z.number().int().describe('Suggestions asked for, over every card.'),
  inputTokens: z.number().int(),
  usd: z.number().describe('What the calls cost: Jev is priced per input token, output free.'),
  compared: z.number().int().describe("Curators' answers for which Jev had suggested one for the same question, over every card."),
  agreed: z.number().int().describe('Of those, the answers that took what Jev suggested.'),
  byQuestion: z.array(JevQuestionUsage).describe('The same figures per card.'),
}).describe('What Jev has cost, and how often curators chose what it suggested (#1260, #1272, #1249, #1768).');
export type JevUsage = z.infer<typeof JevUsage>;
