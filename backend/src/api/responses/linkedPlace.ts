/** A place another card links to, and the other casts of a museum's work, which are named by one (ADR-0355). */

import { z } from 'zod/v4';
import { ExperienceRegionRef } from './replacement.js';

export const LinkedPlace = z.strictObject({
  id: z.number().int(),
  name: z.string(),
  kind_id: z.number().int().nullable().describe('The kind the place is shown under, null where it is shown under none.'),
  regions: z.array(ExperienceRegionRef),
}).describe('A place another card names, with the regions a link to it is built from (ADR-0042).');
export type LinkedPlace = z.infer<typeof LinkedPlace>;

export const OtherCasts = z.strictObject({
  work: LinkedPlace,
  stands_at: z.array(z.string()).describe('Where the other casts stand: those with a pin first, then those at other museums, each by name.'),
}).describe('The work a museum\'s work is one cast of, and where the others stand (ADR-0355): The Burghers of Calais at the Musée Rodin.');
export type OtherCasts = z.infer<typeof OtherCasts>;
