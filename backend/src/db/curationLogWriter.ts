/**
 * The curation log's one writer (#863): every act a curator takes on a place,
 * and those the catalogue takes in its own name, is recorded here, inside
 * the caller's transaction, so an act and its record stand or fall together.
 * The lint refuses a write to `experience_curation_log` anywhere else.
 *
 * What a row carries beyond who, what, where and when is a typed column
 * composed here rather than by each caller (`db/init/02-gate.sql`, #2650), so
 * no caller can leave it out or spell it differently, and a reader filters by
 * a column, never by a key of `details`:
 *
 * - who acted (`actor`): a curator, named, or the catalogue, which names no
 *   one and takes only its own acts (`CATALOGUE_ACTIONS`);
 * - the membership an act is about and its kind (`record_id`, `kind_id`). A
 *   place belongs to several kinds at once, so what curators decided about one
 *   kind's rule is grouped by the kind the act was about, never by the place
 *   or its first source (#819);
 * - the reason the curator picked (`reason_code`), a code of
 *   `CURATION_REASON_CODES`, beside their own words where they wrote some
 *   (`details.note`, a caller's detail);
 * - the scope of an act one click made over many places (`batch_id`): a
 *   publish of everything waiting, or one answer over a selection of many in
 *   the review feed (`reviewAnswerDispatch.ts`), so a considered act is told
 *   from a bulk one in one query; and the run whose own act it is
 *   (`sync_log_id`), on a run's refusal of a membership it had admitted and
 *   on an arrival it let in unasked. A considered act carries neither.
 *
 * `details` keeps what the act prints, and is null where it prints nothing.
 */

import type { PoolClient } from 'pg';
import type { CATALOGUE_ACTIONS, CurationLogAction, CurationReasonCode, RUN_ACTIONS } from '@tyr/shared/curationLog';

/**
 * The acts the schema lets name no curator (`experience_curation_log_curator_check`):
 * a merge of two places on one Wikidata item, an exact component candidate
 * accepted by its rule, a near pair Wikidata answers "part of", a run's
 * refusal of a membership it had admitted, a run's publication of an
 * arrival whose end its source dates (#2682), and a kind's record taken off a
 * part it joined by an item that is another place (ADR-0301).
 */
type CatalogueOwnAction = (typeof CATALOGUE_ACTIONS)[number];

/** The acts a run takes in its own name, naming the run. */
type RunAction = (typeof RUN_ACTIONS)[number];

/**
 * Who acted: a curator always, but on the catalogue's own acts, which name no
 * curator when the catalogue took them; a run's own act names its run. A
 * publication is a curator's or a run's.
 */
type ByWhom =
  | { action: Exclude<CatalogueOwnAction, RunAction>; curatorId: number | null }
  | { action: RunAction; curatorId: null; syncLogId: number | null }
  | { action: Exclude<CurationLogAction, Exclude<CatalogueOwnAction, 'published'>>; curatorId: number };

/** The membership an act is about: a place's record in a kind (`source_records`), and that kind. */
export interface ActMembership {
  id: number;
  kindId: number;
}

/**
 * The membership a caller read beside its act, as `membership_id` and
 * `kind_id`; none where the row holds no membership in a kind.
 */
export function membershipRead(
  row: { membership_id?: unknown; kind_id?: unknown } | undefined,
): ActMembership | undefined {
  const id = row?.membership_id;
  const kindId = row?.kind_id;
  return typeof id === 'number' && typeof kindId === 'number' ? { id, kindId } : undefined;
}

/** The keys the typed columns replaced; a caller's own details may not spell them. */
type OwnedKeys = 'membershipId' | 'kindId' | 'reasonCode' | 'bulk' | 'syncLogId' | 'batchId';

