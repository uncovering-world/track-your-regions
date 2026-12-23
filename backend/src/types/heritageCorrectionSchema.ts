/**
 * A curator's correction of a World Heritage Site's facts from the place's
 * card (#2648): its criteria and its area, each sent only where the curator
 * changed it, and why, from the reasons the correction offers
 * (`HERITAGE_CORRECTION_REASON_CODES`). Its stays on the Danger List are a
 * dated fact (`datedFactSchemas.ts`).
 *
 * The facts are the List's, so a value the List cannot hold is refused here:
 * an area of 0 or less (the Struve Geodetic Arc's 0.0 in UNESCO's dataset is
 * no area).
 */

import { z } from 'zod/v4';
import { HERITAGE_CORRECTION_REASON_CODES } from '@tyr/shared/curationLog';
import { HERITAGE_CRITERIA } from '@tyr/shared/heritage';
import { openRegionSchema } from './curatorActSchemas.js';

export const heritageCorrectionBodySchema = z.strictObject({
  criteria: z.array(z.enum(HERITAGE_CRITERIA)).min(1).max(HERITAGE_CRITERIA.length).optional()
    .describe('The criteria the site is inscribed under, any order: ["(i)", "(ii)", "(iii)", "(vi)"].'),
  areaHa: z.number().positive().max(1_000_000_000).optional()
    .describe('The inscribed property\'s area in hectares, without its buffer zone; more than 0.'),
  reasonCode: z.enum(HERITAGE_CORRECTION_REASON_CODES).describe('Why the facts differ from UNESCO\'s data, kept in the log entry.'),
  note: z.string().max(1000).optional().describe('The curator\'s words under "Other…", kept in the log entry.'),
  regionId: openRegionSchema,
}).refine((body) => body.criteria !== undefined || body.areaHa !== undefined, {
  message: 'Send the criteria, the area, or both',
});
export type HeritageCorrectionBody = z.output<typeof heritageCorrectionBodySchema>;
