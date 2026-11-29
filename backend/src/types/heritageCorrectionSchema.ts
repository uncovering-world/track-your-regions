/**
 * A curator's correction of a World Heritage Site's facts from the place's
 * card (#2648): its criteria, its area and its stays on the List of World
 * Heritage in Danger, each sent only where the curator changed it, and why,
 * from the reasons the correction offers (`HERITAGE_CORRECTION_REASON_CODES`).
 *
 * The facts are the List's, so a value the List cannot hold is refused here:
 * an area of 0 or less (the Struve Geodetic Arc's 0.0 in UNESCO's dataset is
 * no area), a stay that ends before it begins or begins on a day still ahead,
 * a stay before the Convention of 1972 that made the List, and two stays left
 * open. Two stays that overlap are refused by the schema's own hold
 * (`danger_periods_hold`), which the handler answers.
 */

import { z } from 'zod/v4';
import { HERITAGE_CORRECTION_REASON_CODES } from '@tyr/shared/curationLog';
import { FIRST_LIST_YEAR, HERITAGE_CRITERIA } from '@tyr/shared/heritage';
import { isValidPlaceDate, latestDayOnEarth, periodOf } from '@tyr/shared/lifetime';
import { openRegionSchema } from './curatorActSchemas.js';

const asDate = (day: { year: number; month: number | null; day: number | null }) => ({ ...day, span: null, circa: false });

const stayDay = z.strictObject({
  year: z.number().int().min(FIRST_LIST_YEAR).max(9999),
  month: z.number().int().min(1).max(12).nullable(),
  day: z.number().int().min(1).max(31).nullable(),
}).refine((day) => isValidPlaceDate(asDate(day), latestDayOnEarth(new Date()).year)
    && periodOf(asDate(day)).first <= periodOf(asDate(latestDayOnEarth(new Date()))).first, {
  message: 'A stay is dated by a day that exists and is not still ahead',
});

const stay = z.strictObject({
  from: stayDay.nullable().describe('When the stay began; null where that is not known.'),
  ended: z.boolean().describe('Whether the site has left the Danger List since; false for the stay it is on today.'),
  until: stayDay.nullable().describe('When it left; null on the open stay, and on one that ended on a day not known.'),
}).refine((period) => period.ended || period.until === null, {
  message: 'An open stay has no end', path: ['until'],
}).refine((period) => !period.from || !period.until || periodOf(asDate(period.until)).last >= periodOf(asDate(period.from)).first, {
  message: 'A stay ends on or after the day it began', path: ['until'],
});

export const heritageCorrectionBodySchema = z.strictObject({
  criteria: z.array(z.enum(HERITAGE_CRITERIA)).min(1).max(HERITAGE_CRITERIA.length).optional()
    .describe('The criteria the site is inscribed under, any order: ["(i)", "(ii)", "(iii)", "(vi)"].'),
  areaHa: z.number().positive().max(1_000_000_000).optional()
    .describe('The inscribed property\'s area in hectares, without its buffer zone; more than 0.'),
  stays: z.array(stay).max(30).optional()
    .describe('Every stay on the List of World Heritage in Danger, the whole list, any order.'),
  reasonCode: z.enum(HERITAGE_CORRECTION_REASON_CODES).describe('Why the facts differ from UNESCO\'s data, kept in the log entry.'),
  note: z.string().max(1000).optional().describe('The curator\'s words under "Other…", kept in the log entry.'),
  regionId: openRegionSchema,
}).refine((body) => body.criteria !== undefined || body.areaHa !== undefined || body.stays !== undefined, {
  message: 'Send the criteria, the area, the stays, or more than one',
}).refine((body) => (body.stays ?? []).filter((period) => !period.ended).length <= 1, {
  message: 'A site stands in one stay on the Danger List at a time', path: ['stays'],
});
export type HeritageCorrectionBody = z.output<typeof heritageCorrectionBodySchema>;
