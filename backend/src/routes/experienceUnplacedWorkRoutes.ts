/**
 * A curator's answer about a famous work no place is known to show, from its
 * review card, mounted at /api/experiences with the curation routes (ADR-0071).
 */

import { defineRoute } from '../api/route.js';
import { UnplacedWorkAnswered, WorkVenueCandidates } from '../api/responses/unplacedWork.js';
import { answerUnplacedWorkRoute, searchWorkVenues } from '../controllers/experience/unplacedWorkAnswers.js';
import { authenticatedLimiter, searchLimiter } from '../middleware/rateLimiter.js';
import { unplacedWorkAnswerSchema, unplacedWorkParamsSchema, workVenueQuerySchema } from '../types/partSchemas.js';

export const experienceUnplacedWorkRoutes = [
  // Up to two requests to Wikidata per search, asked as the curator types, so held to the search ceiling.
  defineRoute({
    method: 'get', path: '/review/unplaced-works/venues', access: 'curator', cache: 'no-store', limiter: searchLimiter,
    summary: 'Find the place that shows a famous work on Wikidata, by its name, id or link, and whether the catalogue holds it',
    query: workVenueQuerySchema,
    response: WorkVenueCandidates,
    handler: searchWorkVenues,
  }),
  // Where a famous work is shown (#1751, ADR-0345), by its Wikidata item: the
  // question is about no place, so the answer checks the caller's scope over
  // the source that asks, and only a curator of every region has it.
  defineRoute({
    method: 'post', path: '/review/unplaced-works/:item/answer', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Answer where a famous work no place is known to show can be seen, naming the place, or that it is nowhere to be seen or no single object',
    params: unplacedWorkParamsSchema,
    body: unplacedWorkAnswerSchema,
    response: UnplacedWorkAnswered,
    handler: answerUnplacedWorkRoute,
  }),
];
