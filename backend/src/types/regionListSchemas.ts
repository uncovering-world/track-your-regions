/**
 * What the reads of a region's list accept: the list itself, and what a crowded
 * city leaves out of it. The list as of a past year is a traveller's own read
 * (`pastLists.ts`).
 */

import { z } from 'zod/v4';
import { WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';
import { parseBbox } from '../db/bboxEnvelopes.js';
import { booleanStringSchema } from './booleanString.js';
import { BBOX_PATTERN } from './queryPatterns.js';
import { rowIdSchema } from './rowId.js';

export const experiencesByRegionQuerySchema = z.object({
  includeChildren: booleanStringSchema.default('true'),
  // One kind's places, its count and its section, or every kind's where absent.
  kindId: rowIdSchema.optional()
    .describe('One kind\'s places, their count and its section; every kind\'s where absent.'),
  bbox: z.string().max(100)
    .refine(value => parseBbox(value) !== null, { message: 'bbox must be four numbers: west,south,east,north' })
    .meta({ pattern: BBOX_PATTERN.source })
    .optional()
    .describe('The places with a pin in this view, `west,south,east,north`, and their count; the whole region\'s where absent.'),
  // The whole region, at most: neither surface that reads a region paginates,
  // so a ceiling below the largest region truncated the list instead of paging
  // it. The best known are taken first, so what a lower limit leaves out is
  // the least known.
  limit: z.coerce.number().int().min(1).max(WHOLE_REGION_LIMIT).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

export const regionTailQuerySchema = z.object({
  includeChildren: booleanStringSchema.default('true'),
  // One kind's tail, or every kind's where absent.
  kindId: rowIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(WHOLE_REGION_LIMIT).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});
