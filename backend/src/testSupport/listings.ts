/**
 * A database spec's way to say that a record's source stopped listing it, or
 * lists it again: through its listing periods (`db/listingWriter.ts`), from
 * which the schema derives `source_membership` and refuses any value written
 * on the column (ADR-0217 decision 4). Each record is written under its
 * place's lock, in a transaction of its own, as the source's own word.
 */
import { pool } from '../db/index.js';
import { lockExperience } from '../db/experienceWriter.js';
import { writeListings } from '../db/listingWriter.js';

/**
 * Each record's listings: one ended (`former`, its source dropped it, or with
 * `ending` `delisted` the list struck it off) or none (`present`).
 */
export async function setListed(
  recordIds: readonly number[], listed: 'present' | 'former', ending: 'dropped' | 'delisted' = 'dropped',
): Promise<void> {
  for (const recordId of recordIds) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<{ place: number; source_id: number }>(
        'SELECT COALESCE(whole_id, experience_id) AS place, source_id FROM source_records WHERE id = $1', [recordId],
      );
      const locked = rows[0] && await lockExperience(client, rows[0].place);
      if (!locked) throw new Error(`setListed: no record ${recordId}`);
      await writeListings(client, locked.lock, recordId, listed === 'present' ? [] : [
        { from: null, ended: true, until: null, ending, sourceId: rows[0].source_id, decidedBy: null },
      ]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

/** The ids of the records `where` names, over `source_records` as `r`, with its parameters. */
export async function recordIds(where: string, params: unknown[]): Promise<number[]> {
  const { rows } = await pool.query<{ id: number }>(`SELECT r.id FROM source_records r WHERE ${where} ORDER BY r.id`, params);
  return rows.map((row) => row.id);
}
