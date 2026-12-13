/**
 * A curator's own word on where a place stood before (#2893, ADR-0217
 * decision 11): the Dates section of the curate dialog adds a site the place
 * stood at, with the days it stood there, or takes one off. A run never writes
 * one; its view is asked on the review page (`heldPeriodAnswerBodySchema`).
 */

import { z } from 'zod/v4';
import { PAST_POSITION_CONFIRM_REASON_CODES, PAST_POSITION_REFUSE_REASON_CODES } from '@tyr/shared/curationLog';
import { bodyRowIdSchema } from './rowId.js';
import { heldDaySchema, openRegionSchema } from './curatorActSchemas.js';

const NOTE = z.string().max(1000).optional();
const ALWAYS = 'Why the curator acted, kept in the log entry the act writes. Every screen that takes this act asks why.';

export const pastPositionChangeBodySchema = z.discriminatedUnion('act', [
  z.object({
    act: z.literal('add'),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    from: heldDaySchema.nullable().describe('The first day it stood there, or null where that is not known.'),
    until: heldDaySchema.describe('The last day it stood there: a past position has ended.'),
    reasonCode: z.enum(PAST_POSITION_CONFIRM_REASON_CODES).describe(ALWAYS),
    note: NOTE,
    regionId: openRegionSchema,
  }).refine(b => b.latitude !== 0 || b.longitude !== 0, { message: 'A point on the map, not 0, 0', path: ['latitude'] }),
  z.object({
    act: z.literal('remove'),
    positionId: bodyRowIdSchema.describe('The past position, as the past positions read names it.'),
    reasonCode: z.enum(PAST_POSITION_REFUSE_REASON_CODES).describe(ALWAYS),
    note: NOTE,
    regionId: openRegionSchema,
  }),
]);
