/**
 * A place's periods as the curator's screens read them (#2649, ADR-0217):
 * one period, its two ends, and a place's standing with whose view it is.
 */

import { z } from 'zod/v4';
import { DATE_SPANS, PLACE_ENDINGS } from '@tyr/shared/lifetime';

/** One end of a period as a source or a curator states it (`db/placePeriodsWriter.ts`). */
export const PeriodDate = z.strictObject({
  year: z.number().int().describe('A year before the common era is negative.'),
  month: z.number().int().nullable(),
  day: z.number().int().nullable(),
  span: z.enum(DATE_SPANS).nullable().describe('A decade, century or millennium stated by one of its years.'),
  circa: z.boolean(),
  property: z.string().nullable().describe('The Wikidata property it was read from (`P576`), or null.'),
  statement: z.string().nullable().describe('The Wikidata statement it was read from, or null.'),
});
export type PeriodDate = z.infer<typeof PeriodDate>;

export const Period = z.strictObject({
  from: PeriodDate.nullable().describe('When it began; null where that is not known.'),
  ended: z.boolean(),
  until: PeriodDate.nullable().describe('When it ended; null on an open period and on one that ended on a day not known.'),
  ending: z.enum(PLACE_ENDINGS).nullable().describe('How the place stopped standing, on a standing period that ended.'),
});
export type Period = z.infer<typeof Period>;

export const PlaceStanding = z.strictObject({
  gone: z.boolean().describe('Whether the place is gone: it has standing periods and none is open.'),
  periods: z.array(Period).describe('Its standing periods for every kind, in time order.'),
  source: z.string().nullable().describe('The source whose view they are; null where none is held.'),
  item: z.string().nullable().describe('The Wikidata item that source knows the place by, where its ids are Wikidata\'s.'),
  byCurator: z.boolean().describe('Whether a curator set them, or decided the source\'s view.'),
}).describe("A place's standing as the curate dialog shows it (#2649).");
export type PlaceStanding = z.infer<typeof PlaceStanding>;
