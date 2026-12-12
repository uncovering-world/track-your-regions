/**
 * What a curator's statement of a place's countries sends (#2135, ADR-0251
 * decision 6), from its card or its curate dialog, and its take-back.
 */

import { z } from 'zod/v4';
import { COUNTRY_REASON_CODES } from '@tyr/shared/curationLog';
import { bodyRowIdSchema } from './rowId.js';

const countryIdSchema = z.number().int().positive().max(32767);

/**
 * The countries a place is in, among those it may be set to, and for a
 * country with several leaves near its pin the one it stands in: Tel Dan,
 * Israel, in HaZafon. "Not sure" sends nothing.
 */
export const borderCountriesBodySchema = z.object({
  countryIds: z.array(countryIdSchema).min(1).max(8)
    .refine(ids => new Set(ids).size === ids.length, 'A country is named once')
    .describe('The countries of the registry it is in, among those it may be set to.'),
  regionIds: z.array(bodyRowIdSchema).max(8).optional()
    .describe('For a country chosen with several leaves within 25 km of its pin: the leaf it stands in, one per country.'),
  reasonCode: z.enum(COUNTRY_REASON_CODES).describe('How the curator knows.'),
  note: z.string().max(1000).optional(),
});

/** The take-back of a curator's countries, from the history row of the answer it was offered on. */
export const borderCountriesTakeBackBodySchema = z.object({
  answerLogId: bodyRowIdSchema.describe('The `countries_answered` history row the take-back was offered on.'),
});
