/**
 * One of the places a site is made of (#1342), as a curator's map draws it
 * around the question: the component-items card's and the rough-point cards'
 * site (`site_points`), and the near-places card's wholes (`MergeGroup.wholes`,
 * #3264). Its own module, since both the review queue's item and the
 * near-places group read it.
 */

import { z } from 'zod/v4';
import { ImageCredit } from './experiences.js';

export const SitePoint = z.strictObject({
  placeId: z.number().int().describe('The place: the site itself, or one of its parts.'),
  name: z.string().nullable().describe('What a reader calls it; null on a part named for its site with its reference, which is labelled by the reference.'),
  ref: z.string().nullable().describe("The component's reference in the source's list."),
  latitude: z.number().nullable().describe("The place's pin."),
  longitude: z.number().nullable(),
  imageUrl: z.string().nullable().describe("The component's own picture, where it has one."),
  imageCredit: ImageCredit.nullable(),
}).describe('One of the places a site is made of (#1342).');
export type SitePoint = z.infer<typeof SitePoint>;
