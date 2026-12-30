/**
 * What the works of a region answer (ADR-0066): the success body of
 * `GET /api/experiences/by-region/:regionId/works`, declared once.
 * Imports are held to the list in the header of `curation.ts` beside this file.
 */

import { z } from 'zod/v4';
import { ExperienceTreasure } from './experiences.js';

export const RegionWork = ExperienceTreasure.pick({
  id: true, name: true, treasure_type: true, artists: true, attributed_artists: true, artists_curated: true, made: true,
  image_url: true, image_credit: true, image_shape: true, pictured_copy: true, wikipedia_url: true, is_iconic: true,
}).extend({
  shown_at: z.array(z.strictObject({ id: z.number().int(), name: z.string() })).describe(
    'The region\'s places that show it, by name, never empty: The Great Wave in Vienna is at the MAK. A museum'
    + ' outside the region that shows it too is not named here.',
  ),
}).describe('A work a traveller can see in a region.');
export type RegionWork = z.infer<typeof RegionWork>;

export const RegionWorkVenue = z.strictObject({
  id: z.number().int(),
  name: z.string(),
  works: z.number().int().describe('How many works it shows.'),
  in_view: z.boolean().optional().describe('Whether the view asked about shows the place; absent where none was asked about.'),
}).describe('A place of a region that shows works.');
export type RegionWorkVenue = z.infer<typeof RegionWorkVenue>;

export const RegionWorksResponse = z.strictObject({
  works: z.array(RegionWork),
  total: z.number().int().describe('How many works the question names, each once however many places show it.'),
  famous: z.number().int().describe('How many of those are famous (`is_iconic`); they come first.'),
  region_total: z.number().int().describe('How many it names in the whole region, whatever the view: `total` where no view was asked about.'),
  venues: z.array(RegionWorkVenue)
    .describe('Every place of the region that shows a work, the richest first, whatever was asked of the works.'),
}).describe('A page of the works a region\'s places show: the famous ones first, the best known of each first.');
export type RegionWorksResponse = z.infer<typeof RegionWorksResponse>;
