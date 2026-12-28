/**
 * What the reads of a region's list accept: the list itself, and what a crowded
 * city leaves out of it. The list as of a past year is a traveller's own read
 * (`pastLists.ts`).
 */

import { z } from 'zod/v4';
import { PLACE_CARDS_MAX, WHOLE_REGION_LIMIT } from '@tyr/shared/catalogue';
import { parseBbox } from '../db/bboxEnvelopes.js';
import { booleanStringSchema } from './booleanString.js';
import { BBOX_PATTERN } from './queryPatterns.js';
import { bodyRowIdSchema, rowIdSchema } from './rowId.js';

export const experiencesByRegionQuerySchema = z.object({
  includeChildren: booleanStringSchema.default('true'),
  // One kind's places, its count and its section, or every kind's where absent.
  kindId: rowIdSchema.optional()
    .describe('One kind\'s places, their count and its section; every kind\'s where absent.'),
  bbox: z.string().max(100)
    .refine(value => parseBbox(value) !== null, { message: 'bbox must be four numbers: west,south,east,north' })
    .meta({ pattern: BBOX_PATTERN.source })
    .optional()
    .describe('The places with a pin in this view, `west,south,east,north`, and their count; the whole region\'s where absent.'),
  // The whole region, at most: neither surface that reads a region paginates,
  // so a ceiling below the largest region truncated the list instead of paging
  // it. The best known are taken first, so what a lower limit leaves out is
  // the least known.
  limit: z.coerce.number().int().min(1).max(WHOLE_REGION_LIMIT).default(100),
  offset: z.coerce.number().int().min(0).default(0),
  // A list of thousands is drawn some twenty rows at a time, and what a row is
  // drawn with is almost half of what it weighs (#3718).
  cards: z.coerce.number().int().min(0).max(WHOLE_REGION_LIMIT).optional()
    .describe('How many of the places with a picture, the best known first, come with their line, picture and credit; the others say `has_picture`,'
      + ' and `GET /api/experiences/cards` gives the rest of them. Every place comes with its own where absent.'),
});

/** One to nine digits an id, none starting with 0, so every list the document admits is one the route answers. */
export const PLACE_CARDS_PATTERN = new RegExp(String.raw`^[1-9]\d{0,8}(?:,[1-9]\d{0,8}){0,${PLACE_CARDS_MAX - 1}}$`);

/** The places whose cards a list asks for as it is scrolled: `ids=4120,88213`, bounded before it is split. */
export const placeCardsQuerySchema = z.object({
  ids: z.string().max(PLACE_CARDS_MAX * 11).regex(/^\d+(,\d+)*$/)
    .meta({ pattern: PLACE_CARDS_PATTERN.source })
    .transform(value => [...new Set(value.split(',').map(Number))])
    .pipe(z.array(bodyRowIdSchema).min(1).max(PLACE_CARDS_MAX)),
});

export const regionTailQuerySchema = z.object({
  includeChildren: booleanStringSchema.default('true'),
  // One kind's tail, or every kind's where absent.
  kindId: rowIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(WHOLE_REGION_LIMIT).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});
