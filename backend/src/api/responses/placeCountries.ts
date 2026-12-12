/**
 * A place's countries as its curate dialog reads them (#2135, mock M2):
 * `controllers/experience/placeCountries.ts`. What they are made of is the
 * border card's (`borderQuestion.ts`): a country of the registry, a leaf with
 * its country, what each source names, and the countries it may be set to.
 */

import { z } from 'zod/v4';
import { BorderQuestion } from './borderQuestion.js';

const { pin, now, sources, choices } = BorderQuestion.shape;
const Country = choices.element.shape.country;

export const PlaceCountries = z.strictObject({
  worldViewId: z.number().int().nullable()
    .describe('The base-layer world view whose leaves it names; null where there is none.'),
  ground: z.enum(['pin', 'outline', 'line', 'parts', 'none'])
    .describe('What places it: its pin alone, its outline, its line, its parts, or nothing (no pin).'),
  countries: z.array(Country).describe('The countries it is in now, in name order.'),
  pin,
  now,
  sources,
  choices: choices.describe('The countries a curator may set it to, by name; empty unless its pin alone places it.'),
  largest: pin.describe('For an outline or a line: the leaf of the country holding the most of it that holds the most.'),
  disputed: z.boolean().describe('Two of the countries offered meet on a line two points of view dispute.'),
  stated: z.boolean().describe('A curator stated its countries, and the statement stands.'),
}).describe("A place's countries, what placed it in them, and what a curator may set them to (#2135).");
export type PlaceCountries = z.infer<typeof PlaceCountries>;
