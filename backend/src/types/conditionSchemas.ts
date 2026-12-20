/**
 * A curator's own word on a place's condition (#3135, ADR-0267; #3254,
 * ADR-0274): the Dates section of the curate dialog adds a period, dates or
 * ends one, or takes one off, of its ruins or of its spans not in worship.
 * The Kaiser-Wilhelm-Gedächtniskirche is in ruins since 22 November 1943; the
 * Old Synagogue in Kraków has not been in worship since 1958.
 */

import { z } from 'zod/v4';
import {
  RUIN_ADD_REASON_CODES, RUIN_CHANGE_REASON_CODES, RUIN_REMOVE_REASON_CODES, WORSHIP_REMOVE_REASON_CODES, WORSHIP_SET_REASON_CODES,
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
