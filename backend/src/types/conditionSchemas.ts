/** A curator's own word on a place's uses, as the Dates section of the curate dialog sends it (#3133). */

import { z } from 'zod/v4';
import { USE_CHANGE_REASON_CODES } from '@tyr/shared/curationLog';
import { heldDaySchema, openRegionSchema } from './curatorActSchemas.js';

const NOTE = z.string().max(1000).optional();
const ALWAYS = 'Why the curator acted, kept in the log entry the act writes. Every screen that takes this act asks why.';

/** What a use may be named: a type of a kind's vocabulary, which the endpoint narrows to the place's kinds (`usesOfKinds`). */
const USE_WHAT = z.string().min(1).max(40).describe("A type of a kind the place is in (`mosque`), as `usesOfKinds` (`@tyr/shared/placeTypes`) lists them.");
const USE_KEY = z.string().max(400).describe('The use as the row showed it, by its identity (`keyOfUse`, `@tyr/shared/lifetime`).');
const USE_FROM = heldDaySchema.nullable().describe('The first day of the use, or null where that is not known.');
const USE_UNTIL = heldDaySchema.nullable().describe('The last day of the use; null while it still holds, or where it ended on a day not known.');
const USE_ENDED = z.boolean().optional().describe('Whether the use has ended: true with a null `until` where it ended on a day not known. A last day says it ended.');

/**
 * A curator's own word on a place's uses (#3133, ADR-0217 decision 2): the
 * Dates section adds one, dates or renames one, or takes one off, each a type
 * of a kind the place is in. The Mosque-Cathedral of Córdoba was a mosque
 * until 1236 and has been a cathedral since.
 */
export const useChangeBodySchema = z.discriminatedUnion('act', [
  z.object({
    act: z.literal('add'), what: USE_WHAT, from: USE_FROM, until: USE_UNTIL, ended: USE_ENDED,
    reasonCode: z.enum(USE_CHANGE_REASON_CODES).describe(ALWAYS), note: NOTE, regionId: openRegionSchema,
  }),
  z.object({
    act: z.literal('change'), use: USE_KEY, what: USE_WHAT, from: USE_FROM, until: USE_UNTIL, ended: USE_ENDED,
    reasonCode: z.enum(USE_CHANGE_REASON_CODES).describe(ALWAYS), note: NOTE, regionId: openRegionSchema,
  }),
  z.object({
    act: z.literal('remove'), use: USE_KEY,
    reasonCode: z.enum(USE_CHANGE_REASON_CODES).describe(ALWAYS), note: NOTE, regionId: openRegionSchema,
  }),
]);
export type UseChange = z.output<typeof useChangeBodySchema>;
