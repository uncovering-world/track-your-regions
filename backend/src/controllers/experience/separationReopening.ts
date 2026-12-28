/**
 * What the undo of a merge does for a separation that merge had undone
 * (ADR-0144 decision 5): the two are separate again, so the separation
 * stands again — its record reopened, the curator's `refers` word written on
 * the original once more, the travellers' questions raised again, and what a
 * part's last kind alone had written taken off the part again
 * (`kindContent.ts`). Its own module, since `placeMerge.ts` reads it and
 * `membershipSeparation.ts` reads `placeMerge.ts`.
 */

import type { PoolClient } from 'pg';
import { releaseUnescoText, type LockedExperience } from '../../db/experienceWriter.js';
import { DESCRIPTION_SOURCE_ID, MEMBERSHIPS } from '../../db/membership.js';
import { separatedRecordsSql } from '../../db/separations.js';
import { takeKindContentOff } from './kindContent.js';
import { writeIdentifierVerdict } from './placeIdentifierVerdictWriter.js';
import { askRefusedAgain } from './membershipWriter.js';
import { askSeparatedVisits } from '../../db/visitWriter.js';

export async function reopenSeparationsUndoneBy(
  client: PoolClient,
  mergeId: number,
  userId: number,
  separated: LockedExperience,
  original: LockedExperience,
): Promise<void> {
  const reopened = await client.query<{ id: number; original_id: number; records: number[]; scheme: string | null; value: string | null; verdict_written: boolean }>(
    `UPDATE experience_separations s SET undone_at = NULL, undone_by = NULL, merge_id = NULL
      WHERE merge_id = $1
      RETURNING id, original_id, ${separatedRecordsSql('s')} AS records, scheme, value, verdict_written`,
    [mergeId],
  );
  // UNESCO's text came back with the undone separation; standing again, the
  // separation takes it away again (ADR-0149).
  const unescoLeft = await client.query(
    `SELECT 1 FROM ${MEMBERSHIPS} m WHERE m.experience_id = $1 AND m.source_id = $2
       AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} o WHERE o.experience_id = $3 AND o.source_id = $2)`,
    [separated.id, DESCRIPTION_SOURCE_ID, original.id],
  );
  if (reopened.rows.length > 0 && (unescoLeft.rowCount ?? 0) > 0) await releaseUnescoText(client, original);
  for (const separation of reopened.rows) {
    const left = await client.query<{ source_id: number }>(
      `SELECT source_id FROM ${MEMBERSHIPS} WHERE id = ANY($1::int[]) ORDER BY id`, [separation.records],
    );
    await takeKindContentOff(client, original, separated, left.rows.map(row => row.source_id));
    if (separation.verdict_written && separation.scheme && separation.value) {
      await client.query('SELECT lock_place_identifiers($1, ARRAY[$2::text])', [separation.scheme, separation.value]);
      await writeIdentifierVerdict(client, {
        experienceId: separation.original_id, scheme: separation.scheme, value: separation.value, verdict: 'refers', userId,
        note: `Separated into a place of its own (#${separated.id})`,
      });
    }
    await askRefusedAgain(client, original, separated, separation.records);
    await askSeparatedVisits(client, separation.id, separation.original_id);
  }
}
