/**
 * A curator's own word on a place's condition (#3135, ADR-0267; #3254,
 * ADR-0274): the Dates section of the curate dialog adds a period, dates or
 * ends one, or takes one off, of its ruins or of its spans not in worship.
 * The Kaiser-Wilhelm-Gedächtniskirche is in ruins since 22 November 1943; the
 * Old Synagogue in Kraków has not been in worship since 1958.
 */

import { z } from 'zod/v4';
import {
  USE_CHANGE_REASON_CODES, RUIN_ADD_REASON_CODES, RUIN_CHANGE_REASON_CODES, RUIN_REMOVE_REASON_CODES, WORSHIP_REMOVE_REASON_CODES, WORSHIP_SET_REASON_CODES,
} from '@tyr/shared/curationLog';
import { bodyRowIdSchema } from './rowId.js';
import { heldDaySchema, openRegionSchema } from './curatorActSchemas.js';

const NOTE = z.string().max(1000).optional();
const ALWAYS = 'Why the curator acted, kept in the log entry the act writes. Every screen that takes this act asks why.';
const PERIOD_ID = bodyRowIdSchema.describe('The period, as the condition\'s read names it.');

/** A condition's change body: its days in its own words, and the reasons each act offers. */
function conditionChangeBody<Add extends string, Change extends string, Remove extends string>(
  { from, until }: { from: string; until: string },
  reasons: { add: readonly [Add, ...Add[]]; change: readonly [Change, ...Change[]]; remove: readonly [Remove, ...Remove[]] },
) {
  const FROM = heldDaySchema.nullable().describe(`${from}, or null where that is not known.`);
  const UNTIL = heldDaySchema.nullable().describe(until);
  return z.discriminatedUnion('act', [
    z.object({
      act: z.literal('add'), from: FROM, until: UNTIL,
      reasonCode: z.enum(reasons.add).describe(ALWAYS), note: NOTE, regionId: openRegionSchema,
    }),
    z.object({
      act: z.literal('change'), periodId: PERIOD_ID, from: FROM, until: UNTIL,
      reasonCode: z.enum(reasons.change).describe(ALWAYS), note: NOTE, regionId: openRegionSchema,
    }),
    z.object({
      act: z.literal('remove'), periodId: PERIOD_ID,
      reasonCode: z.enum(reasons.remove).describe(ALWAYS), note: NOTE, regionId: openRegionSchema,
    }),
  ]);
}

export const ruinChangeBodySchema = conditionChangeBody(
  { from: 'The first day it stood in ruins', until: 'The last day it stood in ruins, rebuilt or cleared; null while it still does.' },
  { add: RUIN_ADD_REASON_CODES, change: RUIN_CHANGE_REASON_CODES, remove: RUIN_REMOVE_REASON_CODES },
);

export const notInWorshipChangeBodySchema = conditionChangeBody(
  { from: 'The first day it was not in worship', until: 'The last day it was not in worship, before services were held again; null while it still is not.' },
  { add: WORSHIP_SET_REASON_CODES, change: WORSHIP_SET_REASON_CODES, remove: WORSHIP_REMOVE_REASON_CODES },
);

/** A curator's change to either condition, as the one controller reads it. */
export type ConditionChange = z.output<typeof ruinChangeBodySchema> | z.output<typeof notInWorshipChangeBodySchema>;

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
