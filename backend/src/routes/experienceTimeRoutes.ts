/**
 * A place's time, read and answered from the curate dialog and the review
 * page (#2649, ADR-0217), mounted at /api/experiences with the curation
 * routes (ADR-0071): whether it still stands, a list of its dates a run held
 * back, a closure or a season OpenStreetMap proposes, the closures and
 * seasons a curator confirmed, the sites the place stood at before (#2893), its
 * uses (#3133), and its dated facts, corrected through one route whatever the
 * fact (#3353, ADR-0302). Every write is limited as the curator's other writes are.
 */

import { defineRoute } from '../api/route.js';
import { ExperienceStandingResult } from '../api/responses/curation.js';
import { ClosuresChanged, PlaceClosuresAndSeasons, PlaceDatedFacts, PlacePastPositions, PlaceStanding, PlaceUses } from '../api/responses/periods.js';
import { HeldPeriodAnswered, TimeProposalAnswered } from '../api/responses/reviewQueue.js';
import { getExperienceStanding, setExperienceStanding } from '../controllers/experience/standingController.js';
import { answerHeldPeriod } from '../controllers/experience/heldPeriods.js';
import { answerTimeProposalRoute } from '../controllers/experience/timeProposals.js';
import { changePlaceClosure, changePlaceSeason, getPlaceClosures } from '../controllers/experience/closuresController.js';
import { changePlacePastPosition, getPlacePastPositions } from '../controllers/experience/pastPositionsController.js';
import { changeDatedFact, getDatedFacts } from '../controllers/experience/datedFactsController.js';
import { changePlaceUse, getPlaceUses } from '../controllers/experience/usesController.js';
import { authenticatedLimiter } from '../middleware/rateLimiter.js';
import {
  closureChangeBodySchema, datedFactChangeBodySchema, heldPeriodAnswerBodySchema, idParamSchema, pastPositionChangeBodySchema,
  placeStandingBodySchema, seasonChangeBodySchema, timeProposalAnswerBodySchema, useChangeBodySchema,
} from '../types/index.js';

export const experienceTimeRoutes = [
  defineRoute({
    method: 'get', path: '/:id/standing', access: 'curator', cache: 'no-store',
    summary: "A place's standing periods, whose view they are and the item that source knows it by, for the curate dialog",
    params: idParamSchema,
    response: PlaceStanding,
    handler: getExperienceStanding,
  }),
  defineRoute({
    method: 'post', path: '/:id/standing', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Record whether a place still stands, and when and how it ended, or take that back; or when it became what a kind offers it as',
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
    summary: "End one of a place's closures, or correct its reason and end",
    params: idParamSchema,
    body: closureChangeBodySchema,
    response: ClosuresChanged,
    handler: changePlaceClosure,
  }),
  defineRoute({
    method: 'post', path: '/:id/seasons', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: "Correct the months of one of a place's seasons, or remove it",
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
    summary: 'Add a period of a dated fact of a place, date or end one, or take one off: its ruins, its spans not in worship',
    params: idParamSchema,
    body: datedFactChangeBodySchema,
    response: ClosuresChanged,
    handler: changeDatedFact,
  }),
  defineRoute({
    method: 'get', path: '/:id/uses', access: 'curator', cache: 'no-store',
    summary: "What a place was used as, whose word that is, and what a use may be named, for the curate dialog",
    params: idParamSchema,
    response: PlaceUses,
    handler: getPlaceUses,
  }),
  defineRoute({
    method: 'post', path: '/:id/uses', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: "Add one of a place's uses, date or rename one, or take one off",
    params: idParamSchema,
    body: useChangeBodySchema,
    response: ClosuresChanged,
    handler: changePlaceUse,
  }),
];
