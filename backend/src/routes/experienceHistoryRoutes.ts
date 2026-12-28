/**
 * A place's curation history and the edits taken back from it (#958), mounted
 * at /api/experiences with the curation routes (ADR-0071).
 */

import { defineRoute } from '../api/route.js';
import { CurationLog, EditTakenBack } from '../api/responses/curation.js';
import { takeBackEdit } from '../controllers/experience/editTakeBackController.js';
import { getCurationLog } from '../controllers/experience/index.js';
import { authenticatedLimiter } from '../middleware/rateLimiter.js';
import { curationLogRowParamsSchema, idParamSchema } from '../types/index.js';

export const experienceHistoryRoutes = [
  // Get curation log for an experience
  defineRoute({
    method: 'get', path: '/:id/curation-log', access: 'curator', cache: 'no-store',
    summary: 'Get who curated an experience and how, limited to the regions the caller covers',
    params: idParamSchema,
    response: CurationLog,
    handler: getCurationLog,
  }),
  // The old values of one edit put back from its row (#958). Limited as the
  // edits it stands for: a restored coordinate is placed by its commit, and a
  // restored picture asks Commons for its credit (`docs/tech/rate-limiting.md` § 5).
  defineRoute({
    method: 'post', path: '/:id/curation-log/:logId/take-back', access: 'curator', cache: 'no-store',
    limiter: authenticatedLimiter,
    summary: "Put back the old values of one edit in an experience's history, or take off a work placed there, refused where it has changed since",
    params: curationLogRowParamsSchema,
    response: EditTakenBack,
    handler: takeBackEdit,
  }),
];
