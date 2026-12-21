/**
 * A curator's correction of one place: what it is called and where it is, and
 * on a part of a whole its picture and the line under its name (#1270,
 * ADR-0156 decision 3). A place holds one coordinate (ADR-0232 decision 3),
 * so the correction is written on the place and claimed there, and the next
 * run keeps it; no stored point is written.
 *
 * The gate's third answer, beside "take the source's coordinate" and "keep
 * it": a curator who can see the pin is wrong says where it is
 * (`stage-1-curation-gate.md` § 4.6). It is also the answer of the *Where is
 * it?* card: a hint's coordinate, one placed by hand, or the list's kept, each
 * a claim on the place's coordinate, which closes the question
 * (`recordRoughSql`).
 *
 * A part holds its picture and its line as its own fields; a place that is no
 * part has its own curation dialog for them, so a correction that gives it
 * one is refused here and the dialog is used instead.
 */

import type { z } from 'zod/v4';
import type { PlaceCorrected } from '../../api/responses/curation.js';
import type { PoolClient } from 'pg';
import { pool, rollbackQuietly } from '../../db/index.js';
import { badRequest, createError, notFound } from '../../middleware/errorHandler.js';
import type { correctPlaceBodySchema, idParamSchema } from '../../types/index.js';
import { resolveExperienceScope } from './experienceScope.js';
import { placeAfterRelease } from './publishContents.js';
import { placementReport } from './placementReport.js';
import { correctPlace as writeCorrection, lockPlaces, type PlaceCorrection } from '../../db/experienceWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { userAgent } from '../../config/userAgent.js';
import { creditForOneImage, type ImageCredit } from '../../services/sync/imageCredit.js';
import { readOutlinesAfterCommit } from '../../services/sync/osm/outlinesAfterCommit.js';
import { answeringPlaceOfSql } from '../../db/placeWholes.js';
import { pinOfPartSql } from '../../db/placePins.js';
import { shownByPartsSql } from '../../db/readerPredicates.js';

/** The place as the correction reads it under its lock: what the trail reports as `old`. */
interface Before {
  name: string | null;
  lon: number | null;
  lat: number | null;
  image_url: string | null;
  subtitle: string | null;
  is_part: boolean;
  shown_by_parts: boolean;
}

/** Refuse what the place cannot take: a picture or a line on a place that is no part, a coordinate on one shown by its parts. */
function refuseWhatItHoldsNot(place: Pick<Before, 'is_part' | 'shown_by_parts'>, edit: PlaceCorrection): void {
  if (!place.is_part && (edit.picture !== undefined || edit.subtitle !== undefined)) {
    throw badRequest('This place holds its picture and description in its own curation dialog: edit them there');
  }
  if (place.shown_by_parts && edit.move) {
    throw badRequest('This place is shown by its parts and holds no coordinate of its own: move one of its parts');
  }
}

/**
 * The log entry's changes: only the keys this correction changed, each under
 * its column's name. The conflict card's claim attribution asks
 * `details ? '<column>'` to find who claimed a field, so a key present and
 * null would make a rename answer for the coordinate.
 */
function correctionDetails(before: Before, edit: PlaceCorrection): Record<string, unknown> {
  return {
    ...(edit.name === undefined ? {} : { name: { old: before.name, new: edit.name } }),
    ...(edit.move ? { location: { old: { lon: before.lon, lat: before.lat }, new: edit.move } } : {}),
    ...(edit.picture === undefined ? {} : { image_url: { old: before.image_url, new: edit.picture } }),
    ...(edit.subtitle === undefined ? {} : { subtitle: { old: before.subtitle, new: edit.subtitle } }),
  };
}

const BEFORE_SQL = `SELECT e.name, ST_X(e.location) AS lon, ST_Y(e.location) AS lat, e.image_url, e.subtitle,
                           ${pinOfPartSql('e')} AS is_part, ${shownByPartsSql('e')} AS shown_by_parts
                      FROM experiences e WHERE e.id = $1`;

/**
 * The place a correction of `placeId` answers under and the region its history
 * row names, refusing what the place cannot take and a caller who may not
 * correct it. A part with no kind of its own answers under its whole, as every
 * question about it does (`answeringPlaceOfSql`): its scope and its trail.
 */
