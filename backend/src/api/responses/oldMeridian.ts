import { z } from 'zod/v4';

/** What the World Heritage list gives a place whose longitude it counts from an old national meridian (ADR-0360). */
export const OldMeridian = z.strictObject({
  meridian: z.string().describe('The meridian the source counts the longitude from, such as `Madrid`.'),
  longitude: z.number().describe('The longitude as the source gives it.'),
}).describe(
  'Set where the World Heritage list counts the longitude from an old national meridian and the pin stands where the'
  + ' run reads it from Greenwich (ADR-0360). Absent elsewhere, and where a curator has placed the pin.',
);
