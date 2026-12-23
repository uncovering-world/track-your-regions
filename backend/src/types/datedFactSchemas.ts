/**
 * A curator's correction of a dated fact of a place (#3353, ADR-0302): the
 * Dates section of the curate dialog adds a period of the fact, dates or ends
 * one, or takes one off. The Kaiser-Wilhelm-Gedächtniskirche is in ruins
 * since 22 November 1943; the Old Synagogue in Kraków has not been in worship
 * since 1958; the Mosque-Cathedral of Córdoba was a mosque until 1236; the
 * Gemäldegalerie was founded in 1830; the Genbaku Dome has been a memorial
 * since 1966. What differs between the facts is `DATED_FACTS`
 * (`@tyr/shared/datedFacts`), which a body is held to.
 */

import { z } from 'zod/v4';
import { DATED_FACTS, datedFactReasons, type DatedFact, type DatedFactReason } from '@tyr/shared/datedFacts';
import { bodyRowIdSchema } from './rowId.js';
import { heldDaySchema, openRegionSchema, shownDateSchema } from './curatorActSchemas.js';

const FACTS = Object.keys(DATED_FACTS) as [DatedFact, ...DatedFact[]];
const REASONS = [...new Set(Object.values(DATED_FACTS).flatMap(({ reasons }) => Object.values(reasons).flat()))] as [DatedFactReason, ...DatedFactReason[]];

const FACT = z.enum(FACTS).describe('Which fact: its ruins (`ruined`), its spans not in worship (`secular`), its uses (`used`), '
  + 'the founding of the institution it is (`founded`) or when it became what a kind offers it as (`began`).');

const OF = z.object({ kindId: bodyRowIdSchema }).optional()
  .describe('With began, and only there: the kind the start is in, one the read lists.');

/** The most a type of a kind's vocabulary takes. */
const WHAT = z.string().min(1).max(40);

const PERIOD = z.object({
  from: heldDaySchema.nullable().describe('The first day of it, or null where that is not known, which a founding and a start in a kind may not be.'),
  ended: z.boolean().describe('Whether it has ended: false while it still holds, and always on a founding and a start in a kind.'),
  until: heldDaySchema.nullable().describe('The last day of it; null while it still holds, or where it ended on a day not known, which only a use may.'),
  what: WHAT.optional()
    .describe('With a use, and only there: a type of a kind the place is in (`mosque`), one of the `choices` the read lists.'),
}).describe('The period as the curator says it.');

const SEEN = z.object({
  from: shownDateSchema, ended: z.boolean(), until: shownDateSchema, what: WHAT.optional(),
}).describe('The period the act is on, as the read gave it when the form opened: its days to their precision, whether it had ended, and a '
  + "use's name. The period held is found by it, and a list that no longer holds it answers 409.");

const WHY = {
  reasonCode: z.enum(REASONS).describe('Why the curator acted, kept in the log entry the act writes: a reason the act offers on this fact (`DATED_FACTS`).'),
  note: z.string().max(1000).optional(),
  regionId: openRegionSchema,
};

export const datedFactChangeBodySchema = z.discriminatedUnion('act', [
  z.object({ act: z.literal('add'), fact: FACT, of: OF, period: PERIOD, ...WHY }),
  z.object({ act: z.literal('change'), fact: FACT, of: OF, seen: SEEN, period: PERIOD, ...WHY }),
  z.object({ act: z.literal('remove'), fact: FACT, of: OF, seen: SEEN, ...WHY }),
]).superRefine((body, ctx) => {
  const refuse = (message: string, path: string[]) => ctx.addIssue({ code: 'custom', message, path });
  if (!datedFactReasons(body.fact, body.act).includes(body.reasonCode)) refuse('Choose a reason this answer offers', ['reasonCode']);
  const { days, ofKind, named, endsUnknown } = DATED_FACTS[body.fact];
  if (ofKind !== (body.of !== undefined)) refuse(ofKind ? 'A start in a kind names its kind' : 'Only a start in a kind names a kind', ['of']);
  if (body.act === 'remove') return;
  if (days === 'start' && !body.period.from) refuse('Give the day it began', ['period', 'from']);
  if (days === 'start' && (body.period.ended || body.period.until)) refuse('This date has no end', ['period', 'until']);
  if (named !== (body.period.what !== undefined)) refuse(named ? 'A use names what the place was' : 'Only a use names what the place was', ['period', 'what']);
  if (body.period.ended && !body.period.until && !endsUnknown) refuse('Give the day it ended', ['period', 'until']);
});
export type DatedFactChange = z.output<typeof datedFactChangeBodySchema>;