export async function correctionScope(
  placeId: number, edit: PlaceCorrection, caller: Express.User,
): Promise<{ answeringId: number; logRegionId: number | null }> {
  const found = await pool.query<{ answering_id: number; is_part: boolean; shown_by_parts: boolean }>(
    `SELECT ${answeringPlaceOfSql('e.id')} AS answering_id, ${pinOfPartSql('e')} AS is_part,
            ${shownByPartsSql('e')} AS shown_by_parts
       FROM experiences e WHERE e.id = $1`,
    [placeId],
  );
  const place = found.rows[0];
  if (!place) throw notFound('Experience not found');
  refuseWhatItHoldsNot(place, edit);
  const { permitted, logRegionId } = await resolveExperienceScope(caller.id, caller.role, place.answering_id, 'place');
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  return { answeringId: place.answering_id, logRegionId };
}

/**
 * The correction's writes, on the caller's open transaction: the place's lock
 * (and its whole's, before it, as the whole's run takes them), what it held
 * before, the write and its history row. Also what the border ask's answer
 * "the point is off" moves a point with (`answerBorderAsk`,
 * `borderAskAnswers.ts`), so a point moved there is the same claim, in the
 * same words of the history, as one moved from the place's dialog.
 */
export async function correctUnderLock(
  client: PoolClient,
  { placeId, answeringId, edit, curatorId, logRegionId }: {
    placeId: number; answeringId: number; edit: PlaceCorrection; curatorId: number; logRegionId: number | null;
  },
): Promise<void> {
  // The whole before its part (`placeLockOrderSql`), as the whole's run
  // takes them: a part is written under its own lock, taken after its
  // whole's.
  const locks = await lockPlaces(client, [answeringId, placeId]);
  const locked = locks?.get(placeId);
  if (!locks || !locked) throw notFound('Experience not found');
  const before = (await client.query<Before>(BEFORE_SQL, [placeId])).rows[0];
  // Asked again under the lock: a part can stop being one in between.
  refuseWhatItHoldsNot(before, edit);
  await writeCorrection(client, locked.lock, edit);
  await logCurationAct(client, {
    experienceId: answeringId, curatorId, action: 'location_edited', regionId: logRegionId,
    details: { placeId, ...correctionDetails(before, edit) },
  });
}

/**
 * Correct one place.
 * PATCH /api/experiences/:id/place
 */
export async function correctPlace(
  { params: { id: placeId }, body: { name, latitude, longitude, imageUrl, description }, caller }: {
    params: z.output<typeof idParamSchema>; body: z.output<typeof correctPlaceBodySchema>; caller: Express.User;
  },
): Promise<PlaceCorrected> {
  const moves = latitude !== undefined && longitude !== undefined;
  // `''` is how a form says "none", as on a work. `undefined` leaves the field alone.
  const edit: PlaceCorrection = {
    name,
    move: moves ? { lon: longitude, lat: latitude } : undefined,
    picture: imageUrl === undefined ? undefined : (imageUrl || null),
    subtitle: description === undefined ? undefined : (description || null),
  };

  const { answeringId, logRegionId } = await correctionScope(placeId, edit, caller);

  // Whose photograph the new one is, asked before the transaction opens: a
  // request to Commons is not something to hold a lock across. A curator's
  // save, not a run: no bot marker (#864).
  const credit: ImageCredit | null = edit.picture ? await creditForOneImage(edit.picture, userAgent()) : null;

  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    await correctUnderLock(client, { placeId, answeringId, edit: { ...edit, credit }, curatorId: caller.id, logRegionId });
    await client.query('COMMIT');
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }

  // A place in a new spot may belong to other regions: placed again from
  // scratch after the commit, and never fatal to the correction. A rename
  // changes no region.
  const placementFailures = moves
    ? await placeAfterRelease(placeId, 'A curator moved experience %d')
    : [];
  // The outline the layer in place gives the point where it now stands, read after the response (#3293).
  if (moves) readOutlinesAfterCommit([placeId]);

  return {
    success: true,
    placeId,
    // Who is named under the new picture, answered rather than promised: a
    // Commons file whose credit request timed out is stored with none.
    ...(edit.picture === undefined ? {} : { imageCredit: credit }),
    ...placementReport(placementFailures),
  };
}