/** One act, as a caller states it. */
export type CurationAct = ByWhom & {
  experienceId: number;
  /**
   * Where the curator was working: the region an act on a region names, else
   * the region the curator had open when acting, else, for an act sent with
   * none, the region the caller's scope check found; null or absent where no
   * region applies.
   */
  regionId?: number | null;
  /** Set on every act about a membership in a kind. */
  membership?: ActMembership;
  reasonCode?: CurationReasonCode;
  /** Set on an act one click made over many places: that click's batch, one id for all its acts. */
  batchId?: string;
  /** What the act changed, in the caller's words. */
  details?: Record<string, unknown> & { [key in OwnedKeys]?: never };
};

/** The row's `details`: what the act prints, or null where it prints nothing. */
function detailsOf(act: CurationAct): string | null {
  return act.details && Object.keys(act.details).length > 0 ? JSON.stringify(act.details) : null;
}

/** The row's columns, in the order both inserts name them: who, what, where and what it prints, then what it was about. */
function columnsOf(act: CurationAct) {
  return {
    experience_id: act.experienceId,
    curator_id: act.curatorId,
    action: act.action,
    region_id: act.regionId ?? null,
    details: detailsOf(act),
    actor: act.curatorId === null ? 'catalogue' : 'curator',
    record_id: act.membership?.id ?? null,
    kind_id: act.membership?.kindId ?? null,
    reason_code: act.reasonCode ?? null,
    batch_id: act.batchId ?? null,
    sync_log_id: 'syncLogId' in act ? act.syncLogId : null,
  };
}

const COLUMNS = 'experience_id, curator_id, action, region_id, details, actor, record_id, kind_id, reason_code, batch_id, sync_log_id';

/**
 * The act's region as the row records it: one that no longer exists is
 * recorded as none, as the foreign key's `ON DELETE SET NULL` would have left
 * it. The region a curator had open arrives from the web, and a region deleted
 * while the page was open must not fail the act it only describes.
 */
const regionSql = (expr: string) => `(SELECT r.id FROM regions r WHERE r.id = ${expr})`;

/** Record one act, in the caller's transaction. */
export async function logCurationAct(client: PoolClient, act: CurationAct): Promise<{ id: number }> {
  const row = columnsOf(act);
  const result = await client.query<{ id: number }>(
    `INSERT INTO experience_curation_log (${COLUMNS})
     VALUES ($1, $2, $3, ${regionSql('$4::int')}, $5, $6, $7, $8, $9, $10, $11)
     RETURNING id`,
    [row.experience_id, row.curator_id, row.action, row.region_id, row.details, row.actor, row.record_id, row.kind_id,
      row.reason_code, row.batch_id, row.sync_log_id],
  );
  return result.rows[0];
}

/**
 * Record several acts in one statement, in the caller's transaction: a batch
 * that decided many rows at once, or one act recorded on each place it
 * touched. Answers the rows written, each with its place, for a caller to
 * find its own by.
 */
export async function logCurationActs(
  client: PoolClient, acts: readonly CurationAct[],
): Promise<{ id: number; experience_id: number }[]> {
  if (acts.length === 0) return [];
  const rows = acts.map(columnsOf);
  const result = await client.query<{ id: number; experience_id: number }>(
    `INSERT INTO experience_curation_log (${COLUMNS})
     SELECT t.experience_id, t.curator_id, t.action, ${regionSql('t.region_id')}, t.details, t.actor, t.record_id, t.kind_id,
            t.reason_code, t.batch_id, t.sync_log_id
       FROM unnest($1::int[], $2::int[], $3::text[], $4::int[], $5::jsonb[], $6::text[], $7::int[], $8::int[],
                   $9::text[], $10::uuid[], $11::int[])
            AS t(experience_id, curator_id, action, region_id, details, actor, record_id, kind_id,
                 reason_code, batch_id, sync_log_id)
     RETURNING id, experience_id`,
    [
      rows.map(row => row.experience_id),
      rows.map(row => row.curator_id),
      rows.map(row => row.action),
      rows.map(row => row.region_id),
      rows.map(row => row.details),
      rows.map(row => row.actor),
      rows.map(row => row.record_id),
      rows.map(row => row.kind_id),
      rows.map(row => row.reason_code),
      rows.map(row => row.batch_id),
      rows.map(row => row.sync_log_id),
    ],
  );
  return result.rows;
}
