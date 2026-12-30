/** What the read of a region's works accepts (`regionWorksController.ts`). */

import { z } from 'zod/v4';
import { parseBbox } from '../db/bboxEnvelopes.js';
import { searchText } from './index.js';
import { BBOX_PATTERN } from './queryPatterns.js';
import { rowIdSchema } from './rowId.js';

export const regionWorksQuerySchema = z.object({
  venueId: rowIdSchema.optional().describe('One place\'s works; every place\'s where absent.'),
  search: searchText(0, 100).transform(words => words.trim()).optional()
    .describe('Words of the title or of a maker\'s name, accents and case aside.'),
  bbox: z.string().max(100)
    .refine(value => parseBbox(value) !== null, { message: 'bbox must be four numbers: west,south,east,north' })
    .meta({ pattern: BBOX_PATTERN.source })
    .optional()
    .describe('Only the works of places in this view, `west,south,east,north`, at `zoom`; the whole region\'s where absent.'),
  zoom: z.coerce.number().min(0).max(24).multipleOf(0.25).default(0)
    .describe('The zoom of that view, in quarters: a place that stands on its outline is asked by its dot until the zoom it is drawn from.'),
  limit: z.coerce.number().int().min(1).max(200).default(60),
  offset: z.coerce.number().int().min(0).default(0),
});
