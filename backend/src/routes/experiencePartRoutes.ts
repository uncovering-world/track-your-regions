/**
 * A place's parts on the curator's card (#2118), mounted at /api/experiences
 * with the curation routes (ADR-0071): what a place's *Parts* and *Part of*
 * sections read, the places a curator may add, a curator's word that a place
 * is a part of a whole or is taken out of it, a list line moved to the
 * place it names (#2527), when a part joined the World Heritage List (#2662), and a curator's no to a place lying within another
 * (#2125), and what stands where a place stood (#3022), and a curator's answer to the series check, a group of places or
 * one place, and its take-back (#2126), and a part's Wikidata item named,
 * taken off or handed back to the run (#1944). In a module of its own because the curation routes'
 * file is at the size the development guide allows.
 */

import { defineRoute } from '../api/route.js';
import { GroupCertification, PartCandidates, PartLineMoved, PartListingCorrected, PartWordAnswered, PlaceParts } from '../api/responses/parts.js';
import { LiesWithinRefused, PartItemPreview, PartItemSet, PartItems, SuccessorAnswered } from '../api/responses/curation.js';
import { getSeriesCandidates } from '../controllers/experience/seriesAdditions.js';
import { SeriesCandidates, SeriesAnswerTakenBack, SeriesQuestionAnswered } from '../api/responses/seriesQuestion.js';
import { refuseLiesWithinAnswer } from '../controllers/experience/liesWithinController.js';
import { sayReplacedBy, takeReplacedByOff } from '../controllers/experience/successorController.js';
import { setGroupCertification, answerSeriesQuestionRoute, takeBackSeriesAnswer } from '../controllers/experience/seriesAnswers.js';
import {
  addPart, correctPartListing, findPartCandidates, getPartItems, listPlaceParts, previewPartItem, releasePartItem, replacePartPlace, setPartItem,
  takeOutPart,
} from '../controllers/experience/index.js';
import { authenticatedLimiter } from '../middleware/rateLimiter.js';
import { componentRecordParamsSchema, idParamSchema, liesWithinParamsSchema, successorParamsSchema } from '../types/index.js';
import {
  certificationBodySchema, partItemBodySchema, partItemPreviewQuerySchema, partItemReleaseBodySchema,
  partCandidatesQuerySchema, partListingBodySchema, partWordBodySchema, replacePartBodySchema, seriesAnswerBodySchema, seriesTakeBackBodySchema, takeOutPartBodySchema,
} from '../types/partSchemas.js';

