/**
 * A run's record of one object for a spec: its change row and a row per field
 * (`experience_sync_change_fields`), written the way `changeRecorder.ts`
 * writes them, so a spec states the fields it needs and the defaults stand in
 * for the rest.
 */

interface Queryable {
  query: (text: string, values?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;
}

export interface SpecField {
  field: string;
  old?: unknown;
  new?: unknown;
  significance?: string;
  held?: boolean;
  curatedConflict?: boolean;
  passedTheGate?: string;
  evidence?: object;
}

export interface SpecChange {
  syncLogId: number;
  experienceId: number | null;
  externalId: string;
  changeType?: string;
  nameSnapshot?: string | null;
  recordId?: number | null;
  fields?: SpecField[];
  contents?: unknown;
  significance?: 'major' | 'minor' | null;
  error?: string | null;
}

const valueOf = (value: unknown): string | null => (value === undefined ? null : JSON.stringify(value));

/** Writes the change and its fields; answers the change row's id. */
export async function insertChange(db: Queryable, change: SpecChange): Promise<number> {
  const { rows } = await db.query(
    `INSERT INTO experience_sync_changes
       (sync_log_id, experience_id, record_id, external_id, name_snapshot, change_type, contents, significance, error)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9) RETURNING id`,
    [change.syncLogId, change.experienceId, change.recordId ?? null, change.externalId, change.nameSnapshot ?? null,
      change.changeType ?? 'updated', change.contents == null ? null : JSON.stringify(change.contents),
      change.significance ?? null, change.error ?? null],
  );
  const id = Number(rows[0].id);
  for (const f of change.fields ?? []) {
    await db.query(
      `INSERT INTO experience_sync_change_fields
         (change_id, field, old, new, significance, curated_conflict, held, passed_as, evidence)
       VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6, $7, $8, $9::jsonb)`,
      [id, f.field, valueOf(f.old), valueOf(f.new), f.significance ?? 'minor', f.curatedConflict ?? false,
        f.held ?? false, f.passedTheGate ?? null, f.evidence ? JSON.stringify(f.evidence) : null],
    );
  }
  return id;
}
