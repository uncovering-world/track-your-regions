/**
 * A curator's correction of a place's outline (#2471, ADR-0354), mounted at
 * /api/experiences with the curation routes: an object named and looked at
 * first, then kept; the outline taken off; the word handed back to the sources.
 */

import { defineRoute } from '../api/route.js';
import { OutlineAnswered, OutlinePreview } from '../api/responses/outlineCorrection.js';
import { correctOutline, handBackOutline, previewOutline } from '../controllers/experience/outlineController.js';
import { authenticatedLimiter, outlineReadLimiter } from '../middleware/rateLimiter.js';
import { idParamSchema } from '../types/index.js';
import { outlineBodySchema, outlinePreviewBodySchema } from '../types/outlineSchemas.js';

export const experienceOutlineRoutes = [
  // A POST, since the object's address goes in the body and not in a log of addresses; it writes nothing.
  defineRoute({
    method: 'post', path: '/:id/outline/preview', access: 'curator', cache: 'no-store', limiter: outlineReadLimiter,
    summary: 'Read the outline of an OpenStreetMap object or a Commons map file, to look at before a place takes it',
    params: idParamSchema,
    body: outlinePreviewBodySchema,
    response: OutlinePreview,
    handler: previewOutline,
  }),
  defineRoute({
    method: 'put', path: '/:id/outline', access: 'curator', cache: 'no-store', limiter: outlineReadLimiter,
    summary: "Replace a place's outline by a named object's, or remove it, as a curator's word no run undoes",
    params: idParamSchema,
    body: outlineBodySchema,
    response: OutlineAnswered,
    handler: correctOutline,
  }),
  defineRoute({
    method: 'delete', path: '/:id/outline', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: "Hand a place's outline back to its sources, which draw it again",
    params: idParamSchema,
    response: OutlineAnswered,
    handler: handBackOutline,
  }),
];
