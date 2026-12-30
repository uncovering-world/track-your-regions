/** A curator adds a work to a place by hand (#3741), mounted at /api/experiences with the curation routes (ADR-0071). */

import { defineRoute } from '../api/route.js';
import { CastMuseum } from '../api/responses/castMuseum.js';
import { WorkAdded, WorkCandidates, WorkItemFacts } from '../api/responses/workAddition.js';
import { getCastMuseum } from '../controllers/experience/castMuseum.js';
import { addWork, getWorkItemFacts, searchWorksToAdd } from '../controllers/experience/workAddition.js';
import { authenticatedLimiter, searchLimiter } from '../middleware/rateLimiter.js';
import { idParamSchema } from '../types/index.js';
import { addWorkBodySchema, castMuseumQuerySchema, workItemFactsParamsSchema, workSearchQuerySchema } from '../types/workSchemas.js';

export const experienceWorkRoutes = [
  // One question to the Wikidata query service, on a curator's press.
  defineRoute({
    method: 'get', path: '/:id/cast-museum', access: 'curator', cache: 'no-store', limiter: searchLimiter,
    summary: 'Read which museum a cast of a work stands at, to add that museum from the cast',
    params: idParamSchema,
    query: castMuseumQuerySchema,
    scope: ({ query }) => ({ worldViewId: query.worldViewId }),
    response: CastMuseum,
    handler: getCastMuseum,
  }),
  // Wikidata is asked several times (its search, the items found, their classes) as the curator types, so held to the search ceiling.
  defineRoute({
    method: 'get', path: '/:id/works/search', access: 'curator', cache: 'no-store', limiter: searchLimiter,
    summary: 'Find a work to add to a place, in the catalogue and on Wikidata, by its name, id or link',
    params: idParamSchema,
    query: workSearchQuerySchema,
    response: WorkCandidates,
    handler: searchWorksToAdd,
  }),
  // Two requests to Wikidata and one to Commons.
  defineRoute({
    method: 'get', path: '/:id/works/items/:item', access: 'curator', cache: 'no-store', limiter: searchLimiter,
    summary: 'Read what Wikidata says of a work a curator is about to add to a place',
    params: workItemFactsParamsSchema,
    response: WorkItemFacts,
    handler: getWorkItemFacts,
  }),
  defineRoute({
    method: 'post', path: '/:id/works', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Add a work to a place: one the catalogue holds, one Wikidata knows, or one typed in',
    params: idParamSchema,
    body: addWorkBodySchema,
    response: WorkAdded,
    handler: addWork,
  }),
];
