/**
 * What a curator may say of a famous person's portrait (ADR-0316), for
 * `PUT /api/experiences/:id/people/:item/portrait`.
 */

import { z } from 'zod/v4';
import { commonsPictureAt } from '@tyr/shared/pictures';
import { COLUMN_WIDTHS } from '../db/schema.generated.js';
import { rowIdSchema } from './rowId.js';

/** One person of one place: the place a curator is acting from, and the person's Wikidata item. */
export const personPortraitParamsSchema = z.object({
  id: rowIdSchema,
  item: z.string().max(COLUMN_WIDTHS.person_portraits.item).regex(/^Q[1-9]\d*$/, 'A person is named by their Wikidata item'),
});

/**
 * A picture, none, or Wikidata's again. The picture is a file on Wikimedia
 * Commons, named by its own address or its page's and kept as the catalogue
 * spells one (`commonsPictureAt`). A picture we host is none: a portrait
 * stands in a row that only ever holds a Commons file (ADR-0313).
 */
export const personPortraitBodySchema = z.discriminatedUnion('show', [
  z.strictObject({
    show: z.literal('picture'),
    imageUrl: z.string().max(2000)
      .refine(address => commonsPictureAt(address) !== null, 'A portrait must be a picture on Wikimedia Commons')
      .transform(address => commonsPictureAt(address)!).pipe(z.string()),
  }),
  z.strictObject({ show: z.literal('none') }),
  z.strictObject({ show: z.literal('wikidata') }),
]);
