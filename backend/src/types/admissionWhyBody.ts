/**
 * Why a run admitted or refused a membership, as a request sends it back: the
 * card's answer to a run's question about a pin names the question it showed
 * (`pinQuestionAnswerBodySchema`), a code of `@tyr/shared/admission` and the
 * figures the rule read, bounded so a body cannot carry an unbounded document.
 */

import { z } from 'zod/v4';
import { ADMISSION_CODES } from '@tyr/shared/admission';

const evidenceValueSchema = z.union([
  z.string().max(500), z.number(), z.boolean(), z.null(),
  z.array(z.union([z.string().max(500), z.number()])).max(50).readonly(),
]);

export const admissionWhyBodySchema = z.object({
  code: z.enum(ADMISSION_CODES),
  evidence: z.record(z.string().max(64), evidenceValueSchema)
    .refine(evidence => Object.keys(evidence).length <= 30, { message: 'Too many figures' }),
});
