/**
 * What a curator says of a person whose life a place was part of, from the
 * place's curation dialog, mounted at /api/experiences with the curation routes
 * (ADR-0071). The place is in the path for its scope, as a museum is for a
 * work's correction (`experienceRoutes.ts`).
 */

import { defineRoute } from '../api/route.js';
import { PersonPortraitResult } from '../api/responses/placePeople.js';
import { setPersonPortrait } from '../controllers/experience/personPortraitController.js';
import { personPortraitBodySchema, personPortraitParamsSchema } from '../types/personPortraitSchemas.js';

export const experiencePeopleRoutes = [
  // The portrait of the person, at every place of theirs (ADR-0316). No limiter, by the
  // criterion the works edit is held to: one locked place, one person's row and a log row,
  // and nothing follows the commit (docs/tech/rate-limiting.md § 5).
  defineRoute({
    method: 'put', path: '/:id/people/:item/portrait', access: 'curator', cache: 'no-store',
    summary: "Choose a famous person's portrait, or none, or give it back to Wikidata, at every place of theirs",
    params: personPortraitParamsSchema,
    body: personPortraitBodySchema,
    response: PersonPortraitResult,
    handler: setPersonPortrait,
  }),
];
