/**
 * A curator's own word on a place's ruins (#3135, ADR-0267): the Dates section
 * of the curate dialog adds a ruin, dates or ends one, or takes one off. The
 * Kaiser-Wilhelm-Gedächtniskirche is in ruins since 22 November 1943; the
 * Church of Our Lady in Dresden was from 1945 until 2005.
 */

import { z } from 'zod/v4';
import { RUIN_ADD_REASON_CODES, RUIN_CHANGE_REASON_CODES, RUIN_REMOVE_REASON_CODES } from '@tyr/shared/curationLog';
import { bodyRowIdSchema } from './rowId.js';
import { heldDaySchema, openRegionSchema } from './curatorActSchemas.js';

const NOTE = z.string().max(1000).optional();
const ALWAYS = 'Why the curator acted, kept in the log entry the act writes. Every screen that takes this act asks why.';
const FROM = heldDaySchema.nullable().describe('The first day it stood in ruins, or null where that is not known.');
const UNTIL = heldDaySchema.nullable().describe('The last day it stood in ruins, rebuilt or cleared; null while it still does.');
const RUIN_ID = bodyRowIdSchema.describe('The ruin, as the ruins read names it.');

export const ruinChangeBodySchema = z.discriminatedUnion('act', [
  z.object({
    act: z.literal('add'), from: FROM, until: UNTIL,
    reasonCode: z.enum(RUIN_ADD_REASON_CODES).describe(ALWAYS), note: NOTE, regionId: openRegionSchema,
  }),
  z.object({
    act: z.literal('change'), ruinId: RUIN_ID, from: FROM, until: UNTIL,
    reasonCode: z.enum(RUIN_CHANGE_REASON_CODES).describe(ALWAYS), note: NOTE, regionId: openRegionSchema,
  }),
  z.object({
    act: z.literal('remove'), ruinId: RUIN_ID,
    reasonCode: z.enum(RUIN_REMOVE_REASON_CODES).describe(ALWAYS), note: NOTE, regionId: openRegionSchema,
  }),
]);
