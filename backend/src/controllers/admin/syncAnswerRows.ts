/**
 * The sync screens' rows, from what their statements select to the answers
 * `api/responses/admin.ts` declares (ADR-0066): key by key, timestamps as the
 * ISO strings the wire carries, and the JSON a run stored (its errors, a
 * changeset's fields and contents) read out one key at a time, so a key a
 * writer once added stays in the record and out of the answer.
 */

import type {
  ExperienceSource,
  SyncChange,
  SyncContentItem,
  SyncContentsDelta,
  SyncErrorDetail,
  SyncLog,
  SyncLogDetail,
  WaitingCounts,
} from '../../api/responses/admin.js';
import type {
  CheckValue,
  ExperienceSourcesRow,
  ExperienceSyncChangesRow,
  ExperienceSyncLogsRow,
  UsersRow,
} from '../../db/schema.generated.js';
import type { ClosedSyncStatus, SyncRunMode } from '@tyr/shared/runStatuses';
import { changedFieldOf, type StoredProposal } from '../experience/reviewQueueItem.js';
import { DUMPS } from '../../services/dumps/catalog.js';
import { keeperOf } from '../../services/dumps/keepers.js';
import type { PaidQuestions } from '../../services/ai/paidQuestions.js';
import type { LiveRequests } from '../../services/liveRequests.js';

function isoOf(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------

/** A source as `getSources` selects it, its lines read out of `api_config`. */
export type SourceRow = Pick<ExperienceSourcesRow,
  'id' | 'name' | 'description' | 'is_active' | 'requires_curation' | 'wikidata_reader'
  | 'display_priority' | 'created_at'> & {
  /** The source's newest live, closed run (`lastLiveRunSql`): when it closed and how. */
  last_run_at: Date | null;
  last_run_status: ClosedSyncStatus | null;
  enter_sitelinks: number | null;
  stay_sitelinks: number | null;
  find_enter_sitelinks: number | null;
  find_stay_sitelinks: number | null;
};

export function experienceSourceOf(
  row: SourceRow,
  extra: {
    waiting: WaitingCounts | null; caches: boolean; repairsPictures: boolean; findsComponentItems: boolean;
    subsetReady: boolean; pass: number[];
  },
): ExperienceSource {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    is_active: row.is_active === true,
    requires_curation: row.requires_curation,
    wikidataReader: row.wikidata_reader as CheckValue<'experience_sources', 'wikidata_reader'>,
    last_run_at: isoOf(row.last_run_at),
    last_run_status: row.last_run_status,
    display_priority: row.display_priority,
    created_at: isoOf(row.created_at),
    enter_sitelinks: row.enter_sitelinks,
    stay_sitelinks: row.stay_sitelinks,
    find_enter_sitelinks: row.find_enter_sitelinks,
    find_stay_sitelinks: row.find_stay_sitelinks,
    waiting: extra.waiting,
    caches: extra.caches,
    repairsPictures: extra.repairsPictures,
    findsComponentItems: extra.findsComponentItems,
    subsetReady: extra.subsetReady,
    pass: extra.pass,
  };
}

// ---------------------------------------------------------------------------
// Logs
// ---------------------------------------------------------------------------

/** A run as the log reads select it (`SYNC_LOG_COLUMNS_SQL` in `syncController.ts`). */
export type SyncLogRow = Pick<ExperienceSyncLogsRow,
  'id' | 'source_id' | 'started_at' | 'completed_at' | 'status' | 'detection_skipped_reason'
  | 'withdrawal_skipped_reason' | 'admission_sweep_skipped_reason' | 'triggered_by' | 'pass_log_id' | 'copies_read'
  | 'status_message'> & {
  /** The CHECK makes the stored text one of the modes. */
  mode: SyncRunMode;
  /** Read through `COALESCE(…, 0)`: nullable columns that no writer leaves null. */
  total_fetched: number;
  total_created: number;
  total_updated: number;
  total_unchanged: number;
  total_missing: number;
  total_curated_conflicts: number;
  total_held: number;
  total_filtered: number;
  total_errors: number;
  source_name: string;
  triggered_by_name: UsersRow['display_name'];
  has_changeset: boolean;
  changeset_lost: boolean;
  stopped_by_restart: boolean;
  /** The source of the pass's first run, through `pass_log_id`; null without one. */
  pass_source_name: string | null;
};

/** The copies a run read, named as the Public Dumps page names them, in the catalogue's order (#2415). */
export function copiesReadOf(copies: Record<string, string> | null): SyncLog['copies_read'] {
  if (!copies) return null;
  return DUMPS.filter(dump => copies[dump.key]).map(dump => {
    const [dumpDate, revision] = copies[dump.key].split('#');
    return { dump: dump.key, title: keeperOf(dump.key)?.title ?? dump.title, dumpDate, revision: revision ?? null, datedBy: dump.datedBy };
  });
}

