/**
 * What a place's card says of the place it replaced, or that replaced it
 * (#3022), with the two pieces it shares with the rest of a place's answer: a
 * region a link is built from, and a day to its precision. In a module of its
 * own because `experiences.ts` is at the size the development guide allows.
 *
 * Imports are held to the list in the header of `curation.ts` beside this
 * file, which also says why.
 */

import { z } from 'zod/v4';
import { DATE_SPANS } from '@tyr/shared/lifetime';

export const ExperienceRegionRef = z.strictObject({
  id: z.number().int(),
  name: z.string(),
  world_view_id: z.number().int(),
  world_view_name: z.string(),
}).describe('A region an object can be opened at, in a world view the caller may see.');
export type ExperienceRegionRef = z.infer<typeof ExperienceRegionRef>;

/** The day an end falls on, to its precision: a place's or a listing's (`@tyr/shared/lifetime`). */
export const EndDay = z.strictObject({
  year: z.number().int().describe('A year before the common era is negative.'),
  month: z.number().int().nullable(),
  day: z.number().int().nullable(),
  span: z.enum(DATE_SPANS).nullable().describe('A decade, century or millennium stated by one of its years.'),
  circa: z.boolean(),
});

/** A place this one replaced, or that replaced it: when it stood, and what a link to it needs. */
export const ReplacementPlace = z.strictObject({
  id: z.number().int(),
  name: z.string(),
  from: EndDay.nullable().describe('When it first stood, null where that is not known.'),
  until: EndDay.nullable().describe('When it last stopped standing, null where it stands or the day is not known.'),
  kind_id: z.number().int().nullable().describe('The kind it is shown under, null where it is shown under none.'),
  regions: z.array(ExperienceRegionRef).describe('The regions a link to it is built from (ADR-0042).'),
  may_remove: z.boolean().describe(
    'Whether the caller may take the word off (DELETE /api/experiences/{id}/replaced-by/{successorId}): a curator whose scope'
    + ' reaches both places, or an admin. False for everyone else.',
  ),
});

/** A place Wikidata says stands where another stood, for a curator to confirm, with the statement read. */
export const SuccessorProposal = ReplacementPlace.omit({ may_remove: true }).extend({
  property: z.enum(['P167', 'P1398']).describe('*Structure replaced by*, on the gone place\'s item, or *structure replaces*, on its successor\'s.'),
  item: z.string().describe('The Wikidata item the statement is on.'),
});
export type SuccessorProposal = z.infer<typeof SuccessorProposal>;
