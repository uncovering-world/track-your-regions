/**
 * What the world points client's call answers (ADR-0066): the success body of
 * `GET /api/experiences/points`, which `frontend/src/api/worldPoints.ts` calls,
 * declared once.
 *
 * The exported schema is the type of the same name in the web's generated client, and
 * the handler sends its body through `respond()`, which holds it to the schema.
 * Imports are held to the list in the header of `curation.ts` beside this file,
 * which also says why.
 */

import { z } from 'zod/v4';
import { POINTS_DETAILS } from '../../controllers/experience/worldPointsVocabulary.js';

export const PointsDetail = z.enum(POINTS_DETAILS)
  .describe('The tier asked for: `overview` is the heatmap\'s read, `markers` the pins\'.');
export type PointsDetail = z.infer<typeof PointsDetail>;

export const WorldPointsResponse = z.strictObject({
  detail: PointsDetail,
  count: z.number().int(),
  truncated: z.literal(true).optional().describe(
    'Present only when the read hit its cap: a marker read\'s pins, or the places the overview reads to make'
    + ' its cells. A picture built from a subset is wrong rather than incomplete, so this is never silent.',
  ),
  lng: z.array(z.number()),
  lat: z.array(z.number()),
  weight: z.array(z.number()).optional().describe(
    'Overview only: how many places the point stands for. A site seen by its parts counts once in all, a share at'
    + ' each part that is no place of a kind of its own. The overview answers one point per cell of a grid'
    + ' (a tenth of a degree, coarser only for a catalogue that outgrows it), at the mean of its places (#3100).',
  ),
  placeId: z.array(z.number().int()).optional().describe(
    "Markers only: the place whose pin it is, for hover and for opening a card. One pin per place (ADR-0232 decision 3).",
  ),
  experienceId: z.array(z.number().int()).optional().describe(
    'Markers only: the object whose card the pin opens: the place itself, or the whole a part is shown by.',
  ),
  name: z.array(z.string().nullable()).optional(),
  experienceName: z.array(z.string()).optional().describe(
    'Markers only: what the object is called: what the kind asked for calls it, and its own name on the map of every kind.',
  ),
  kindId: z.array(z.number().int().nullable()).optional()
    .describe('Markers only: what the pin is coloured by (`kindColors.ts` owns the palette).'),
  type: z.array(z.string().nullable()).optional(),
  kinds: z.array(z.array(z.strictObject({
    kindId: z.number().int(),
    type: z.string().nullable(),
  })).nullable()).optional()
    .describe('Markers only: every kind a place in more than one is offered in, in the kinds\' display order;'
      + ' null for a place in one kind, which `kindId` names.'),
  casts: z.array(z.number().int()).optional().describe(
    'Markers only: the places among `placeId` that are casts of one work, each called by the work and not by where it stands'
    + ' (ADR-0232 decision 4). Absent where there are none.',
  ),
  approximate: z.array(z.boolean()).optional()
    .describe('Markers only: whether the source placed the place only roughly (#1912), which the pin draws as a ring.'),
}).describe('The map\'s points, one array per field, all of them the same length: a pin per place among the markers,'
  + ' a weighted point per cell of a grid in the overview.');
export type WorldPointsResponse = z.infer<typeof WorldPointsResponse>;
