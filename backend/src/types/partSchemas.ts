/**
 * What a curator's word on a place in a whole sends (#2118): the add, the
 * take-out and the search of the dialog's *Parts* and *Part of* sections. In a
 * module of its own because the barrel (`index.ts`) is at the size the
 * development guide allows.
 */

import { z } from 'zod/v4';
import { searchText } from './index.js';
import { TWO_SEARCHED } from './queryPatterns.js';
import { CHECK_VALUES } from '../db/schema.generated.js';
import { bodyRowIdSchema } from './rowId.js';
import { PART_LISTING_REASON_CODES } from '@tyr/shared/curationLog';
import { heldDaySchema, openRegionSchema, shownDateSchema } from './curatorActSchemas.js';

/**
 * A curator's word that a place is a part of the whole `:id` (#2118), from
 * the dialog of either place: the place, the curator's words, and whether the
 * curator was told that the part makes the whole a place made of
 * parts.
 */
export const partWordBodySchema = z.object({
  partId: bodyRowIdSchema,
  note: z.string().max(1000).optional(),
  makesWhole: z.boolean().optional()
    .describe('The curator was told that this part makes the whole, a place of shape none, a place shown only by its parts: never merged and found by no item.'),
});

/**
 * The search of the curator's part sections (#2118): `part` looks for places
 * to add to `:id` as its parts, `whole` for wholes to add `:id` to, and `line`
 * for the place a list line of `:id` moves to (#2527), which may be a part
 * already so long as it holds no line of the list, and `same` for the place
 * `:id` is the same place as, which the series answer merges it with (#2126),
 * and `stead` for the place that stands where `:id` stood, or stood where it stands (#3022);
 * with no `q`, the places near it.
 */
export const partCandidatesQuerySchema = z.object({
  role: z.enum(['part', 'whole', 'line', 'same', 'stead']),
  q: searchText(2, 100).regex(TWO_SEARCHED).transform(v => v.trim()).pipe(z.string().min(2)).optional(),
});

/**
 * A list line of the whole `:id` moved from the place that holds it to the
 * place it names (#2527): both places and why, kept in all three histories.
 */
export const replacePartBodySchema = z.object({
  partId: bodyRowIdSchema.describe('The place that holds the line now.'),
  withId: bodyRowIdSchema.describe('The place the line names, which takes it.'),
  reference: z.string().trim().min(1).max(40).describe(
    'The reference the list gives the line ("456-002"): the move is refused unless partId holds that line.',
  ),
  undoes: bodyRowIdSchema.optional().describe(
    'The history row of the move this one undoes, on the whole: the line\'s latest move. Its points and both places\' '
    + 'curator words are restored as they were before it, instead of the rules of a new move.',
  ),
  note: z.string().max(1000).optional(),
});

/**
 * When a part of the serial site `:id` joined the World Heritage List, and when
 * a former one left it, as a curator corrects them (#2662), against the dates
 * the row showed.
 */
export const partListingBodySchema = z.strictObject({
  partId: bodyRowIdSchema.describe('The part whose dates these are.'),
  reference: z.string().trim().min(1).max(40).describe('The reference the list gives its line ("1468bis-002").'),
  joined: heldDaySchema.nullable().describe('The day it joined the List; null where it joined with the site.'),
  left: heldDaySchema.nullable().optional()
    .describe('Only for a part a curator judged former: the day it left the List, null where that is not known. Absent, it stays as it is.'),
  reasonCode: z.enum(PART_LISTING_REASON_CODES).describe('How the curator knows, kept in the log entry.'),
  note: z.string().max(1000).optional(),
  regionId: openRegionSchema,
  expected: z.strictObject({
    joined: shownDateSchema, withSite: z.boolean(), left: shownDateSchema,
  }).describe('The dates as the curator saw them, compared under the site\'s lock.'),
});

/** The take-back of a series answer names the history row it was offered on, which must still be the answer (#2126). */
export const seriesTakeBackBodySchema = z.object({
  answerLogId: bodyRowIdSchema.describe('The `series_question_answered` history row the take-back was offered on.'),
});

/** A place taken out of the whole `:id` (#2118): the place and why, kept in both places' histories. */
export const takeOutPartBodySchema = z.object({
  partId: bodyRowIdSchema,
  note: z.string().max(1000).optional(),
});

/**
 * A curator's answer to the series check on the place `:id` (#2126): a group
 * of places, with the places among its Wikidata parts that become its parts;
 * one place, which is never asked again; or the same place as another
 * catalogue place, which merges the two.
 */
/** A Wikidata item id, as a part's card names one (#1944). */
const wikidataItemSchema = z.string().regex(/^Q[1-9]\d{0,11}$/);

export const seriesAnswerBodySchema = z.object({
  certify: z.boolean().optional().describe('Certify exactly the selected group members for visitor progress.'),
  answer: z.enum(CHECK_VALUES.experience_series_proposals.answer),
  additions: z.strictObject({
    version: z.string().regex(/^\d+$/).max(24),
    items: z.array(wikidataItemSchema).min(1).max(1000),
  }).optional().describe('Missing Wikidata parts approved for creation from the reviewed snapshot.'),
  members: z.array(bodyRowIdSchema).max(1000).optional()
    .describe('For series only: the catalogue places the card offered that the curator ticked; none makes a group with no part yet.'),
  sameAs: bodyRowIdSchema.optional()
    .describe('For same_place only, and required there: the catalogue place it is the same place as, which the two are merged into one with.'),
}).refine((body) => body.answer === 'series' || (body.members === undefined && body.additions === undefined && body.certify === undefined), {
  message: 'Members are named for a group of places, and only for one',
  path: ['members'],
}).refine((body) => (body.answer === 'same_place') === (body.sameAs !== undefined), {
  message: 'The same place names the other place, and only it does',
  path: ['sameAs'],
});

/**
 * A part's item named on its own card (#1944): the item, or null to take it
 * off, and the item the card showed, so a card read before another curator's
 * change cannot overwrite it.
 */
export const partItemBodySchema = z.object({
  item: wikidataItemSchema.nullable(),
  shown: wikidataItemSchema.nullable(),
});

/** The part's item handed back to the run, naming the item the card showed. */
export const partItemReleaseBodySchema = z.object({
  shown: wikidataItemSchema.nullable(),
});

/** The item whose contents a part's card previews before it is saved. */
export const partItemPreviewQuerySchema = z.object({
  item: wikidataItemSchema,
});

export const certificationBodySchema = z.strictObject({
  certified: z.boolean(),
  members: z.array(bodyRowIdSchema).min(2).max(2000),
});

/** What a curator types for the place that shows a work: its name, its Wikidata id or a link to it (#1751). */
export const workVenueQuerySchema = z.object({ q: z.string().trim().min(2).max(200) });

/** A famous work nobody places, by its Wikidata item (#1751). */
export const unplacedWorkParamsSchema = z.object({ item: wikidataItemSchema });

/** A curator's answer to where it is shown (ADR-0345). */
export const unplacedWorkAnswerSchema = z.strictObject({
  answer: z.enum(['shown_at', 'not_one_object', 'nowhere']),
  venue: wikidataItemSchema.optional().describe('For shown_at only, and required there: the Wikidata item of the place that shows it.'),
}).refine((body) => (body.answer === 'shown_at') === (body.venue !== undefined), {
  message: 'The place is named where the work is shown at one, and only there',
});
