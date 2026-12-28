/** What a row of a region's list is drawn with, and the read that gives it apart from the list (#3718, ADR-0342). */

import { z } from 'zod/v4';
import { ListedImageCredit } from './imageCredit.js';

export const PlaceLine = z.string().nullable().describe(
  'One line under the name that says what the place is, such as Wikidata\'s "museum in Saint Petersburg, Russia"'
  + ' (#1795). Null where no source gave one.',
);

export const PlaceCard = z.strictObject({
  id: z.number().int(),
  subtitle: PlaceLine,
  image_url: z.string().nullable(),
  image_credit: ListedImageCredit.nullable(),
}).describe("What a row of a region's list is drawn with, read apart from it (#3718): its line, its picture and the credit.");
export type PlaceCard = z.infer<typeof PlaceCard>;

export const PlaceCardsResponse = z.strictObject({
  cards: z.array(PlaceCard).describe('Those of the places asked for that a reader is offered, in no order.'),
});
export type PlaceCardsResponse = z.infer<typeof PlaceCardsResponse>;