export function syncLogOf(row: SyncLogRow): SyncLog {
  return {
    id: row.id,
    source_id: row.source_id,
    source_name: row.source_name,
    started_at: isoOf(row.started_at),
    completed_at: isoOf(row.completed_at),
    // The CHECK is what makes the stored text one of the declared statuses.
    status: row.status as CheckValue<'experience_sync_logs', 'status'>,
    total_fetched: row.total_fetched,
    total_created: row.total_created,
    total_updated: row.total_updated,
    total_unchanged: row.total_unchanged,
    total_missing: row.total_missing,
    total_curated_conflicts: row.total_curated_conflicts,
    total_held: row.total_held,
    total_filtered: row.total_filtered,
    total_errors: row.total_errors,
    mode: row.mode,
    detection_skipped_reason: row.detection_skipped_reason,
    withdrawal_skipped_reason: row.withdrawal_skipped_reason,
    admission_sweep_skipped_reason: row.admission_sweep_skipped_reason,
    // A run that did not complete closed on the last line of its progress ("Cancelling..."), which says nothing of how it ended.
    closing_line: row.status === 'success' || row.status === 'partial' ? row.status_message : null,
    triggered_by: row.triggered_by,
    triggered_by_name: row.triggered_by_name,
    has_changeset: row.has_changeset,
    changeset_lost: row.changeset_lost,
    stopped_by_restart: row.stopped_by_restart,
    pass_log_id: row.pass_log_id,
    pass_source_name: row.pass_source_name,
    copies_read: copiesReadOf(row.copies_read as Record<string, string> | null),
  };
}

/** An entry of `error_details`: its object's id and its message, and a marker's id with none. */
function errorDetailOf(entry: unknown): SyncErrorDetail {
  const record = isRecord(entry) ? entry : {};
  return {
    externalId: typeof record.externalId === 'string' ? record.externalId : '',
    ...(typeof record.error === 'string' ? { error: record.error } : {}),
  };
}

/** What a run asked outside services, the most asked first; null on a run from before it was kept. */
function liveRequestsOf(value: unknown): SyncLogDetail['live_requests'] {
  if (!isRecord(value)) return null;
  // The column holds what the run's close wrote (`updateSyncLog`), typed there.
  const { total, share, stopped, byHost } = value as unknown as LiveRequests;
  return {
    total,
    share,
    stopped,
    by_host: Object.entries(byHost).map(([host, requests]) => ({ host, requests }))
      .sort((a, b) => b.requests - a.requests || a.host.localeCompare(b.host)),
  };
}

/** What a run's paid questions cost, the dearest model first; null on a run from before it was kept. */
function paidQuestionsOf(value: unknown): SyncLogDetail['paid_questions'] {
  if (!isRecord(value)) return null;
  return Object.entries(value as PaidQuestions).map(([model, { calls, usd }]) => ({ model, calls, usd }))
    .sort((a, b) => b.usd - a.usd || a.model.localeCompare(b.model));
}

/** What a run's details add to its line in the history. */
export type SyncLogDetailColumns = Pick<ExperienceSyncLogsRow, 'error_details' | 'component_items' | 'live_requests' | 'paid_questions'>;

export function syncLogDetailOf(row: SyncLogRow & SyncLogDetailColumns): SyncLogDetail {
  return {
    ...syncLogOf(row),
    error_details: Array.isArray(row.error_details) ? row.error_details.map(errorDetailOf) : null,
    // Written by the World Heritage run alone, in the shape it declares (#1269).
    // The column holds what `recordComponentItemsReport` wrote, typed from this schema.
    component_items: isRecord(row.component_items) ? row.component_items as SyncLogDetail['component_items'] : null,
    live_requests: liveRequestsOf(row.live_requests),
    paid_questions: paidQuestionsOf(row.paid_questions),
  };
}

// ---------------------------------------------------------------------------
// What a run did, object by object
// ---------------------------------------------------------------------------

export type SyncChangeRow = Pick<ExperienceSyncChangesRow,
  'id' | 'experience_id' | 'external_id' | 'name_snapshot' | 'contents' | 'error'> & {
  /** The change's field rows in their record's shape (`changeFieldsSql`), NULL where it has none. */
  changed_fields: unknown;
  change_type: SyncChange['change_type'];
  significance: SyncChange['significance'];
};

function contentItemOf(item: unknown): SyncContentItem {
  const record = isRecord(item) ? item : {};
  return {
    name: typeof record.name === 'string' ? record.name : null,
    ref: typeof record.ref === 'string' ? record.ref : null,
    // Who put the work here when not the kind itself (ADR-0102, ADR-0166).
    ...(typeof record.handed_by === 'string' ? { handed_by: record.handed_by } : {}),
    ...(record.placed_by === 'wikipedia' ? { placed_by: 'wikipedia' as const } : {}),
  };
}

function itemsOf(value: unknown): SyncContentItem[] {
  return Array.isArray(value) ? value.map(contentItemOf) : [];
}

function fieldsOf(value: unknown): StoredProposal[] {
  return Array.isArray(value) ? (value as StoredProposal[]) : [];
}

function contentsDeltaOf(value: unknown): SyncContentsDelta | undefined {
  if (!isRecord(value)) return undefined;
  return {
    added: itemsOf(value.added),
    withdrawn: itemsOf(value.withdrawn),
    returned: itemsOf(value.returned),
    ...(Array.isArray(value.changed) ? {
      changed: value.changed.filter(isRecord).map(change => ({
        item: contentItemOf(change.item),
        fields: fieldsOf(change.fields).map(changedFieldOf),
      })),
    } : {}),
  };
}

function contentsOf(value: unknown): SyncChange['contents'] {
  if (!isRecord(value)) return null;
  const locations = contentsDeltaOf(value.locations);
  const treasures = contentsDeltaOf(value.treasures);
  return {
    ...(locations ? { locations } : {}),
    ...(treasures ? { treasures } : {}),
  };
}

export function syncChangeOf(row: SyncChangeRow): SyncChange {
  return {
    id: row.id,
    experience_id: row.experience_id,
    external_id: row.external_id,
    name_snapshot: row.name_snapshot,
    change_type: row.change_type,
    changed_fields: Array.isArray(row.changed_fields) ? fieldsOf(row.changed_fields).map(changedFieldOf) : null,
    contents: contentsOf(row.contents),
    significance: row.significance,
    error: row.error,
  };
}
