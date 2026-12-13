/**
 * What the editor's edit of a region sends: its fields, its parent, and its
 * period (#2891, ADR-0219 decision 6), when it began and when it ended, an
 * end closing it as an entity.
 */

import { z } from 'zod/v4';
import { daysInMonth } from '@tyr/shared/approximateDates';
import { COLUMN_WIDTHS } from '../db/schema.generated.js';
import { bodyRowIdSchema } from './rowId.js';

/**
 * One end of a region's period as an admin gives it (#2891): a year, a month
 * within it and a day within that, each but the year optional, a day only
 * one the month has. South Sudan from 9 July 2011; the Estonian SSR until
 * August 1991.
 */
const regionPeriodEndSchema = z.object({
  year: z.number().int().min(1).max(9999),
  month: z.number().int().min(1).max(12).nullable(),
  day: z.number().int().min(1).max(31).nullable(),
}).refine(end => end.day === null || (end.month !== null && end.day <= daysInMonth(end.year, end.month)), {
  message: 'A day needs a month, and the date has to exist',
});

export const regionPeriodBodySchema = z.object({
  from: regionPeriodEndSchema.nullable().describe('When the region began; null where no beginning is said.'),
  until: regionPeriodEndSchema.nullable()
    .describe('When it ended, which closes it as an entity (a change of country or power); null keeps it open, or opens it again.'),
}).describe('When the region existed: sent whole, both ends, or not at all.');

export const updateRegionBodySchema = z.object({
  name: z.string().min(1).max(COLUMN_WIDTHS.regions.name).optional(),
  description: z.string().max(COLUMN_WIDTHS.regions.description).optional(),
  parentRegionId: bodyRowIdSchema.nullable().optional(),
  color: z.string().max(COLUMN_WIDTHS.regions.color).nullable().optional(),
  usesHull: z.boolean().optional(),
  period: regionPeriodBodySchema.optional(),
});
