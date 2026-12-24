/**
 * A curator's correction of a dated fact of a place (#3353, ADR-0302): the
 * Dates section of the curate dialog adds a period of the fact, dates or ends
 * one, or takes one off. The Kaiser-Wilhelm-Gedächtniskirche is in ruins
 * since 22 November 1943; the Old Synagogue in Kraków has not been in worship
 * since 1958; the Mosque-Cathedral of Córdoba was a mosque until 1236; the
 * Gemäldegalerie was founded in 1830; the Genbaku Dome has been a memorial
 * since 1966; Cologne Cathedral was on the Danger List from July 2004 until
 * July 2006; Nelson's Pillar stood until 8 March 1966. What differs between
 * the facts is `DATED_FACTS` (`@tyr/shared/datedFacts`), which a body is held to.
 */

import { z } from 'zod/v4';
import { MEMBERSHIP_ENDING, PLACE_ENDINGS } from '@tyr/shared/lifetime';
import { DATED_FACTS, datedFactReasons, type DatedFact, type DatedFactReason } from '@tyr/shared/datedFacts';
import { bodyRowIdSchema } from './rowId.js';
import { heldDaySchema, openRegionSchema, shownDateSchema } from './curatorActSchemas.js';

const FACTS = Object.keys(DATED_FACTS) as [DatedFact, ...DatedFact[]];
const REASONS = [...new Set(Object.values(DATED_FACTS).flatMap(({ reasons }) => Object.values(reasons).flat()))] as [DatedFactReason, ...DatedFactReason[]];

const FACT = z.enum(FACTS).describe('Which fact: its ruins (`ruined`), its spans not in worship (`secular`), its uses (`used`), '
  + 'the founding of the institution it is (`founded`), when it became what a kind offers it as (`began`), '
  + 'its stays on the List of World Heritage in Danger (`endangered`) or whether and until when it stood (`stood`).');

const OF = z.object({ kindId: bodyRowIdSchema }).optional()
  .describe('With began and endangered, always: the kind the start or the stay is in, one the read lists. With stood: the kind whose standing it is, absent for the place\'s own. Nowhere else.');

const ENDING = z.enum(PLACE_ENDINGS).nullable().optional();

/** The most a type of a kind's vocabulary takes. */
const WHAT = z.string().min(1).max(40);

const PERIOD = z.object({
  from: heldDaySchema.nullable().optional()
    .describe('The first day of it, or null where that is not known, which a founding and a start in a kind may not be; absent on a standing, and only there, which keeps the start it has.'),
  ended: z.boolean().describe('Whether it has ended: false while it still holds, and always on a founding and a start in a kind.'),
  until: heldDaySchema.nullable().describe('The last day of it; null while it still holds, or where it ended on a day not known, which only a use, a stay on the Danger List and a standing may.'),
  ending: ENDING.describe(`With a standing that ended, and only there: how, or null where that is not known; ${MEMBERSHIP_ENDING} only in a kind: a museum closes, its building does not.`),
  what: WHAT.optional()
    .describe('With a use, and only there: a type of a kind the place is in (`mosque`), one of the `choices` the read lists.'),
  opening: z.boolean().optional()
    .describe('With a founding, and with the place\'s own standing, whose end is then sent as it is held: whether the start is an opening, so '
      + 'readers see "Opened 1902" and not "Founded 1902" or "Built 1902". True only of a start known to a year at least, 1700 or later. Absent, a start whose '
      + 'day is left as it was stays what it is, and another day is one the place was founded on.'),
}).describe('The period as the curator says it.');

const SEEN = z.object({
  from: shownDateSchema.unwrap().extend({ opening: z.boolean().optional() }).nullable(), ended: z.boolean(), until: shownDateSchema, ending: ENDING, what: WHAT.optional(),
}).describe('The period the act is on, as the read gave it when the form opened: its days to their precision, whether its start is an opening, whether it had ended and how, and a '
  + "use's name. The period held is found by it, and a list that no longer holds it answers 409.");

const WHY = {
  reasonCode: z.enum(REASONS).describe('Why the curator acted, kept in the log entry the act writes: a reason the act offers on this fact (`DATED_FACTS`).'),
  note: z.string().max(1000).optional(),
  regionId: openRegionSchema,
};

const changeBodySchema = z.discriminatedUnion('act', [
  z.object({ act: z.literal('add'), fact: FACT, of: OF, period: PERIOD, ...WHY }),
  z.object({ act: z.literal('change'), fact: FACT, of: OF, seen: SEEN, period: PERIOD, ...WHY }),
  z.object({ act: z.literal('remove'), fact: FACT, of: OF, seen: SEEN, ...WHY }),
]);
type SaidChange = z.output<typeof changeBodySchema>;

/** What of the period sent its fact does not take, or lacks (`DATED_FACTS`). */
function periodRefusals({ fact, of, period }: Exclude<SaidChange, { act: 'remove' }>): (readonly [refused: boolean, message: string, field: string])[] {
  const { days, named, endsUnknown, opens } = DATED_FACTS[fact];
  const { from, ended, until, ending, what, opening } = period;
  return [
    [days === 'end' ? from !== undefined : from === undefined, days === 'end' ? 'An end alone is changed here' : 'Give the day it began, or none', 'from'],
    [days === 'start' && from === null, 'Give the day it began', 'from'],
    [days === 'start' && (ended || until !== null), 'This date has no end', 'until'],
    [!ended && until !== null, 'Only what has ended gives the day it ended', 'until'],
    [ended && until === null && !endsUnknown, 'Give the day it ended', 'until'],
    [ending != null && !(days === 'end' && ended), 'Only a standing that ended says how', 'ending'],
    [ending === MEMBERSHIP_ENDING && !of, 'Only a kind closes: the Rodin Gallery closed as a museum, and its building stands', 'ending'],
    [named !== (what !== undefined), named ? 'A use names what the place was' : 'Only a use names what the place was', 'what'],
    [opening !== undefined && (!opens || of !== undefined), "Only a founding and the place's own start say whether it opened then", 'opening'],
  ];
}

type End = Pick<z.output<typeof PERIOD>, 'ended' | 'until' | 'ending'>;
const endKey = ({ ended, until, ending }: End): string => JSON.stringify([ended, until && [until.year, until.month, until.day], ending ?? null]);
/** Whether the period sent ends as the one the form opened on. */
const sameEnd = (seen: End, period: End): boolean => endKey(seen) === endKey(period);

export const datedFactChangeBodySchema = changeBodySchema.superRefine((body, ctx) => {
  const refuse = (message: string, path: string[]) => ctx.addIssue({ code: 'custom', message, path });
  const ends = body.act === 'change' ? [body.seen.ended, body.period.ended] : [];
  if (!datedFactReasons(body.fact, body.act, ...ends).includes(body.reasonCode)) refuse('Choose a reason this answer offers', ['reasonCode']);
  const { ofKind } = DATED_FACTS[body.fact];
  if (ofKind !== 'either' && ofKind !== (body.of !== undefined)) {
    refuse(ofKind ? 'A fact of a kind names its kind' : 'This fact is the place\'s, and names no kind', ['of']);
  }
  if (body.act === 'remove') return;
  for (const [refused, message, field] of periodRefusals(body)) if (refused) refuse(message, ['period', field]);
  // A standing's start and its end are two answers, each with its own reasons.
  if (body.act === 'change' && body.fact === 'stood' && body.period.opening !== undefined && !sameEnd(body.seen, body.period)) {
    refuse('Say how it began and how it ended one at a time', ['period', 'opening']);
  }
});
export type DatedFactChange = z.output<typeof datedFactChangeBodySchema>;
