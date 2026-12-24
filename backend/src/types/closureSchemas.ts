/**
 * What a curator says of a place's closures and seasons (#2649, ADR-0217
 * decisions 9 and 13): the answer to a proposal OpenStreetMap's opening hours
 * made (`controllers/experience/timeProposals.ts`), and the curate dialog's
 * entry by hand, end, correction and removal
 * (`controllers/experience/closuresController.ts`). One entered there may be of
 * a named part of the place (#3378, ADR-0321); a proposal is of the whole.
 * Each says why from the pop-up list its surface offers (#863).
 */

import { z } from 'zod/v4';
import {
  CLOSURE_CONFIRM_REASON_CODES, CLOSURE_END_REASON_CODES,
  SEASON_CONFIRM_REASON_CODES, SEASON_REMOVE_REASON_CODES, TIME_PROPOSAL_REFUSE_REASON_CODES,
} from '@tyr/shared/curationLog';
import { CLOSURE_REASONS, isSeason, isValidPlaceDate, PART_WORDS_MAX } from '@tyr/shared/lifetime';
import { bodyRowIdSchema } from './rowId.js';
import { openRegionSchema, reasonsOf } from './curatorActSchemas.js';

const NOTE = z.string().max(1000).optional();
const ALWAYS = 'Why the curator acted, kept in the log entry the act writes. Every screen that takes this act asks why.';

/** A closure's first or last day as a curator gives it: "until 2027", "until December 2028". It may lie ahead. */
const closureDaySchema = z.object({
  year: z.number().int().min(1).max(9999),
  month: z.number().int().min(1).max(12).nullable(),
  day: z.number().int().min(1).max(31).nullable(),
}).refine((d) => isValidPlaceDate({ ...d, span: null, circa: false }, d.year), { message: 'A day that exists' });

const month = z.number().int().min(1).max(12);

/**
 * A curator's answer to a proposed closure or season. Yes on a closure writes
 * it, with the reason and the end the curator gives (`until`: null where no
 * end is known, absent to keep the one OpenStreetMap states); yes on a season
 * writes the months it proposes or the ones the curator gives, and whether
 * they shift from year to year. No refuses it, and the same value is never
 * proposed again.
 */
export const timeProposalAnswerBodySchema = z.object({
  proposalId: bodyRowIdSchema,
  answer: z.enum(['yes', 'no']),
  why: z.enum(CLOSURE_REASONS).nullable().optional().describe('With yes on a closure: why it is closed.'),
  until: closureDaySchema.nullable().optional()
    .describe('With yes on a closure: its last day; null where no end is known, absent for the one proposed.'),
  fromMonth: month.optional().describe('With yes on a season: its first open month, absent for the one proposed.'),
  untilMonth: month.optional().describe('With yes on a season: its last open month, absent for the one proposed.'),
  shifts: z.boolean().optional().describe('With yes on a season: the months move from year to year.'),
  reasonCode: z.enum(reasonsOf(
    reasonsOf(CLOSURE_CONFIRM_REASON_CODES, SEASON_CONFIRM_REASON_CODES), TIME_PROPOSAL_REFUSE_REASON_CODES,
  )).describe(`${ALWAYS} A confirmation's reasons with yes, a refusal's with no.`),
  note: NOTE,
  regionId: openRegionSchema,
}).refine(b => b.answer === 'yes' || [b.why, b.until, b.fromMonth, b.untilMonth, b.shifts].every(v => v === undefined), {
  message: 'Only a yes says why, until when or in which months',
  path: ['answer'],
}).refine(b => (b.fromMonth === undefined) === (b.untilMonth === undefined), {
  message: 'A season gives both its months, or neither',
  path: ['untilMonth'],
}).refine(b => b.fromMonth === undefined || b.untilMonth === undefined || isSeason(b.fromMonth, b.untilMonth), {
  message: 'A season leaves some months closed',
  path: ['untilMonth'],
});

/** The part of the place a closure or a season holds for, in the curator's words, or null for the whole place. */
const partWordsSchema = z.string().trim().min(1).max(PART_WORDS_MAX).nullable()
  .describe('The part of the place it holds for, in words: "the inside of the pyramid". Null for the whole place.');

/**
 * The curate dialog's word on one of a place's closures: `add` enters one by
 * hand, `end` says it is over (reopened: it ends yesterday; never closed: it
 * goes), `correct` gives its reason and end anew, and its part and its start
 * where they change. A closure is named by its id, which is never reused: a
 * word sent for one since taken off finds nothing.
 */
const CLOSURE_ID = z.number().int().min(1).describe('The closure, as the closures read names it.');

export const closureChangeBodySchema = z.discriminatedUnion('act', [
  z.object({
    act: z.literal('end'),
    closureId: CLOSURE_ID,
    reasonCode: z.enum(CLOSURE_END_REASON_CODES).describe(ALWAYS),
    note: NOTE,
    regionId: openRegionSchema,
  }),
  z.object({
    act: z.literal('correct'),
    closureId: CLOSURE_ID,
    part: partWordsSchema.optional().describe('The part of the place it holds for, or null for the whole place; absent to keep the one it has.'),
    from: closureDaySchema.nullable().optional().describe('Its first day, or null where that is not known; absent to keep the one it has.'),
    why: z.enum(CLOSURE_REASONS).nullable(),
    until: closureDaySchema.nullable().describe('Its last day, or null where no end is known.'),
    reasonCode: z.enum(CLOSURE_CONFIRM_REASON_CODES).describe(ALWAYS),
    note: NOTE,
    regionId: openRegionSchema,
  }),
  z.object({
    act: z.literal('add'),
    part: partWordsSchema,
    from: closureDaySchema.nullable().describe('Its first day, or null where that is not known.'),
    why: z.enum(CLOSURE_REASONS).nullable(),
    until: closureDaySchema.nullable().describe('Its last day, or null where no end is known.'),
    reasonCode: z.enum(CLOSURE_CONFIRM_REASON_CODES).describe(ALWAYS),
    note: NOTE,
    regionId: openRegionSchema,
  }),
]);

/** The curate dialog's word on one of a place's seasons: a new one entered by hand, other months or another part, or none at all. */
export const seasonChangeBodySchema = z.discriminatedUnion('act', [
  z.object({
    act: z.literal('correct'),
    seasonId: bodyRowIdSchema,
    part: partWordsSchema.optional().describe('The part of the place it holds for, or null for the whole place; absent to keep the one it has.'),
    fromMonth: month,
    untilMonth: month,
    shifts: z.boolean(),
    reasonCode: z.enum(SEASON_CONFIRM_REASON_CODES).describe(ALWAYS),
    note: NOTE,
    regionId: openRegionSchema,
  }).refine(b => isSeason(b.fromMonth, b.untilMonth), { message: 'A season leaves some months closed', path: ['untilMonth'] }),
  z.object({
    act: z.literal('remove'),
    seasonId: bodyRowIdSchema,
    reasonCode: z.enum(SEASON_REMOVE_REASON_CODES).describe(ALWAYS),
    note: NOTE,
    regionId: openRegionSchema,
  }),
  z.object({
    act: z.literal('add'),
    part: partWordsSchema,
    fromMonth: month,
    untilMonth: month,
    shifts: z.boolean(),
    reasonCode: z.enum(SEASON_CONFIRM_REASON_CODES).describe(ALWAYS),
    note: NOTE,
    regionId: openRegionSchema,
  }).refine(b => isSeason(b.fromMonth, b.untilMonth), { message: 'A season leaves some months closed', path: ['untilMonth'] }),
]);
