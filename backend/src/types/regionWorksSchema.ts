/** What the read of a region's works accepts (`regionWorksController.ts`). */

import { z } from 'zod/v4';
import { searchText } from './index.js';
import { rowIdSchema } from './rowId.js';

export const regionWorksQuerySchema = z.object({
  venueId: rowIdSchema.optional().describe('One place\'s works; every place\'s where absent.'),
  search: searchText(0, 100).transform(words => words.trim()).optional()
    .describe('Words of the title or of a maker\'s name, accents and case aside.'),
  limit: z.coerce.number().int().min(1).max(200).default(60),
  offset: z.coerce.number().int().min(0).default(0),
});
