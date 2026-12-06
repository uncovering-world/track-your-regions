/**
 * The Commons files geotagged near one place, offered to a curator picking a
 * part's own picture (#1341).
 *
 * GET /api/experiences/:id/nearby-pictures
 *
 * Read only, and only on request: the offer is a list a curator picks from on
 * the place's correction, and the pick is that correction (`correctPlace`),
 * which claims the picture, looks up its credit and logs it. Scoped as that
 * correction is, through the place it answers under (`answeringPlaceOfSql`),
 * and asked about the place's own pin — never a coordinate the client names.
 */

import type { z } from 'zod/v4';
import type { NearbyPictures } from '../../api/responses/curation.js';
import { userAgent } from '../../config/userAgent.js';
import { pool } from '../../db/index.js';
import { createError, failure, notFound } from '../../middleware/errorHandler.js';
import { commonsPicturesNear, NEARBY_RADIUS_M } from '../../services/sync/commonsNearby.js';
import type { idParamSchema } from '../../types/index.js';
import { resolveExperienceScope } from './experienceScope.js';
import { answeringPlaceOfSql } from '../../db/placePoints.js';

export async function getNearbyPictures(
  { params: { id }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User },
): Promise<NearbyPictures> {
  const found = await pool.query<{ answering_id: number; lat: number | null; lon: number | null }>(
    `SELECT ${answeringPlaceOfSql('e.id')} AS answering_id, ST_Y(e.pin) AS lat, ST_X(e.pin) AS lon
       FROM experiences e
      WHERE e.id = $1`,
    [id],
  );
  const place = found.rows[0];
  if (!place) throw notFound('Experience not found');
  const { permitted } = await resolveExperienceScope(caller.id, caller.role, place.answering_id, 'place');
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  // A place shown by its parts holds no pin of its own to look around.
  if (place.lat === null || place.lon === null) return { radiusM: NEARBY_RADIUS_M, pictures: [] };

  try {
    return { radiusM: NEARBY_RADIUS_M, pictures: await commonsPicturesNear(place.lat, place.lon, userAgent()) };
  } catch (error) {
    console.warn('[Nearby pictures] Commons did not answer for place', id, error instanceof Error ? error.message : error);
    throw failure('Wikimedia Commons did not answer — try again in a moment', 502);
  }
}
