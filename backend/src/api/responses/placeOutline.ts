/** A place's outline as its card, the map and a curator's cards read it: whose it is, and what it was read from (ADR-0059, ADR-0354). */

import { z } from 'zod/v4';

const Licence = z.string().describe("The code of the licence the file states, 'CC-BY-SA-4.0': a key of OUTLINE_LICENCES (@tyr/shared/outlineCredits), or one with a + after it.");

export const CommonsCredit = z.strictObject({
  file: z.string().describe("The file's page, 'Data:Ayutthaya.map'."),
  licence: Licence,
}).describe('The map file of Wikimedia Commons an outline was taken from, which is its credit: the page names who drew it.');
export type CommonsCredit = z.infer<typeof CommonsCredit>;

export const ShownOutline = z.strictObject({
  origin: z.enum(['osm', 'commons']).describe("Whose it is: OpenStreetMap's, credited \"© OpenStreetMap contributors\", or a file's of Wikimedia Commons, credited by its page and licence."),
  objects: z.array(z.string()).describe("What it was read from: 'way/1155256213', or the one 'Data:Ayutthaya.map'."),
  licence: Licence.nullable().describe('The licence a Commons file states; null for OpenStreetMap\'s.'),
  by_curator: z.boolean().describe('Whether a curator named it, rather than a source.'),
}).describe('Where the outline a place shows comes from.');
export type ShownOutline = z.infer<typeof ShownOutline>;

export const OutlineFacts = z.strictObject({
  area_km2: z.number().nullable(),
  outline: ShownOutline.nullable().describe('Whose outline it is; null where the place shows none.'),
  outline_claimed: z.boolean().describe("Whether a curator removed or replaced the outline, so no source's is shown until it is handed back (ADR-0354)."),
}).describe('What a place says of its outline beside the shape itself.');
