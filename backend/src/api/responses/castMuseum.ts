/** The museum a cast stands at, for the curator who adds it to the catalogue (#2870). */

import { z } from 'zod/v4';

export const CastMuseum = z.strictObject({
  museum: z.strictObject({
    item: z.string().describe('Its Wikidata item: "Q1752085", the Norton Simon Museum.'),
    name: z.string(),
    latitude: z.number().nullable(),
    longitude: z.number().nullable(),
    known: z.boolean().describe('The catalogue holds it already, shown to visitors or not, so it cannot be added again.'),
  }).nullable().describe('Null where Wikidata places the cast at no museum.'),
  region: z.strictObject({ id: z.number().int(), name: z.string() }).nullable()
    .describe('The smallest region of the world view that the cast stands in, where the museum goes; null where it stands in none.'),
  kinds: z.array(z.number().int()).describe('The kinds the museum can be filed under, Art Museums first.'),
}).describe('The museum a cast of a work stands at, as Wikidata says, for the form that adds it (ADR-0355).');
export type CastMuseum = z.infer<typeof CastMuseum>;
