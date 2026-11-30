/**
 * The figures a kind's rule weighed a membership by (#2650, #2179): the
 * place's Wikipedia editions, readers a year and marks, the bars of the run
 * that judged it, and the kind's median. Aqua Claudia, refused by Archaeology,
 * reads 24 editions and 45,185 readers against bars of 34 and 147,700; Turin
 * Cathedral, admitted to Places of worship, 33 and 89,050 against 16 and
 * 48,299, where half the kind's places have fewer than 9 and 11,076.
 *
 * Each exported schema is the type of the same name in the web's generated
 * client, and the handler's body is held to it by `respond()`.
 *
 * A module of this directory imports only `zod/v4`, the generated row types,
 * vocabulary constants, the schemas of the other modules here, and the pure
 * helpers beside `respond()` in `backend/src/api/`.
 */

import { z } from 'zod/v4';

const count = z.number().int().nonnegative();

export const AdmissionFigures = z.strictObject({
  place: z.strictObject({
    editions: count.nullable().describe('Wikipedia editions with an article on the place; null where none was read.'),
    readers: count.nullable().describe("Readers a year of the place's articles; null where no readership year was read."),
    guide: z.boolean().nullable().describe('Whether a Wikivoyage edition uses the place; null where no usage was read.'),
    atlas: z.boolean().nullable().describe('Whether Atlas Obscura lists it, where the rule read that; null otherwise.'),
    heritage: z.boolean().nullable().describe(
      'Whether the World Heritage List inscribes it, where the kind reads that as a mark; null otherwise.',
    ),
  }).describe("The place's own figures: what the rule read where its code carries them, else as last measured."),
  bars: z.strictObject({
    editions: z.number().nonnegative(),
    readers: z.number().nonnegative().nullable(),
    guidedReaders: z.number().nonnegative().nullable().describe('Readers a year, for a place a guide or a list names.'),
    year: z.string().nullable().describe('The readership year the readers\' bars were read on: "2025-11 to 2026-10".'),
  }).nullable().describe('The world tier\'s bars of the run that judged the membership; null where that run read no pool.'),
  median: z.strictObject({
    editions: z.number().nonnegative().nullable(),
    readers: z.number().nonnegative().nullable(),
    places: count.describe('The places the median is taken over: the kind\'s memberships readers are offered, measured.'),
  }).nullable().describe("The kind's median over the places readers are offered in it; null where none is measured."),
  item: z.string().nullable().describe('The Wikidata item the source knows the place by, where its ids are items.'),
  wikipediaUrl: z.string().nullable().describe("The place's English Wikipedia article, where it has one."),
}).describe('The figures a kind\'s rule weighed a membership by, against its bars and the kind\'s median (#2650).');
export type AdmissionFigures = z.infer<typeof AdmissionFigures>;
