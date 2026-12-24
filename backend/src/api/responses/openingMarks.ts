/**
 * A closure and a season as a list's row and a place's card carry them (#2649),
 * and those of a named part of the place, which its card alone says (#3378,
 * ADR-0321).
 *
 * Imports are held to the list in the header of `curation.ts` beside this
 * file, which also says why.
 */

import { z } from 'zod/v4';
import { CLOSURE_REASONS } from '@tyr/shared/lifetime';

export const ClosureMark = z.strictObject({
  until: z.strictObject({
    year: z.number().int(),
    month: z.number().int().nullable(),
    day: z.number().int().nullable(),
  }).nullable().describe(
    'Its last day, to the precision a curator confirmed: "Closed until 2027" on the Pergamon Museum, "Closed until'
    + ' December 2028" on Turku Cathedral. Null on a closure with no end known: "Closed for now".',
  ),
  why: z.enum(CLOSURE_REASONS).nullable().describe('Why it is closed, where a curator said: renovation, repair, safety.'),
}).describe(
  'A closure in force today (ADR-0217 decision 9, #2649): the place stays in every list and every count, greyed with'
  + ' this mark. One past its end is not sent.',
);
export type ClosureMark = z.infer<typeof ClosureMark>;

export const SeasonMark = z.strictObject({
  from_month: z.number().int().describe('The first month it is open, 1 to 12: May on Verla.'),
  until_month: z.number().int().describe('The last month it is open: September on Verla.'),
  shifts: z.boolean().describe('The months move from year to year, and the mark reads "Usually open from …".'),
}).describe('The months of every year a place can be visited (ADR-0217 decision 9, #2649).');
export type SeasonMark = z.infer<typeof SeasonMark>;

const PartName = z.string().describe('The part it holds for, in the words a curator gave it: "the inside of the pyramid".');

export const PartClosure = z.strictObject({ part: PartName, ...ClosureMark.shape }).describe(
  'A closure in force today of a named part of the place (#3378, ADR-0321). The place itself is open, and its card says'
  + ' so in a line of its own: "Closed: the inside of the pyramid".',
);
export type PartClosure = z.infer<typeof PartClosure>;

export const PartSeason = z.strictObject({ part: PartName, ...SeasonMark.shape }).describe(
  'The months of every year a named part of the place can be visited (#3378, ADR-0321): "Open from April to October: the palace".',
);
export type PartSeason = z.infer<typeof PartSeason>;
