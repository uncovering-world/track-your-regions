/**
 * What a region holds beside its list, mounted at /api/experiences with the
 * catalogue's other reads (ADR-0071): the places a crowded city crowds out of
 * the list, and the works its places show.
 */

import { defineRoute } from '../api/route.js';
import { RegionTailCountsResponse, RegionTailResponse } from '../api/responses/experiences.js';
import { RegionWorksResponse } from '../api/responses/regionWorks.js';
import { getRegionTail, getRegionTailCounts } from '../controllers/experience/experienceTailController.js';
import { getRegionWorks } from '../controllers/experience/regionWorksController.js';
import { groundsInViewLimiter, publicReadLimiter } from '../middleware/rateLimiter.js';
import { regionIdParamSchema, regionTailQuerySchema } from '../types/index.js';
import { regionGroundsQuerySchema } from '../types/regionGroundsSchema.js';
import { regionWorksQuerySchema } from '../types/regionWorksSchema.js';

export const experienceRegionRoutes = [
  // A region's tail: what a crowded city crowds out of its list (ADR-0172),
  // read on its own and ranked. `optional` as the list is.
  defineRoute({
    method: 'get', path: '/by-region/:regionId/tail', access: 'optional', cache: 'revalidate', limiter: publicReadLimiter,
    summary: 'List the places a crowded city crowds out of a region\'s list, the best known first',
    params: regionIdParamSchema,
    query: regionTailQuerySchema,
    scope: ({ params }) => ({ regionId: params.regionId }),
    response: RegionTailResponse,
    handler: getRegionTail,
  }),
  // The works a region's museums show, each once, whichever of them has it. Asked as the map moves, as the outlines in view are.
  defineRoute({
    method: 'get', path: '/by-region/:regionId/works', access: 'optional', cache: 'revalidate', limiter: groundsInViewLimiter,
    summary: 'List the works a region\'s places show, subregions included, the famous first and the best known of each',
    params: regionIdParamSchema,
    query: regionWorksQuerySchema,
    scope: ({ params }) => ({ regionId: params.regionId }),
    response: RegionWorksResponse,
    handler: getRegionWorks,
  }),
  // A small view-scoped read for folded tails: no place cards.
  defineRoute({
    method: 'get', path: '/by-region/:regionId/tail-counts', access: 'optional', cache: 'revalidate', limiter: groundsInViewLimiter,
    summary: 'Count shadowed places by kind and type within a map view, without loading their cards',
    params: regionIdParamSchema,
    query: regionGroundsQuerySchema,
    scope: ({ params }) => ({ regionId: params.regionId }),
    response: RegionTailCountsResponse,
    handler: getRegionTailCounts,
  }),
];
