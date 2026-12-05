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
    'Present only when the read hit its cap. A density picture built from a subset is wrong rather than incomplete,'
    + ' so this is never silent.',
  ),
  lng: z.array(z.number()),
  lat: z.array(z.number()),
  placeId: z.array(z.number().int()).optional().describe(
    "Markers only: the place whose pin it is, for hover and for opening a card. One pin per place (ADR-0232 decision 3).",
  ),
  experienceId: z.array(z.number().int()).optional().describe(
    'Markers only: the object whose card the pin opens: the place itself, or the whole a part is shown by.',
  ),
  name: z.array(z.string().nullable()).optional(),
  experienceName: z.array(z.string()).optional(),
  kindId: z.array(z.number().int().nullable()).optional()
    .describe('Markers only: what the pin is coloured by (`kindColors.ts` owns the palette).'),
  type: z.array(z.string().nullable()).optional(),
  kinds: z.array(z.array(z.strictObject({
    kindId: z.number().int(),
    type: z.string().nullable(),
  })).nullable()).optional()
    .describe('Markers only: every kind a place in more than one is offered in, in the kinds\' display order;'
      + ' null for a place in one kind, which `kindId` names.'),
  approximate: z.array(z.boolean()).optional()
    .describe('Markers only: whether the source placed the place only roughly (#1912), which the pin draws as a ring.'),
}).describe('The map\'s pins, one per place, one array per field, all of them the same length.');
export type WorldPointsResponse = z.infer<typeof WorldPointsResponse>;
