/**
 * A curator's answer to a border place's countries (#2135, ADR-0251 decision
 * 6), mounted at /api/experiences with the curation routes (ADR-0071): from
 * the review card, and its take-back from the place's history. Both write
 * under the place's lock, in the scope of the place's regions.
 */

import { defineRoute } from '../api/route.js';
import { BorderCountriesAnswered, BorderCountriesTakenBack } from '../api/responses/borderQuestion.js';
import { answerBorderCountries, takeBackBorderCountries } from '../controllers/experience/borderAnswers.js';
import { authenticatedLimiter } from '../middleware/rateLimiter.js';
import { idParamSchema } from '../types/index.js';
import { borderCountriesBodySchema, borderCountriesTakeBackBodySchema } from '../types/countrySchemas.js';

export const experienceCountryRoutes = [
  defineRoute({
    method: 'post', path: '/:id/border-countries', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'State the countries a place on a border is in, and the region where a country has several near it',
    params: idParamSchema,
    body: borderCountriesBodySchema,
    response: BorderCountriesAnswered,
    handler: answerBorderCountries,
  }),
  defineRoute({
    method: 'post', path: '/:id/border-countries/take-back', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Take back the countries a curator stated for a place, which placement asks again',
    params: idParamSchema,
    body: borderCountriesTakeBackBodySchema,
    response: BorderCountriesTakenBack,
    handler: takeBackBorderCountries,
  }),
];
