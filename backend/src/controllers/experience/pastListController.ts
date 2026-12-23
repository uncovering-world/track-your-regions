/**
 * A region's list and its tree's counts as of a past year, read by the
 * traveller alone (#2653, ADR-0217 decisions 6 to 8): a traveller filling in a
 * trip to Peru in 1980 sees what stood and was listed then, Machu Picchu
 * under *Not yet listed*. The same reads as today's (`readRegionList`,
 * `readRegionCounts`), with the year.
 *
 * The year a traveller was somewhere is their own data: it reaches the server
 * in the body of a POST under `/api/users/me`, signed in and `private,
 * no-store`, so it is in no address, no shared cache and no log line, and the
 * answer is the same for whoever asks with that year. Nothing here is the
 * caller's own data beyond the year: the answer holds no visit, and a curator
 * reads it with the columns of their scope, as they read today's list.
 */

import type { z } from 'zod/v4';
import type { PastRegionListResponse, RegionExperienceCounts } from '../../api/responses/experiences.js';
import type { regionIdParamSchema } from '../../types/index.js';
import type { pastRegionCountsBodySchema, pastRegionListBodySchema } from '../../types/pastLists.js';
import { readRegionCounts, readRegionList } from './experienceQueryController.js';

/**
 * Get a region's list as of a past year
 * POST /api/users/me/past-lists/regions/:regionId
 */
export async function getPastRegionList(
  { params: { regionId }, body: { year, includeChildren, limit, offset, kindId }, caller }: {
    params: z.output<typeof regionIdParamSchema>;
    body: z.output<typeof pastRegionListBodySchema>;
    caller: Express.User;
  },
): Promise<PastRegionListResponse> {
  const { list, notYet } = await readRegionList({ regionId, includeChildren, limit, offset, caller, year, kindId });
  return { ...list, notYet };
}

/**
 * Get one level of a world view's tree counts as of a past year
 * POST /api/users/me/past-lists/region-counts
 */
export async function getPastRegionCounts(
  { body: { year, worldViewId, parentRegionId } }: { body: z.output<typeof pastRegionCountsBodySchema> },
): Promise<RegionExperienceCounts> {
  return readRegionCounts(worldViewId, parentRegionId, year);
}
