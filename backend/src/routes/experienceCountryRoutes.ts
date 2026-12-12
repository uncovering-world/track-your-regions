/**
 * A place's countries (#2135, ADR-0251 decision 6), mounted at
 * /api/experiences with the curation routes (ADR-0071): what its curate
 * dialog reads, a curator's statement of them from that dialog or from the
 * review card, and its take-back from the place's history. The writes are
 * under the place's lock, and all three in the scope of the place's regions.
 */

import { defineRoute } from '../api/route.js';
import { BorderCountriesAnswered, BorderCountriesTakenBack } from '../api/responses/borderQuestion.js';
import { PlaceCountries } from '../api/responses/placeCountries.js';
import { answerBorderCountries, takeBackBorderCountries } from '../controllers/experience/borderAnswers.js';
import { getPlaceCountries } from '../controllers/experience/placeCountries.js';
import { authenticatedLimiter } from '../middleware/rateLimiter.js';
import { idParamSchema } from '../types/index.js';
import { borderCountriesBodySchema, borderCountriesTakeBackBodySchema } from '../types/countrySchemas.js';

export const experienceCountryRoutes = [
  defineRoute({
    method: 'get', path: '/:id/countries', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: "A place's countries, what placed it in them, and what a curator may set them to, for the curate dialog",
    params: idParamSchema,
    response: PlaceCountries,
    handler: getPlaceCountries,
  }),
  defineRoute({
    method: 'post', path: '/:id/border-countries', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'State the countries a place its pin alone places is in, and the region where a country has several near it',
    params: idParamSchema,
    body: borderCountriesBodySchema,
    response: BorderCountriesAnswered,
    handler: answerBorderCountries,
  }),
  defineRoute({
    method: 'post', path: '/:id/border-countries/take-back', access: 'curator', cache: 'no-store', limiter: authenticatedLimiter,
    summary: 'Take back the countries a curator stated for a place, which placement asks again where it asked',
    params: idParamSchema,
    body: borderCountriesTakeBackBodySchema,
    response: BorderCountriesTakenBack,
    handler: takeBackBorderCountries,
  }),
];
