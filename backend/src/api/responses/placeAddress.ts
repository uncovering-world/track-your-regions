/**
 * A place's address, as a list's row and the place's own read send it
 * (ADR-0312).
 */

import { z } from 'zod/v4';

export const PlaceAddress = z.strictObject({
  text: z.string().describe(
    'The address as it is written there, one line with no town and no country: `Palais Wilczek, Herrengasse 5`, `53 Mortimer Street`,'
    + ' `Галерная улица 53`.',
  ),
  text_en: z.string().optional().describe(
    'The same in English, which a reader is shown first: `Elene Akhvlediani Street 39`. Absent where the source has no English name for it.',
  ),
  from_map: z.literal(true).optional().describe(
    'Only on an address read from OpenStreetMap: the surface that shows it says "© OpenStreetMap contributors" (ADR-0059).',
  ),
}).describe('Where a place is, as a person says it (ADR-0312).');

export const AddressTyped = z.literal(true).describe(
  'Only where a curator typed the address or took it away (ADR-0312): it is shown as they typed it, and no run changes it.',
);
export type PlaceAddress = z.infer<typeof PlaceAddress>;
