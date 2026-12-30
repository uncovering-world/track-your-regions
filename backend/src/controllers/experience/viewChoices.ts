/**
 * The writes to `experience_view_choices` — a curator's choice between two
 * sources' views of one field of a place (#1246) — under the place's lock
 * (ADR-0077 decision 4).
 *
 * The table's writers are a closed list the backend lint names
 * (`VIEW_CHOICE_WRITE_RULES`): this module alone. A choice records the views of
 * the field as they stand, by the expression the open question compares with
 * (`viewsOfFieldSql`), so the answer holds while every source still standing
 * keeps sending what it sent (`openViewFieldsSql`). The place shows the chosen
 * source's value, or keeps the one it holds, by the choice itself
 * (`shown_reading()`, ADR-0287).
 */

import type { PoolClient } from 'pg';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { placeViewsSql, viewsOfFieldSql, viewValueSql, type ViewField } from '../../db/sourceViews.js';

/** One field answered: the membership whose view the place shows, or null to keep what it holds. */
export interface ViewChoice {
  field: ViewField;
  membershipId: number | null;
}

/** Record each choice, one row per field, replaced: the standing answer, not a pile. */
export async function recordViewChoices(
  client: PoolClient,
  lock: LockedExperience,
  userId: number,
  choices: readonly ViewChoice[],
): Promise<void> {
  for (const choice of choices) {
    await client.query(
      `INSERT INTO experience_view_choices (experience_id, field, chosen_membership_id, views, decided_by)
       VALUES ($1, $2::text, $3, ${viewsOfFieldSql('$1::int', '$2::text')}, $4)
       ON CONFLICT (experience_id, field)
       DO UPDATE SET chosen_membership_id = EXCLUDED.chosen_membership_id,
                     views = EXCLUDED.views,
                     decided_by = EXCLUDED.decided_by,
                     decided_at = NOW()`,
      [lock.id, choice.field, choice.membershipId, userId],
    );
  }
}

/**
 * Record that a curator took the value the record `membershipId` proposed for
 * `fields` over their own: the choice of that source, which the place then
 * shows whatever the order of its sources says. Where its view no longer
 * stands or gives none (the source emptied the field), the choice names no
 * source and keeps the value the place then holds (`kept_as_held()`). Before
 * the claim on the field is let go, since the place shows its sources again as
 * it goes.
 */
export async function recordTakenViews(
  client: PoolClient, lock: LockedExperience, userId: number, membershipId: number | null, fields: readonly ViewField[],
): Promise<void> {
  if (fields.length === 0) return;
  const { rows } = await client.query<{ field: ViewField }>(
    `SELECT f AS field FROM ${placeViewsSql('$1::int')}, unnest($3::text[]) AS f
      WHERE v.membership_id = $2 AND NULLIF(${viewValueSql('f', 'v')}, '') IS NOT NULL`,
    [lock.id, membershipId, fields],
  );
  const given = new Set(rows.map(row => row.field));
  await recordViewChoices(client, lock, userId, fields.map(field => ({ field, membershipId: given.has(field) ? membershipId : null })));
}

/**
 * The outline of the record `membershipId` kept as the one the place shows, on
 * a merge that brings one a curator took off the folded place (ADR-0354
 * decision 6). A choice the place already holds stands. Answers the row made,
 * which the undo takes back (`dropViewChoice`), or null.
 */
export async function keepShownOutline(client: PoolClient, lock: LockedExperience, membershipId: number): Promise<number | null> {
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO experience_view_choices (experience_id, field, chosen_membership_id, views) VALUES ($1, 'outline', $2, '{}')
     ON CONFLICT (experience_id, field) DO NOTHING RETURNING id`,
    [lock.id, membershipId],
  );
  return rows[0]?.id ?? null;
}

/** Take back the choice a merge made of the place, on its undo. */
export async function dropViewChoice(client: PoolClient, lock: LockedExperience, id: number): Promise<void> {
  await client.query('DELETE FROM experience_view_choices WHERE id = $1 AND experience_id = $2', [id, lock.id]);
}

/**
 * Move a place's choices to another place on a merge, or the ones a merge moved
 * back on its undo (ADR-0086). Where the survivor already holds one for the
 * field, the survivor's stands. A choice that names no source is about the value
 * its own place holds, and stays with it.
 */
export async function moveViewChoices(
  client: PoolClient,
  from: LockedExperience,
  to: LockedExperience,
  only?: number[],
): Promise<number[]> {
  const result = await client.query<{ id: number }>(
    `UPDATE experience_view_choices f SET experience_id = $2
      WHERE f.experience_id = $1
        AND (f.id = ANY($3::int[]) OR ($3::int[] IS NULL AND f.chosen_membership_id IS NOT NULL))
        AND NOT EXISTS (SELECT 1 FROM experience_view_choices s WHERE s.experience_id = $2 AND s.field = f.field)
      RETURNING f.id`,
    [from.id, to.id, only ?? null],
  );
  return result.rows.map(row => row.id);
}
