/**
 * The people a place's card names (#2144, #2651): whom or what it
 * commemorates or depicts, and who made it, each with the item and the
 * article the card links the name to.
 */

import { z } from 'zod/v4';
import { MAKER_ROLES } from '@tyr/shared/makers';

export const CommemoratedSubject = z.strictObject({
  qid: z.string().describe('The subject\'s Wikidata item.'),
  label: z.string(),
  article_url: z.string().nullable().describe('Its English Wikipedia article, or null where it has none.'),
  role: z.string().nullable().describe(
    'The form the work shows it in, without "as" (#2485): the Neptune Fountain shows the Rhine as `women`. Null where none is said.',
  ),
}).describe('One person or event a place commemorates (#2144), or a person or figure a work depicts (#2404, #2436).');
export type CommemoratedSubject = z.infer<typeof CommemoratedSubject>;

export const PlaceMaker = z.strictObject({
  qid: z.string().nullable().describe('The maker\'s Wikidata item; null for a maker a curator named by hand.'),
  label: z.string(),
  role: z.enum(MAKER_ROLES).describe('The part they played (`@tyr/shared/makers`): made it, designed it, engineered it, or cast this copy.'),
  article_url: z.string().nullable().describe(
    'The maker\'s English Wikipedia article, which the card links the name to (#2712): Gian Lorenzo Bernini\'s on Saint Peter\'s'
    + ' Square. Null for a maker with no item, or whose item has no English article.',
  ),
}).describe('One person or firm who made a place, in the role they had (#2651).');
export type PlaceMaker = z.infer<typeof PlaceMaker>;
