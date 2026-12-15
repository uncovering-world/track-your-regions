/**
 * What stands behind the evidence a curator's screens show (#2520), mounted
 * at /api/experiences with the curation routes (ADR-0071): the Wikivoyage
 * articles behind a guide's yes, read from the local copy when a curator opens
 * them, and the first two sentences of each asked place's Wikipedia article a page of
 * review cards shows, and the figures an arrival's kind's rule weighed it by
 * (#2650).
 * Under `review/`, so `/:id/…` cannot take them.
 */

import { defineRoute } from '../api/route.js';
import { AdmissionFigures } from '../api/responses/admissionFigures.js';
import { ReviewArticleLeads } from '../api/responses/articleLeads.js';
import { GuideArticles } from '../api/responses/guideArticles.js';
import { KindRule } from '../api/responses/kindRule.js';
import {
  getAdmissionFigures, getGuideArticles, getKindRule, getReviewArticleLeads,
} from '../controllers/experience/index.js';
import { guideArticlesParamSchema } from '../types/guideArticlesSchema.js';
import { kindRuleParamSchema } from '../types/kindRuleSchema.js';
import { reviewQueueMapNamesQuerySchema } from '../types/index.js';

export const experienceEvidenceRoutes = [
  // One indexed read of a serving table, bounded by `MOST_GUIDE_ARTICLES`.
  defineRoute({
    method: 'get', path: '/review/guide-articles/:membershipId', access: 'curator', cache: 'no-store',
    summary: "The Wikivoyage articles that use the item a membership's source knows its place by, from the local copy",
    params: guideArticlesParamSchema,
    response: GuideArticles,
    handler: getGuideArticles,
  }),
  // The places named by the same bounded id list the map's short list asks with (#2501), within the
  // caller's scope; Wikipedia is asked only for leads not read in the last day.
  defineRoute({
    method: 'get', path: '/review/article-leads', access: 'curator', cache: 'no-store',
    summary: "The first two sentences of the English Wikipedia article of each asked place a page of review cards shows",
    query: reviewQueueMapNamesQuerySchema,
    response: ReviewArticleLeads,
    handler: getReviewArticleLeads,
  }),
  // One membership's row, its run's pool, the kind's best-known place by each world signal among its offered memberships,
  // and the best place within the radius by each surroundings test, as the run kept it (#2783).
  defineRoute({
    method: 'get', path: '/review/admission-figures/:membershipId', access: 'curator', cache: 'no-store',
    summary: "A kind's rule as tests on a membership, against the run's lines, the kind's best-known place and the best place nearby",
    params: guideArticlesParamSchema,
    response: AdmissionFigures,
    handler: getAdmissionFigures,
  }),
  defineRoute({
    method: 'get', path: '/review/kind-rule/:kindId', access: 'curator', cache: 'no-store',
    summary: "A kind's rule as its code and its last run state it: what it keeps out and the fame lines it admits by",
    params: kindRuleParamSchema,
    response: KindRule,
    handler: getKindRule,
  }),
];
