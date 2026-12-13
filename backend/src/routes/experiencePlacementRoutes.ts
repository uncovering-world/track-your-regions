/**
 * The answers about where a place is placed, mounted at /api/experiences with
 * the curation routes (ADR-0071): a hand placement an edit of a world view
 * moved (#2652, ADR-0219 decision 7), and which side of a border a point place
 * near one is on (#2999, ADR-0252). Each write is limited as the curator's
 * other writes are.
 */

import { defineRoute } from '../api/route.js';
import { HandPlacementAnswered } from '../api/responses/handPlacement.js';
import { BorderAnswered } from '../api/responses/borderAsk.js';
import { answerHandPlacement } from '../controllers/experience/handPlacements.js';
import { answerBorderAsk } from '../controllers/experience/borderAskAnswers.js';
import { authenticatedLimiter } from '../middleware/rateLimiter.js';
import { borderAnswerBodySchema, handPlacementAnswerBodySchema, idParamSchema } from '../types/index.js';

export const experiencePlacementRoutes = [
  defineRoute({
    method: 'post', path: '/:id/hand-placements', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Keep a hand placement whose region an edit changed, put it in a region offered, or leave it out of that world view',
    params: idParamSchema,
    body: handPlacementAnswerBodySchema,
    response: HandPlacementAnswered,
    handler: answerHandPlacement,
  }),
  defineRoute({
    method: 'post', path: '/:id/border-ask', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Answer which side of a border a point place near one is on: where its point is, its point moved, or the line drawn off',
    params: idParamSchema,
    body: borderAnswerBodySchema,
    response: BorderAnswered,
    handler: answerBorderAsk,
  }),
];
