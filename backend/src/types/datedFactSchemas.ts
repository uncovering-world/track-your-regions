/**
 * A curator's correction of a dated fact of a place (#3353, ADR-0302): the
 * Dates section of the curate dialog adds a period of the fact, dates or ends
 * one, or takes one off. The Kaiser-Wilhelm-Gedächtniskirche is in ruins
 * since 22 November 1943; the Old Synagogue in Kraków has not been in worship
 * since 1958. What differs between the facts is `DATED_FACTS`
 * (`@tyr/shared/datedFacts`), which a body is held to.
 */

import { z } from 'zod/v4';
import { DATED_FACTS, datedFactReasons, type DatedFact, type DatedFactReason } from '@tyr/shared/datedFacts';
import { heldDaySchema, openRegionSchema, shownDateSchema } from './curatorActSchemas.js';

const FACTS = Object.keys(DATED_FACTS) as [DatedFact, ...DatedFact[]];
const REASONS = [...new Set(Object.values(DATED_FACTS).flatMap(({ reasons }) => Object.values(reasons).flat()))] as [DatedFactReason, ...DatedFactReason[]];

const FACT = z.enum(FACTS).describe('Which fact: its ruins (`ruined`) or its spans not in worship (`secular`).');

const PERIOD = z.object({
  from: heldDaySchema.nullable().describe('The first day of it, or null where that is not known.'),
  ended: z.boolean().describe('Whether it has ended: false while it still holds.'),
  until: heldDaySchema.nullable().describe('The last day of it; null while it still holds.'),
}).describe('The period as the curator says it.');

const SEEN = z.object({
  from: shownDateSchema, ended: z.boolean(), until: shownDateSchema,
}).describe('The period the act is on, as the read gave it when the form opened: its days to their precision, and whether it had '
  + 'ended. The period held is found by it, and a list that no longer holds it answers 409.');

const WHY = {
  reasonCode: z.enum(REASONS).describe('Why the curator acted, kept in the log entry the act writes: a reason the act offers on this fact (`DATED_FACTS`).'),
  note: z.string().max(1000).optional(),
  regionId: openRegionSchema,
};

export const datedFactChangeBodySchema = z.discriminatedUnion('act', [
  z.object({ act: z.literal('add'), fact: FACT, period: PERIOD, ...WHY }),
  z.object({ act: z.literal('change'), fact: FACT, seen: SEEN, period: PERIOD, ...WHY }),
  z.object({ act: z.literal('remove'), fact: FACT, seen: SEEN, ...WHY }),
]).superRefine((body, ctx) => {
  const refuse = (message: string, path: string[]) => ctx.addIssue({ code: 'custom', message, path });
  if (!datedFactReasons(body.fact, body.act).includes(body.reasonCode)) refuse('Choose a reason this answer offers', ['reasonCode']);
  if (body.act !== 'remove' && body.period.ended && !body.period.until) refuse('Give the day it ended', ['period', 'until']);
});
export type DatedFactChange = z.output<typeof datedFactChangeBodySchema>;
