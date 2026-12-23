/**
 * What the reads of a region as of a past year accept (#2653, ADR-0217
 * decision 6): the year, in the body of a POST, since the year a traveller
 * was somewhere is their own data and is never in an address, a log line or a
 * shared cache (`docs/security/SECURITY.md` § A traveller's own data).
 */

import { z } from 'zod/v4';
import { WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';
import { FIRST_VISIT_YEAR, isListYear } from '@tyr/shared/visits';
import { bodyRowIdSchema } from './rowId.js';

/**
 * The year a list is read as of: from 1900, the first a visit can be recorded
 * in (ADR-0225 decision 44), to this year. The message names no year, so a
 * refusal repeats nothing the traveller sent.
 */
const pastYearSchema = z.number().int().min(FIRST_VISIT_YEAR).refine(
  year => isListYear(year),
  { message: 'The year has to be from 1900 to this year' },
).describe('The year the catalogue is read as of, from 1900 to this year.');

export const pastRegionListBodySchema = z.object({
  year: pastYearSchema,
  includeChildren: z.boolean().default(true),
  kindId: bodyRowIdSchema.optional()
    .describe('One kind\'s places, their count and its sections; every kind\'s where absent.'),
  limit: z.number().int().min(1).max(WHOLE_REGION_LIMIT).default(100),
  offset: z.number().int().min(0).default(0),
});

export const pastRegionCountsBodySchema = z.object({
  year: pastYearSchema,
  worldViewId: bodyRowIdSchema,
  parentRegionId: bodyRowIdSchema.optional(),
});
