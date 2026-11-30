/**
 * Why a kind's rule admitted or refused a membership, as every answer that
 * shows it carries it (#2650): a code from `@tyr/shared/admission` and the
 * figures and names the rule read. The web words the two; no answer carries
 * the rule's sentence.
 *
 * Each exported schema is the type of the same name in the web's generated
 * client, and the handler's body is held to it by `respond()`.
 *
 * A module of this directory imports only `zod/v4`, the generated row types,
 * vocabulary constants, the schemas of the other modules here, and the pure
 * helpers beside `respond()` in `backend/src/api/`.
 */

import { ADMISSION_CODES } from '@tyr/shared/admission';
import { z } from 'zod/v4';

const EvidenceValue = z.union([
  z.string(), z.number(), z.boolean(), z.null(), z.array(z.union([z.string(), z.number()])).readonly(),
]);

export const AdmissionWhy = z.strictObject({
  code: z.enum(ADMISSION_CODES).describe('Why, from the closed list of `@tyr/shared/admission`.'),
  evidence: z.record(z.string(), EvidenceValue).describe(
    'The figures and names the rule read, by name: counts, labels, Wikidata items, flags. Printed, never filtered.',
  ),
}).describe("Why a kind's rule admitted or refused a membership: a code, and what the rule read (#2650).");
export type AdmissionWhy = z.infer<typeof AdmissionWhy>;
