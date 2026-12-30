/**
 * `GET /api/experiences/by-region/:regionId/grounds`: the outlines and lines of
 * the region's places in view, from the zoom each is drawn at (ADR-0241). In a
 * module of its own for the reason `commemoratesSchemas.ts` is: the barrel
 * (`index.ts`) is at the size the development guide allows.
 *
 * `bbox` is required and parsed where the world layer's is
 * (`db/bboxEnvelopes.ts`): a box nobody can parse must not widen the answer to
 * the region's every ground, which is what the read exists to stop sending.
 */

import { z } from 'zod/v4';
import { parseBbox } from '../db/bboxEnvelopes.js';
import { BBOX_PATTERN } from './queryPatterns.js';

export const regionGroundsQuerySchema = z.object({
  bbox: z.string().max(100)
    .refine(value => parseBbox(value) !== null,
      { message: 'bbox must be four numbers: west,south,east,north' })
    .meta({ pattern: BBOX_PATTERN.source }),
  // The zoom a map draws up to before it asks again, in quarters as it draws them
  // (`@tyr/shared/drawnZoom`): a ground drawn from a later one is left out.
  zoom: z.coerce.number().min(0).max(24).multipleOf(0.25),
});
