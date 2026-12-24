/**
 * A place's time, read and answered from the curate dialog and the review
 * page (#2649, ADR-0217), mounted at /api/experiences with the curation
 * routes (ADR-0071): a missing place recorded as gone, a list of its dates a run held
 * back, a closure or a season OpenStreetMap proposes, the closures and
 * seasons a curator confirmed, the sites the place stood at before (#2893),
 * and its dated facts, corrected through one route whatever the fact (#3353,
 * ADR-0302). Every write is limited as the curator's other writes are.
 */

import { defineRoute } from '../api/route.js';
import { ExperienceStandingResult } from '../api/responses/curation.js';
import { ClosuresChanged, PlaceClosuresAndSeasons, PlaceDatedFacts, PlacePastPositions } from '../api/responses/periods.js';
import { HeldPeriodAnswered, TimeProposalAnswered } from '../api/responses/reviewQueue.js';
import { setExperienceStanding } from '../controllers/experience/standingController.js';
import { answerHeldPeriod } from '../controllers/experience/heldPeriods.js';
import { answerTimeProposalRoute } from '../controllers/experience/timeProposals.js';
import { changePlaceClosure, changePlaceSeason, getPlaceClosures } from '../controllers/experience/closuresController.js';
import { changePlacePastPosition, getPlacePastPositions } from '../controllers/experience/pastPositionsController.js';
import { changeDatedFact, getDatedFacts } from '../controllers/experience/datedFactsController.js';
import { authenticatedLimiter } from '../middleware/rateLimiter.js';
import {
  closureChangeBodySchema, datedFactChangeBodySchema, heldPeriodAnswerBodySchema, idParamSchema, pastPositionChangeBodySchema,
  placeStandingBodySchema, seasonChangeBodySchema, timeProposalAnswerBodySchema,
} from '../types/index.js';

export const experienceTimeRoutes = [
  defineRoute({
    method: 'post', path: '/:id/standing', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Record a place its source stopped listing as gone, on a day not known',
    params: idParamSchema,
    body: placeStandingBodySchema,
    response: ExperienceStandingResult,
    handler: setExperienceStanding,
  }),
  defineRoute({
    method: 'post', path: '/:id/held-periods', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: "Answer a list of a place's dates a run held back: take the source's, with another day or word, or keep what readers see",
    params: idParamSchema,
    body: heldPeriodAnswerBodySchema,
    response: HeldPeriodAnswered,
    handler: answerHeldPeriod,
  }),
  defineRoute({
    method: 'post', path: '/:id/time-proposals', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: "Answer a closure or a season OpenStreetMap's opening hours propose: confirm it, completed, or refuse it",
    params: idParamSchema,
    body: timeProposalAnswerBodySchema,
    response: TimeProposalAnswered,
    handler: answerTimeProposalRoute,
  }),
  defineRoute({
    method: 'get', path: '/:id/closures', access: 'curator', cache: 'no-store',
    summary: "A place's closures and seasons, where each was read and who confirmed it, for the curate dialog",
    params: idParamSchema,
    response: PlaceClosuresAndSeasons,
    handler: getPlaceClosures,
  }),
  defineRoute({
    method: 'post', path: '/:id/closures', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: "Add a closure of a place or of a named part of it, end one, or correct it",
    params: idParamSchema,
    body: closureChangeBodySchema,
    response: ClosuresChanged,
    handler: changePlaceClosure,
  }),
  defineRoute({
    method: 'post', path: '/:id/seasons', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: "Add a season of a place or of a named part of it, correct one, or remove it",
    params: idParamSchema,
    body: seasonChangeBodySchema,
    response: ClosuresChanged,
    handler: changePlaceSeason,
  }),
  defineRoute({
    method: 'get', path: '/:id/past-positions', access: 'curator', cache: 'no-store',
    summary: "The sites a place stood at before, where each lies and whose word it is, for the curate dialog",
    params: idParamSchema,
    response: PlacePastPositions,
    handler: getPlacePastPositions,
  }),
  defineRoute({
    method: 'post', path: '/:id/past-positions', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Add a site a place stood at before, with its days, or take one off',
    params: idParamSchema,
    body: pastPositionChangeBodySchema,
    response: ClosuresChanged,
    handler: changePlacePastPosition,
  }),
  defineRoute({
    method: 'get', path: '/:id/dated-facts', access: 'curator', cache: 'no-store',
    summary: "The dated facts of a place a curator corrects, whose word each is and what may be added, for the curate dialog",
    params: idParamSchema,
    response: PlaceDatedFacts,
    handler: getDatedFacts,
  }),
  defineRoute({
    method: 'post', path: '/:id/dated-facts', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Add a period of a dated fact of a place, date or end one, or take one off: its ruins, its spans not in worship, its uses, its founding, its start in a kind, its stays on the Danger List, its standing',
    params: idParamSchema,
    body: datedFactChangeBodySchema,
    response: ClosuresChanged,
    handler: changeDatedFact,
  }),
];
