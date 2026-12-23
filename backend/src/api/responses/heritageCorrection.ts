/**
 * What the List says of a World Heritage Site as the place's card shows it to
 * a curator, and what a curator's correction of it answers (#2648): the facts
 * the site's World Heritage record holds, and which of them a curator claimed,
 * so a later run that reads otherwise asks rather than overwrites.
 *
 * Each exported schema is the type of the same name in the web's generated
 * client, and the handler's body is held to it by `respond()`.
 *
 * A module of this directory imports only `zod/v4`, the generated row types,
 * vocabulary constants, the schemas of the other modules here, and the pure
 * helpers beside `respond()` in `backend/src/api/`.
 */

import { z } from 'zod/v4';
import { HERITAGE_FIELDS } from '@tyr/shared/heritage';
import { HeritageFacts } from './reviewQueue.js';

const CORRECTED_FIELDS = [HERITAGE_FIELDS.criteria, HERITAGE_FIELDS.area] as const;

export const HeritageRecord = z.strictObject({
  membership_id: z.number().int().describe("The place's World Heritage membership, which holds the facts."),
  facts: HeritageFacts,
  claimed: z.array(z.enum([...CORRECTED_FIELDS, HERITAGE_FIELDS.danger]))
    .describe('The facts a curator corrected, which a run leaves as they stand and asks about where it reads otherwise.'),
}).describe("A World Heritage Site's facts, as its record holds them.");
export type HeritageRecord = z.infer<typeof HeritageRecord>;

export const PlaceHeritage = z.strictObject({
  heritage: HeritageRecord.nullable().describe('Null for a place UNESCO does not hold as a World Heritage Site.'),
}).describe('What the List says of a place, for the curator\'s card (#2648).');
export type PlaceHeritage = z.infer<typeof PlaceHeritage>;

export const HeritageCorrected = z.strictObject({
  heritage: HeritageRecord,
  corrected: z.array(z.enum(CORRECTED_FIELDS)).describe('The facts this correction changed and claimed.'),
}).describe("A curator's correction of a World Heritage Site's criteria or area (#2648).");
export type HeritageCorrected = z.infer<typeof HeritageCorrected>;
