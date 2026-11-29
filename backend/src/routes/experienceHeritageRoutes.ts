/**
 * What the List says of a World Heritage Site, read and corrected from the
 * place's card (#2648), mounted at /api/experiences with the curation routes
 * (ADR-0071). The correction writes the site's record and a log row in one
 * transaction, limited as the curator's other writes are.
 */

import { defineRoute } from '../api/route.js';
import { HeritageCorrected, PlaceHeritage } from '../api/responses/heritageCorrection.js';
import { correctPlaceHeritage, getPlaceHeritage } from '../controllers/experience/heritageCorrectionController.js';
import { authenticatedLimiter } from '../middleware/rateLimiter.js';
import { heritageCorrectionBodySchema } from '../types/heritageCorrectionSchema.js';
import { idParamSchema } from '../types/index.js';

export const experienceHeritageRoutes = [
  // One indexed read of the place's World Heritage record and its three tables.
  defineRoute({
    method: 'get', path: '/:id/heritage', access: 'curator', cache: 'no-store',
    summary: "What the List says of a World Heritage Site, and which facts a curator corrected, for the curator's card",
    params: idParamSchema,
    response: PlaceHeritage,
    handler: getPlaceHeritage,
  }),
  defineRoute({
    method: 'put', path: '/:id/heritage', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: "Correct a World Heritage Site's criteria, area or Danger List stays; a later run that reads otherwise asks",
    params: idParamSchema,
    body: heritageCorrectionBodySchema,
    response: HeritageCorrected,
    handler: correctPlaceHeritage,
  }),
];