export const experiencePartRoutes = [
  defineRoute({
    method: 'post', path: '/:id/parts/certification', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Certify the current group members for visitor progress or withdraw certification',
    params: idParamSchema,
    body: certificationBodySchema,
    response: GroupCertification,
    handler: setGroupCertification,
  }),
  // What a place's card shows of its parts and wholes, and the places a curator
  // may add (#2118): reads, in the scope of the place.
  defineRoute({
    method: 'get', path: '/:id/parts', access: 'curator', cache: 'no-store',
    summary: 'List a place\'s parts and the wholes it is a part of, with whose word makes each one',
    params: idParamSchema,
    response: PlaceParts,
    handler: listPlaceParts,
  }),
  defineRoute({
    method: 'get', path: '/:id/part-candidates', access: 'curator', cache: 'no-store',
    summary: 'Find places to add as a part of a place, or wholes to add it to, nearest first',
    params: idParamSchema,
    query: partCandidatesQuerySchema,
    response: PartCandidates,
    handler: findPartCandidates,
  }),
  // A curator's word that a place is a part of a whole, or taken out of it
  // (#2118), from either place's dialog: a record in the whole and a log row on
  // each place in one transaction under both places' locks, limited as the
  // kind's add is.
  defineRoute({
    method: 'post', path: '/:id/parts', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Make a place a part of this place, or put back a part kept out; take it out with parts/take-out',
    params: idParamSchema,
    body: partWordBodySchema,
    response: PartWordAnswered,
    handler: addPart,
  }),
  defineRoute({
    method: 'post', path: '/:id/parts/take-out', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Take a place out of this place\'s parts; one a source still names is kept out until put back',
    params: idParamSchema,
    body: takeOutPartBodySchema,
    response: PartWordAnswered,
    handler: takeOutPart,
  }),
  // A list line moved from the place that holds it to the place it names, in
  // one act (#2527): the line's record and points and a log row on each of the
  // three places in one transaction under their locks.
  defineRoute({
    method: 'post', path: '/:id/parts/replace', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Move a list line of this place from the part that holds it to the place it names; moving it back undoes it',
    params: idParamSchema,
    body: replacePartBodySchema,
    response: PartLineMoved,
    handler: replacePartPlace,
  }),
  // When a part of a serial site joined the World Heritage List, and when a
  // former one left it (#2662): the line's record and a log row on each place,
  // under both places' locks.
  defineRoute({
    method: 'put', path: '/:id/parts/listing', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Correct when a part of a serial site joined the World Heritage List, or when a former one left it',
    params: idParamSchema,
    body: partListingBodySchema,
    response: PartListingCorrected,
    handler: correctPartListing,
  }),
  // A curator's no to a place lying within another (#2125): the pair is two
  // places on that question, taken back from the history as any two places is.
  defineRoute({
    method: 'post', path: '/:id/lies-within/:outerId/refuse', access: 'curator', cache: 'no-store',
    limiter: authenticatedLimiter,
    summary: 'Say a place does not lie within another, which keeps the pair from being derived again',
    params: liesWithinParamsSchema,
    response: LiesWithinRefused,
    handler: refuseLiesWithinAnswer,
  }),
  // What stands where a place stood (#3022): a curator's word on both cards, and its removal.
  defineRoute({
    method: 'post', path: '/:id/replaced-by/:successorId', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Say which place stands where this one stood',
    params: successorParamsSchema,
    response: SuccessorAnswered,
    handler: sayReplacedBy,
  }),
  defineRoute({
    method: 'delete', path: '/:id/replaced-by/:successorId', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Take off the word that another place stands where this one stood',
    params: successorParamsSchema,
    response: SuccessorAnswered,
    handler: takeReplacedByOff,
  }),
  defineRoute({
    method: 'get', path: '/:id/series-question/candidates', access: 'curator', cache: 'no-store',
    summary: 'Review all Wikidata parts of a proposed group before adding places',
    params: idParamSchema,
    response: SeriesCandidates,
    handler: getSeriesCandidates,
  }),
  // A curator's answer to the series check (#2126), from its review card: a
  // group of places pins the shape none and writes a curator's record in the
  // whole for each place ticked, under the locks of the place and every member;
  // one place is the answer alone. The take-back, from the history, restores
  // both and asks the question again.
  defineRoute({
    method: 'post', path: '/:id/series-question', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Answer whether a place is a group of places, naming its parts among those Wikidata names, or one place',
    params: idParamSchema,
    body: seriesAnswerBodySchema,
    response: SeriesQuestionAnswered,
    handler: answerSeriesQuestionRoute,
  }),
  defineRoute({
    method: 'post', path: '/:id/series-question/take-back', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Take back the answer to whether a place is a group of places, which asks the question again',
    params: idParamSchema,
    body: seriesTakeBackBodySchema,
    response: SeriesAnswerTakenBack,
    handler: takeBackSeriesAnswer,
  }),
  // A part's item corrected on the part's own card (#1944): any item, or none,
  // as the curator's choice no run overrides, with what the item gives the
  // part; or handed back to the run. Under the place the record answers under.
  defineRoute({
    method: 'get', path: '/:id/part-items', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: "A part's records in its sites, each with its Wikidata item and whether a curator chose it",
    params: idParamSchema,
    response: PartItems,
    handler: getPartItems,
  }),
  defineRoute({
    method: 'get', path: '/:id/part-items/:recordId/preview', access: 'curator', cache: 'no-store',
    limiter: authenticatedLimiter,
    summary: 'What a Wikidata item would give a part: its label, subtitle, picture with its credit, article and distance',
    params: componentRecordParamsSchema,
    query: partItemPreviewQuerySchema,
    response: PartItemPreview,
    handler: previewPartItem,
  }),
  defineRoute({
    method: 'post', path: '/:id/part-items/:recordId', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: "Name a part's Wikidata item, or take it off, as the curator's choice",
    params: componentRecordParamsSchema,
    body: partItemBodySchema,
    response: PartItemSet,
    handler: setPartItem,
  }),
  defineRoute({
    method: 'post', path: '/:id/part-items/:recordId/release', access: 'curator', cache: 'no-store',
    limiter: authenticatedLimiter,
    summary: "Hand a part's Wikidata item back to the run",
    params: componentRecordParamsSchema,
    body: partItemReleaseBodySchema,
    response: PartItemSet,
    handler: releasePartItem,
  }),
];
