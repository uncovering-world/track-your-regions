/**
 * What an edit's writer does more where the edit puts back the old values of an
 * earlier one (#958, `editTakeBackController.ts`): it refuses where a field no
 * longer stands as that edit left it, and hands back to its source a field no
 * curator held before it (ADR-0250: a take-back is the inverse of the answer,
 * the pin included). Everything here is asked under the writer's lock.
 */

import type { PoolClient } from 'pg';
import { isEmpty, isRestorableField, restoredWord, type EditedField } from '@tyr/shared/editTakeBack';
import { jsonEquals } from '@tyr/shared/equality';
import { actorNameSql } from '../../db/actorName.js';
import { CURATOR_PLACE_SCOPE_EXISTS, CURATOR_SCOPED_REGIONS_CTE } from '../../middleware/auth.js';
import { Refusal } from '../../middleware/errorHandler.js';
import { CURATED_KEY_BY_FIELD } from '../../services/sync/changeSet.js';

/** The edit being taken back, read from its own row of the log. */
export interface Restoration { logId: number; fields: EditedField[] }

/** The place or the work the fields are of, and the place whose log holds the row. */
export interface EditedObject { rowPlaceId: number; placeId?: number; treasureId?: number }

/** An object's fields by the names its claims and the log give them. */
export type FieldValues = (field: string) => unknown;

/** The values of a row whose links and text credit stand in its `metadata`. */
export const valuesOf = (row: Readonly<Record<string, unknown>>): FieldValues => field => (field.startsWith('metadata.')
  ? (row.metadata as Record<string, unknown> | null)?.[field.slice('metadata.'.length)]
  : row[field]) ?? null;

/** An edit's changes with, on each field a take-back can put back, whether a curator held it before and after. */
export function withPins<T extends object>(changes: T, before: readonly string[], after: readonly string[]): T {
  return Object.fromEntries(Object.entries(changes).map(([field, change]) => [
    field, isRestorableField(field) ? { ...change, pinned: { before: before.includes(field), after: after.includes(field) } } : change,
  ])) as T;
}

/** The claims a take-back lets go: those of the fields nobody held before the edit, a picture's credit with it. */
export function releasedBy(restoring: Restoration | undefined): string[] {
  const released = restoring?.fields.filter(({ pinned }) => !pinned.before).map(({ field }) => field) ?? [];
  return released.includes('image_url') ? [...released, 'metadata.imageCredit'] : released;
}

/** The names a run's change record gives those fields, which its refused proposals are kept by. */
export const changeNamesOf = (claims: readonly string[]): string[] =>
  claims.map(claim => Object.entries(CURATED_KEY_BY_FIELD).find(([, column]) => column === claim)?.[0] ?? claim);

/** Whether a row says the field: the mark of whose text a description is goes with the description. */
const isShown = (field: string): boolean => field !== 'metadata.descriptionAdaptedFrom';

/** A put-back field and what stands in it now. */
export interface StandsNow { field: string; value: unknown }

/** The put-back fields that hold another value than the old one: the sources', which give another now. */
export function standingOtherwise(restoring: Restoration, after: FieldValues): StandsNow[] {
  return restoring.fields
    .filter(({ field, old }) => isShown(field) && !jsonEquals(after(field), old) && !(isEmpty(after(field)) && isEmpty(old)))
    .map(({ field }) => ({ field, value: after(field) }));
}
/** What the take-back's own row says of itself, `sources` where a source gives another value than the old one; nothing of any other edit. */
export function restoresDetail(restoring: Restoration | undefined, stands: readonly StandsNow[] = []): { restores?: { logId: number; sources?: true } } {
  return restoring ? { restores: { logId: restoring.logId, ...(stands.length > 0 ? { sources: true as const } : {}) } } : {};
}

/**
 * Refuses a whole take-back where one of its fields does not stand as the
 * edit left it: another value, or held by a curator where it was let go, and
 * the reverse. By the value, so a run's change that wrote no row is seen, and a
 * field changed and put back since is the edit's again.
 */
export async function requireAsLeft(
  client: PoolClient, restoring: Restoration | undefined, object: EditedObject,
  now: { values: FieldValues; claims: readonly string[] }, caller: Express.User,
): Promise<void> {
  if (!restoring) return;
  const moved = restoring.fields.find(({ field, left, pinned, attributed }) =>
    !jsonEquals(now.values(field), left) || now.claims.includes(field) !== pinned.after
    // The makers' claim holds who of them is an attribution too.
    || (field === 'artists' && !jsonEquals(now.values('attributed_artists'), attributed?.left ?? [])));
  if (!moved) return;
  const word = restoredWord(moved.field);
  const later = await laterAct(client, restoring.logId, moved.field, object, caller);
  throw new Refusal(409, {
    error: `Another change to the ${word} came after this edit.`,
    ...(later ? { laterAct: { field: word, by: later.by, at: later.at.toISOString() } } : {}),
  });
}

/**
 * The newest later act on the field the caller may read, wherever it is
 * recorded: a part's edit on its site's log or its own, a work's on any museum
 * that holds it, a source's value taken by the name a run gives the field. An
 * act of another place's log, or under a region the caller does not cover, is
 * an admin's to read, as in a place's history (`getCurationLog`).
 */
async function laterAct(
  client: PoolClient, logId: number, field: string, object: EditedObject, caller: Express.User,
): Promise<{ by: string | null; at: Date } | undefined> {
  const { rows } = await client.query<{ by: string | null; at: Date }>(
    `${CURATOR_SCOPED_REGIONS_CTE}
     SELECT ${actorNameSql("cl.actor = 'curator'")} AS by, cl.created_at AS at
       FROM experience_curation_log cl
       LEFT JOIN users u ON u.id = cl.curator_id
      WHERE cl.id > $3 AND cl.created_at IS NOT NULL
        AND CASE cl.action
              WHEN 'edited' THEN cl.experience_id = $4::int AND cl.details ? $6::text
              WHEN 'location_edited' THEN cl.details->>'placeId' = $4::int::text AND cl.details ? $6::text
              WHEN 'work_edited' THEN cl.details->>'treasureId' = $5::int::text AND cl.details ? $6::text
                -- The picture of a museum's own copy is that museum's alone (#3823).
                AND ($6::text <> 'copy_image_url' OR cl.experience_id = $2::int)
              WHEN 'accepted_source' THEN cl.experience_id = $4::int
                AND cl.details->'fields' @> jsonb_build_array(jsonb_build_object('field', $7::text))
              ELSE false END
        AND ($8::boolean OR (cl.experience_id IN ($2::int, $4::int)
             AND (cl.region_id IS NULL OR cl.region_id IN (SELECT id FROM curator_scoped_regions) OR ${CURATOR_PLACE_SCOPE_EXISTS})))
      ORDER BY cl.id DESC LIMIT 1`,
    [caller.id, object.rowPlaceId, logId, object.placeId ?? null, object.treasureId ?? null, field, changeNamesOf([field])[0],
      caller.role === 'admin'],
  );
  return rows[0];
}
