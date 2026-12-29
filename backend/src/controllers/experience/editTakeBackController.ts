/**
 * Taking a curator's edit back from its own row of the log (#958): the old
 * value of every field it changed, all of them or none.
 * POST /api/experiences/:id/curation-log/:logId/take-back
 *
 * One endpoint rather than a field on each of the three edits' bodies, since
 * the request names a row and no value: the old values, the pins and the object
 * are read from the row, which no writer changes once it is written. What it
 * sends goes through the same schemas and the same writers as the edit it takes
 * back (`writeEdit`, `writePlaceCorrection`, `writeWorkEdit`), so its scope, its
 * value checks and its history row are that edit's. The row is read before the
 * lock, as a picture's credit is asked of Commons before it; whether each field
 * still stands as the edit left it is asked under it (`requireAsLeft`).
 *
 * A work a curator placed here goes back by the same request (#3741), though it
 * has no old value: `takeBackWorkPlacement`.
 */

import type { z } from 'zod/v4';
import { restorableEdit, type EditedField } from '@tyr/shared/editTakeBack';
import type { EditTakenBack } from '../../api/responses/curation.js';
import { pool } from '../../db/index.js';
import { badRequest, createError, notFound } from '../../middleware/errorHandler.js';
import {
  correctPlaceBodySchema, editExperienceBodySchema, type curationLogRowParamsSchema,
} from '../../types/index.js';
import { editWorkBodySchema } from '../../types/workSchemas.js';
import { writeEdit } from './curationEditController.js';
import type { Restoration } from './editRestoration.js';
import { resolveExperienceScope } from './experienceScope.js';
import { writePlaceCorrection } from './placeCorrectionController.js';
import { writeWorkEdit } from './workEditController.js';
import { takeBackWorkPlacement } from './workTakeOff.js';

/** The body key an edit sends each field under; a field with a shape of its own is spelled in the body below. */
const EDIT_KEYS: Readonly<Record<string, string>> = {
  name: 'name', description: 'description', subtitle: 'subtitle', image_url: 'imageUrl', tags: 'tags', address: 'address',
  'metadata.website': 'websiteUrl', 'metadata.wikipediaUrl': 'wikipediaUrl', 'metadata.inscription': 'inscription',
  'metadata.descriptionAdaptedFrom': 'descriptionAdapted',
};

/** The old value as a form sends it: nothing is an empty box, and an address nobody held goes back to its sources (ADR-0312). */
function editValue({ field, old, pinned }: EditedField): unknown {
  if (field === 'address' && !pinned.before) return null;
  if (field === 'metadata.descriptionAdaptedFrom') return old === 'unesco';
  return old ?? (field === 'tags' ? [] : '');
}

const editBody = (fields: readonly EditedField[]) =>
  Object.fromEntries(fields.map(field => [EDIT_KEYS[field.field], editValue(field)]));

const PLACE_KEYS: Readonly<Record<string, string>> = { name: 'name', image_url: 'imageUrl', subtitle: 'description' };

const placeBody = (fields: readonly EditedField[]) => Object.assign({}, ...fields.map(({ field, old }) => {
  if (field !== 'location') return { [PLACE_KEYS[field]]: old ?? '' };
  const { lon, lat } = old as { lon: number; lat: number };
  return { longitude: lon, latitude: lat };
}));

/** A work's date as a curator's form sends it, its days alone: one held as about is not put back (`restorableEdit`). */
function madeBody(old: unknown): unknown {
  if (old === null) return null;
  const day = ({ year, month = null, day: of = null }: Record<string, unknown>) => ({ year, month, day: of });
  const { until, ...from } = old as Record<string, unknown>;
  return { ...day(from), ...(until ? { until: day(until as Record<string, unknown>) } : {}) };
}

const workBody = (fields: readonly EditedField[]) => Object.assign({}, ...fields.map(({ field, old, attributed }) => {
  if (field === 'made') return { made: madeBody(old) };
  if (field === 'artists') return { artists: old, attributedArtists: attributed?.old ?? [] };
  if (field === 'copy_image_url') return { copyImageUrl: old ?? '' };
  return field === 'name' ? { name: old } : { imageUrl: old ?? '' };
}));

/** The old values as the edit's own schema takes them, refused in its words where one may no longer be stored. */
function checked<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw badRequest(`The old value cannot be stored any more: ${parsed.error.issues[0].message}`);
  return parsed.data;
}

export async function takeBackEdit(
  { params: { id: experienceId, logId }, caller }: {
    params: z.output<typeof curationLogRowParamsSchema>; caller: Express.User;
  },
): Promise<EditTakenBack> {
  // Before anything is said of the row, as the history is read; the writer asks its own scope again.
  const { permitted } = await resolveExperienceScope(caller.id, caller.role, experienceId, 'place');
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  const { rows: [row] } = await pool.query<{ action: string; details: Record<string, unknown> | null }>(
    'SELECT action, details FROM experience_curation_log WHERE id = $1 AND experience_id = $2', [logId, experienceId],
  );
  if (!row) throw notFound('This place has no such act in its history');
  const done = { success: true as const, experienceId };
  if (row.action === 'work_placed') {
    await takeBackWorkPlacement(experienceId, logId, caller);
    return { ...done, stands: [] };
  }
  const { fields } = restorableEdit(row.action, row.details);
  if (!fields) throw createError('This act has no old value to restore here.', 409);
  const restoring: Restoration = { logId, fields };

  if (row.action === 'work_edited') {
    await writeWorkEdit(experienceId, Number(row.details?.treasureId), checked(editWorkBodySchema, workBody(fields)), caller, restoring);
    return { ...done, stands: [] };
  }
  if (row.action === 'location_edited') {
    const { stands } = await writePlaceCorrection(
      Number(row.details?.placeId), checked(correctPlaceBodySchema, placeBody(fields)), caller, { restoring, rowPlaceId: experienceId, caller },
    );
    return { ...done, stands };
  }
  const { stands } = await writeEdit(experienceId, checked(editExperienceBodySchema, editBody(fields)), caller, restoring);
  return { ...done, stands };
}
