/**
 * Changeset persistence for sync runs.
 *
 * One row per object a run touched — created, changed, gone, returned, or
 * failed — and one row per field it proposed for the object
 * (`experience_sync_change_fields`, #2650), each with why it was not written
 * where it was not and what it was read from. Rows that passed through
 * unchanged are counted on the log and not written here: a UNESCO run would
 * otherwise store 1247 rows of noise to preserve the few dozen that carry
 * information.
 */

import type { PoolClient } from 'pg';
import { inTransaction } from '../../db/index.js';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { kindRecordSql, MEMBERSHIPS } from '../../db/membership.js';
import { COLUMN_WIDTHS, type CheckValue } from '../../db/schema.generated.js';
import type { FieldChange } from './changeSet.js';
import type { ContentsByKind } from './types.js';

export interface ChangeRecord {
  syncLogId: number;
  experienceId: number | null;
  externalId: string;
  nameSnapshot: string | null;
  /**
   * The two words for a row the source wanted to change and the run refused:
   * nothing changed, but the two now disagree, which is a fact a curator has to
   * see. `conflict` is a `curated_fields` claim — the stored value won on
   * purpose, nothing is waiting. `held` is the source's gate keeping a write
   * out of a row a reader can already see — nobody has looked yet, and a verdict
   * is waiting (#519). Reporting a held row as `updated` told a curator the
   * proposal was already live.
   *
   * `contents` is the third word for an untouched row, and it is about the object
   * rather than about a refusal: every field came through and what the object
   * *holds* moved (ADR-0026). It exists because the alternative was the value
   * `conflict`, which would have reported a disagreement with a curator that never
   * happened — and the admin report's `?type=conflict` filter would have handed it
   * back as one.
   *
   * The list itself is the column's CHECK, read from the generated schema: a
   * tenth word added here alone no longer compiles.
   */
  changeType: CheckValue<'experience_sync_changes', 'change_type'>;
  changedFields: FieldChange[] | null;
  /**
   * What the run did to the object's contents, by kind, or `null` where it moved
   * none (ADR-0026). Independent of `changedFields`: a run can rewrite a
   * description and drop a point in the same pass.
   */
  contents: ContentsByKind | null;
  significance: CheckValue<'experience_sync_changes', 'significance'> | null;
  error: string | null;
}

/** A snapshot is cut to what `experience_sync_changes.name_snapshot` holds. */
const NAME_SNAPSHOT_LIMIT = COLUMN_WIDTHS.experience_sync_changes.name_snapshot;

/** Rows per transaction: a run's record lands batch by batch, each whole with its fields. */
export const CHANGE_INSERT_BATCH_SIZE = 500;

/**
 * A field's value as the column holds it: SQL NULL where the side held none
 * (`undefined`, which JSON drops), a JSON value, `null` included, otherwise.
 */
function valueOf(value: unknown): string | null {
  return value === undefined ? null : JSON.stringify(value);
}

/**
 * One batch, as two statements in one transaction: the change rows under ids
 * taken first, then their fields by those ids. Bound as one array per column,
 * so no batch nears Postgres's cap on parameters however many fields a row has.
 */
async function insertBatch(client: PoolClient, batch: ChangeRecord[]): Promise<void> {
  const ids = (await client.query<{ id: string }>(
    `SELECT nextval(pg_get_serial_sequence('experience_sync_changes', 'id')) AS id FROM generate_series(1, $1)`,
    [batch.length],
  )).rows.map(row => row.id);

  // The row names the membership the run read the object as (ADR-0225
  // decision 3): its source's record in a kind under the id the run knows the
  // place by. A filtered candidate its kind never took in has none, and nor
  // does a cast's created place, whose key is its record's in the work.
  await client.query(
    `INSERT INTO experience_sync_changes
       (id, sync_log_id, experience_id, record_id, external_id, name_snapshot, change_type, contents, significance, error)
     SELECT c.id, c.sync_log_id, c.experience_id,
            (SELECT m.id FROM ${MEMBERSHIPS} m JOIN experience_sync_logs l ON l.id = c.sync_log_id
              WHERE m.source_id = l.source_id AND m.external_id = c.external_id AND ${kindRecordSql('m')}),
            c.external_id, c.name_snapshot, c.change_type, c.contents, c.significance, c.error
       FROM unnest($1::bigint[], $2::int[], $3::int[], $4::varchar[], $5::varchar[], $6::varchar[],
                   $7::jsonb[], $8::varchar[], $9::text[])
            AS c(id, sync_log_id, experience_id, external_id, name_snapshot, change_type, contents, significance, error)`,
    [
      ids,
      batch.map(r => r.syncLogId),
      batch.map(r => r.experienceId),
      batch.map(r => r.externalId),
      batch.map(r => r.nameSnapshot?.slice(0, NAME_SNAPSHOT_LIMIT) ?? null),
      batch.map(r => r.changeType),
      // `null` rather than `JSON.stringify(null)`, which is the string 'null' and
      // which `::jsonb` stores as a jsonb null — a value `IS NULL` does not find
      // and a reader cannot tell from a recorded delta.
      batch.map(r => (r.contents ? JSON.stringify(r.contents) : null)),
      batch.map(r => r.significance),
      batch.map(r => r.error),
    ],
  );

  const fields = batch.flatMap((r, i) => (r.changedFields ?? []).map(f => ({ change: ids[i], f })));
  if (fields.length === 0) return;
  await client.query(
    `INSERT INTO experience_sync_change_fields
       (change_id, field, old, new, significance, curated_conflict, held, passed_as, evidence)
     SELECT * FROM unnest($1::bigint[], $2::varchar[], $3::jsonb[], $4::jsonb[], $5::varchar[], $6::boolean[],
                          $7::boolean[], $8::varchar[], $9::jsonb[])`,
    [
      fields.map(x => x.change),
      fields.map(x => x.f.field),
      fields.map(x => valueOf(x.f.old)),
      fields.map(x => valueOf(x.f.new)),
      fields.map(x => x.f.significance),
      fields.map(x => x.f.curatedConflict),
      fields.map(x => x.f.held),
      fields.map(x => x.f.passedTheGate ?? null),
      fields.map(x => (x.f.evidence ? JSON.stringify(x.f.evidence) : null)),
    ],
  );
}

/**
 * Persist the per-object records for a run, in batches.
 */
export async function recordSyncChanges(records: ChangeRecord[]): Promise<void> {
  for (let i = 0; i < records.length; i += CHANGE_INSERT_BATCH_SIZE) {
    const batch = records.slice(i, i + CHANGE_INSERT_BATCH_SIZE);
    await inTransaction(client => insertBatch(client, batch));
  }
}

/**
 * Move a place's changeset rows to another place on a merge, or the ones a
 * merge moved back on its undo (ADR-0086): a membership's held proposal is
 * read from its run's row on the place it hangs on, so the rows go where the
 * membership goes. Two runs never share a row, so nothing collides. A row's
 * fields hang on the row and move with it.
 */
export async function moveChangesOfPlace(
  client: PoolClient,
  from: LockedExperience,
  to: LockedExperience,
  only?: number[],
): Promise<number[]> {
  const result = await client.query<{ id: string }>(
    `UPDATE experience_sync_changes SET experience_id = $2
      WHERE experience_id = $1 AND ($3::bigint[] IS NULL OR id = ANY($3::bigint[]))
      RETURNING id`,
    [from.id, to.id, only ?? null],
  );
  return result.rows.map(row => Number(row.id));
}
