/**
 * A curator asks the full OpenStreetMap for a roughly placed component's
 * namesakes, from the approximate-point card (#2243).
 *
 * POST /api/experiences/:id/point-namesakes/:recordId
 *
 * The site is the scope, as for every answer on the card (`componentItemsScope`),
 * and the record must be one of the open rough records it answers for. The question goes to the
 * public Overpass instances under their manners, one curator's question at a
 * time (`pointNamesakes.ts`), so the route carries the limiter the card's other
 * live reads do. A record asked already with its place's name and coordinate
 * is not asked again.
 */

import type { z } from 'zod/v4';
import type { PointNamesakesAnswer } from '../../api/responses/curation.js';
import { createError, failure, notFound } from '../../middleware/errorHandler.js';
import { askPointNamesakes } from '../../services/sync/pointNamesakes.js';
import { OverpassBusyError } from '../../services/sync/osm/overpassOsm.js';
import type { componentRecordParamsSchema } from '../../types/index.js';
import { componentItemsScope } from './componentItemController.js';

export async function askNamesakes(
  { params: { id, recordId }, caller }: { params: z.output<typeof componentRecordParamsSchema>; caller: Express.User },
): Promise<PointNamesakesAnswer> {
  const { permitted, found } = await componentItemsScope(caller.id, caller.role, id);
  if (!found) throw notFound('Experience not found');
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  // A run's question holding the process's Overpass turn is a busy service, not a fault.
  const answer = await askPointNamesakes(id, recordId, caller.id).catch((error: unknown) => {
    // A sentence this codebase wrote, so the answer keeps it in production too (`failure`).
    if (error instanceof OverpassBusyError) throw failure(error.message, 503);
    throw error;
  });
  if (!answer) throw notFound('No roughly placed component of this place has that id');
  return { recordId, ...answer };
}
