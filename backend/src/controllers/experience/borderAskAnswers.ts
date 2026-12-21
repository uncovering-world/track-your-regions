/**
 * A curator's answer to the border ask (#2999, ADR-0252), from its card. No
 * answer stores a region or a country: a place is placed by its point alone.
 *
 * - **stands**: the place is where its point is. The ask closes until the
 *   point or the line near it moves.
 * - **moved**: the point is off. The coordinate correction writes the new
 *   point (`correctUnderLock`, the place dialog's own), the leaves near it are
 *   written again in the same transaction, and the answer is recorded at the
 *   new point, so it is not asked again for the point just placed. Placement
 *   follows after the commit, as after any correction: Drobeta, moved onto
 *   the castrum, is in Mehedinți.
 * - **line**: the line is drawn off here. The place stays where its point
 *   lies, and the answer is the line report the canon reads: the leaf it is
 *   in and the leaf whose line is off. The Darresham chapel stays in
 *   Nakhchivan until a release redraws the Aras.
 *
 * Each answer is one history row (`border_answered`); a moved point also
 * writes the correction's (`location_edited`).
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { BorderAnswered } from '../../api/responses/borderAsk.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { lockPlaces, type LockedExperience } from '../../db/experienceWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { refreshBorderLeaves, writeBorderAnswer } from '../../db/borderAnswerWriter.js';
import { pinRoughSql } from '../../db/placePins.js';
import { shareViewTrees } from '../../db/regionWriter.js';
import { createError, notFound } from '../../middleware/errorHandler.js';
import type { borderAnswerBodySchema, idParamSchema } from '../../types/index.js';
import { borderAskOpenSql } from './borderAskPredicates.js';
import { correctionScope, correctUnderLock } from './placeCorrectionController.js';
import { placeAfterRelease } from './publishContents.js';
import { readOutlinesAfterCommit } from '../../services/sync/osm/outlinesAfterCommit.js';
import { placementReport } from './placementReport.js';

type Body = z.output<typeof borderAnswerBodySchema>;

/** The ask as it stands under the lock: whether it is open, the leaf the point lies in, and the leaves within reach. */
interface Asked {
  merged_into_id: number | null;
  open: boolean;
  lon: number;
  lat: number;
  leaf: { id: number; name: string } | null;
  near: Array<{ id: number; name: string }>;
}

const ASKED_SQL = `
  SELECT e.merged_into_id, ${borderAskOpenSql('e')} AS open, ST_X(e.location) AS lon, ST_Y(e.location) AS lat,
         (SELECT jsonb_build_object('id', r.id, 'name', r.name) FROM experience_border_leaves hb
            JOIN regions r ON r.id = hb.region_id WHERE hb.experience_id = e.id AND hb.holds) AS leaf,
         COALESCE((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name) ORDER BY nb.metres, r.id)
                     FROM experience_border_leaves nb JOIN regions r ON r.id = nb.region_id
                    WHERE nb.experience_id = e.id AND NOT nb.holds
                      AND nb.metres <= near_border_m(${pinRoughSql('e')})), '[]'::jsonb) AS near
    FROM experiences e WHERE e.id = $1`;

const NO_LONGER = 'This place is no longer asked: it was answered, or its point or the border moved. Reload to see it now.';

/** Refuse an answer the ask no longer stands for, or a leaf it did not offer. */
function refuseStale(asked: Asked, body: Body): void {
  if (asked.merged_into_id !== null) {
    throw createError('This place was merged into another. Reload to see the place it was merged into.', 409);
  }
  if (!asked.open || asked.leaf?.id !== body.regionId) throw createError(NO_LONGER, 409);
  if (body.answer === 'line' && !asked.near.some((leaf) => leaf.id === body.sideRegionId)) {
    throw createError('That region is not one this place was asked about. Reload to see the regions it is asked about.', 409);
  }
  if (body.answer === 'moved' && body.latitude === asked.lat && body.longitude === asked.lon) {
    throw createError('That is the point it stands on now. Answer that it is where its point is, or move the point.', 400);
  }
}

/** The answer's writes, on the open transaction: the ask read under the place's locks, the move where there is one, the answer and its history row. */
async function answerUnderLock(
  client: PoolClient,
  { placeId, answeringId, logRegionId, body, curatorId }: {
    placeId: number; answeringId: number; logRegionId: number | null; body: Body; curatorId: number;
  },
): Promise<void> {
  // Every view's tree before the places' locks, as a hand placement's answer
  // takes them: the rows written name leaves a region edit may lock (db/locks.ts, #2833).
  await shareViewTrees(client);
  const locks = await lockPlaces(client, [answeringId, placeId]);
  const lock: LockedExperience | undefined = locks?.get(placeId)?.lock;
  if (!lock) throw notFound('Experience not found');
  // The place's region keys, which placement writes its leaves under.
  await client.query('SELECT lock_place_regions(ARRAY[$1::int])', [placeId]);
  const asked = (await client.query<Asked>(ASKED_SQL, [placeId])).rows[0];
  if (!asked) throw notFound('Experience not found');
  refuseStale(asked, body);
  if (body.answer === 'moved') {
    const move = { lon: body.longitude!, lat: body.latitude! };
    await correctUnderLock(client, { placeId, answeringId, edit: { move }, curatorId, logRegionId });
    await refreshBorderLeaves(client, lock);
  }
  const side = body.answer === 'line' ? asked.near.find((leaf) => leaf.id === body.sideRegionId)! : null;
  await writeBorderAnswer(client, lock, {
    answer: body.answer, regionId: asked.leaf!.id, sideRegionId: side?.id ?? null, answeredBy: curatorId,
  });
  await logCurationAct(client, {
    experienceId: answeringId, curatorId, action: 'border_answered', regionId: logRegionId,
    details: {
      placeId, answer: body.answer, regionId: asked.leaf!.id, regionName: asked.leaf!.name,
      ...(side ? { sideRegionId: side.id, sideRegionName: side.name } : {}),
      location: body.answer === 'moved'
        ? { old: { lon: asked.lon, lat: asked.lat }, new: { lon: body.longitude, lat: body.latitude } }
        : { lon: asked.lon, lat: asked.lat },
    },
  });
}

/**
 * A curator's answer to the border ask.
 * POST /api/experiences/:id/border-ask
 */
export async function answerBorderAsk(
  { params: { id: placeId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: Body; caller: Express.User;
  },
): Promise<BorderAnswered> {
  const move = body.answer === 'moved' ? { move: { lon: body.longitude!, lat: body.latitude! } } : {};
  // Judged as the coordinate correction is: a part with no kind of its own answers under its site.
  const { answeringId, logRegionId } = await correctionScope(placeId, move, caller);

  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    await answerUnderLock(client, { placeId, answeringId, logRegionId, body, curatorId: caller.id });
    await client.query('COMMIT');
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }

  // A moved point is placed again after the commit, as after any correction,
  // and never fatal to the answer.
  const failures = body.answer === 'moved'
    ? await placeAfterRelease(placeId, 'A curator moved experience %d off a border')
    : [];
  // The outline at the point where it now stands, read after the response (#3293).
  if (body.answer === 'moved') readOutlinesAfterCommit([placeId]);
  return { experienceId: placeId, answer: body.answer, ...placementReport(failures) };
}
