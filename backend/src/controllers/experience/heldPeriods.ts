/**
 * The held-period card (#2649, ADR-0217 decision 3): a source's view of a
 * place's time that its run held back for a curator, on a place readers see.
 * The end of a place's standing (the Kakhovka Dam, 6 June 2023), a museum's
 * closing as its kind's (Frick Madison, 3 March 2024), a gap of more than a
 * century (the Odeon of Herodes Atticus, 267 to 1953), an end the kind's rule
 * cannot settle (St. Nicholas Church, Hamburg, 1943) and any other difference a gated source
 * reports, a list it no longer reports at all among them (the Historic Sanctuary of Machu
 * Picchu, held as standing since 1981, a designation's year, #2865). The run marks the list
 * asked on its record (`services/sync/lifetimeWrites.ts`); this asks it and writes the answer.
 *
 * Two answers. Yes writes the source's list onto the place, as the source's
 * and decided by the curator, or, where the curator gives another day or says
 * otherwise how it ended, as the curator's own. A standing is written as its
 * kind's (`writeStandingInKind`, #3093): on a place other kinds offer too, the
 * place's own list is the union of every kind's standing again, so the
 * Serapeum's end said yes to in Places of worship leaves it standing in
 * Archaeology, and it is gone once every kind's end is. No keeps what the place holds
 * and refuses the view, which the run asks again only once it reports another.
 *
 * A place's past positions are asked the same way (#2893): the Arch of
 * Neutrality's central Ashgabat site until 2010, beside where it stands today.
 * Yes writes them through `writePastPositions`, which refuses a site that
 * overlaps another or lies outside the time the place stood; the curator may
 * give both of its days instead of the source's.
 *
 * A gap's no says what stood in it: *Yes, its ruin stood* keeps the place
 * standing and writes a ruin over the long gap the card asked, the first the
 * source states (`ruinStood`, #3135, ADR-0267): the Odeon of Herodes Atticus in ruins from
 * 267 until 1953, a gap the place held closed with it (`writeConditions`). Where
 * the place's own dates do not take the ruin, the no is saved without it, and
 * the answer says so (`ruinWritten`). A place's end has a third answer, *It
 * stands, in ruins since* that end (`inRuinsSince`, ADR-0267 decision 4),
 * which is the no and writes the ruin from that day: where an item says the
 * place was destroyed beside a ruin class or a ruins tag, its run asks the end
 * rather than deciding it (the Colossus of Rhodes, Basilica Aemilia).
 *
 * A source's ruins are asked too, where its run reads the place in ruins and a
 * curator's list holds none, or where it no longer reads a ruin it wrote. Yes
 * writes them as the place's (`writeConditions`), no keeps the list.
 *
 * A place's uses are asked one by one (#3133, ADR-0217 decision 2): Hagia
 * Sophia a mosque from 1453 until 1931, a museum from 1935 until 2020, a
 * mosque since 2020 and a museum since 2024. The curator says yes or no to
 * each and may add others, a church from 537 until 1453, beside a yes or no
 * to each use the place holds already; the answer writes the uses said yes to
 * and those added as the place's list, the curator's (`writeUses`), which no
 * run asks about again. A use names no kind, so no list moves. A no to every
 * use the source names, with the place's own uses kept and none added, keeps
 * what the place holds. A use list that names no use, Göbekli Tepe's end of
 * use, is asked as dates and answered as any other list.
 */

import type { PoolClient, QueryResult } from 'pg';
import type { z } from 'zod/v4';
import type { HeldPeriodAnswered } from '../../api/responses/reviewQueue.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { CURATOR_SCOPED_REGIONS_CTE, loggedRegion } from '../../middleware/auth.js';
import { CURATOR_SOURCE_ID, KINDS, MEMBERSHIPS } from '../../db/membership.js';
import { heldPeriodOpenSql } from './heldPeriodPredicates.js';
import { hasPinSql, lifecycleSelectSql } from '../../db/readerPredicates.js';
import { lockExperience, type LockedExperience } from '../../db/experienceWriter.js';
import {
  heldPeriodsOf, recordListOf, refuseRecordedPositions, refuseRecordPeriods, conditionsOf, setRecordAsked, PLACE_END_FIRST, strandedWords, writePastPositions,
  writePlacePeriods, writeConditions, type RecordList, type SourcedPeriod,
} from '../../db/placePeriodsWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import { MOST_USES, type heldPeriodAnswerBodySchema, type idParamSchema } from '../../types/index.js';
import {
  PAST_POSITION_CONFIRM_REASON_CODES, PAST_POSITION_REFUSE_REASON_CODES, PERIOD_CONFIRM_REASON_CODES, PERIOD_REFUSE_REASON_CODES,
} from '@tyr/shared/curationLog';
import {
  comparePlaceDates, latestDayOnEarth, longGapsOf, isCondition, periodsFault, PLACE_RUINED, PLACE_SITED, PLACE_STOOD, PLACE_USED, namesUse, samePeriod,
  startOrder, isOpening, keyOfUse, withOpening, type PeriodSays, type PlaceCondition,
} from '@tyr/shared/lifetime';
import { addableUses } from '@tyr/shared/placeTypes';
import { objectContextSelectSql } from './reviewQueueContext.js';
import { placeStandingsOf, writeStandingInKind } from '../../services/sync/lifetimeWrites.js';
import { answeredSourceId, resolveExperienceScope } from './experienceScope.js';
import { sourcedDay, worded } from './kindListingController.js';
import type { AnswerRefusal } from './lifecycleController.js';

/**
 * One period as JSON, from the columns both tables hold under `alias`, and on
 * a record's view (`record`) the label of what a span not in worship was read
 * from (#3254).
 */
function periodJsonSql(alias: string, record = false): string {
  const article = ` || CASE WHEN ${alias}.from_article IS NULL THEN '{}'::jsonb ELSE jsonb_build_object(
      'article', jsonb_build_object('url', ${alias}.from_article, 'revision', ${alias}.from_revision)) END`;
  const date = (end: 'from' | 'until') => `CASE WHEN ${alias}.${end}_year IS NULL THEN NULL ELSE jsonb_build_object(
      'year', ${alias}.${end}_year, 'month', ${alias}.${end}_month, 'day', ${alias}.${end}_day,
      'span', ${alias}.${end}_span, 'circa', ${alias}.${end}_circa,
      'property', ${alias}.${end}_property, 'statement', ${alias}.${end}_statement)${end === 'from' ? article : ''} END`;
  const label = record
    ? `
    || CASE WHEN ${alias}.class_label IS NOT NULL THEN jsonb_build_object('classLabel', ${alias}.class_label) ELSE '{}'::jsonb END`
    : '';
  return `jsonb_build_object('from', ${date('from')}, 'ended', ${alias}.ended, 'until', ${date('until')}, 'ending', ${alias}.ending)
    || CASE WHEN ${alias}.says = '${PLACE_USED}' AND ${alias}.what IS NOT NULL
         THEN jsonb_build_object('what', ${alias}.what, 'useClass', ${alias}.use_class) ELSE '{}'::jsonb END
    || CASE WHEN ${alias}.says = '${PLACE_SITED}' THEN jsonb_build_object('at', jsonb_build_object(
         'latitude', ST_Y(${alias}.location), 'longitude', ST_X(${alias}.location), 'region', NULL)) ELSE '{}'::jsonb END${label}`;
}

/** The filters every card statement of the page carries, and the parameters they bind. */
export interface HeldPeriodsContext {
  params: unknown[];
  membershipSourceFilter: string;
  membershipScopeFilter: string;
}

/**
 * The cards: one row per held list, with what the place holds of it now and
 * what the source says, each in time order.
 */
export async function queryHeldPeriods(ids: number[], ctx: HeldPeriodsContext): Promise<QueryResult> {
  const read = await pool.query(`${CURATOR_SCOPED_REGIONS_CTE}
    SELECT e.id, m.external_id, e.name, m.id AS membership_id, m.kind_id, kd.name AS kind_name, m.type AS kind_type,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           'held-periods' AS kind, NULL::jsonb AS proposed, NULL::int AS sync_log_id,
           jsonb_build_object(
             'recordId', l.record_id, 'ofMembership', l.of_membership, 'says', l.says,
             'source', src.name, 'askedAt', l.asked_at,
             'today', CASE WHEN l.says = '${PLACE_SITED}' AND ${hasPinSql('e')} THEN jsonb_build_object(
                 'latitude', ST_Y(e.pin), 'longitude', ST_X(e.pin), 'region', NULL) END,
             'proposed', l.proposed,
             'current', COALESCE((SELECT jsonb_agg(${periodJsonSql('pp')} ORDER BY pp.ordinal)
                 FROM place_periods pp
                WHERE pp.experience_id = e.id AND pp.says = l.says
                  AND pp.kind_id IS NOT DISTINCT FROM (CASE WHEN l.of_membership THEN m.kind_id END)), '[]'::jsonb),
             -- A membership's list beside the place's own standing, which a start later than it is told against (#3133).
             'placeStood', CASE WHEN l.of_membership THEN COALESCE((SELECT jsonb_agg(${periodJsonSql('pp')} ORDER BY pp.ordinal)
                 FROM place_periods pp
                WHERE pp.experience_id = e.id AND pp.says = '${PLACE_STOOD}' AND pp.kind_id IS NULL), '[]'::jsonb) ELSE '[]'::jsonb END
           ) AS held_period
    FROM experiences e
    JOIN ${MEMBERSHIPS} m ON m.experience_id = e.id
    JOIN ${KINDS} kd ON kd.id = m.kind_id
    JOIN experience_sources src ON src.id = m.source_id
    JOIN LATERAL (
      -- A list the source no longer reports at all is asked too, against no period (#2865).
      SELECT q.record_id, q.of_membership, q.says, q.asked_at,
             COALESCE((SELECT jsonb_agg(${periodJsonSql('rp', true)} ORDER BY rp.ordinal)
                 FROM record_periods rp
                WHERE rp.record_id = q.record_id AND rp.of_membership = q.of_membership AND rp.says = q.says), '[]'::jsonb) AS proposed
        FROM record_period_questions q
       WHERE q.record_id = m.id AND ${heldPeriodOpenSql('q', 'm')}
    ) l ON true
    WHERE e.id = ANY($${ctx.params.length + 1}::int[])
      ${ctx.membershipSourceFilter}
      AND ${ctx.membershipScopeFilter}
    ORDER BY e.id, kd.display_priority, l.of_membership, l.says
  `, [...ctx.params, ids]);
  for (const { held_period: held } of read.rows) {
    for (const list of ['current', 'proposed', 'placeStood']) held[list] = held[list].map(withOpening);
  }
  return read;
}

type HeldPeriodAnswer = z.output<typeof heldPeriodAnswerBodySchema>;

/**
 * The source's list as the curator's yes writes it: as it stands, or with the
 * day it ended, how it ended or the day it opened the curator gave instead.
 * Null where what the curator gave does not fit the list.
 */
export function answeredList(
  proposed: readonly SourcedPeriod[], answer: Pick<HeldPeriodAnswer, 'until' | 'ending' | 'from'>, says?: PeriodSays,
): { periods: readonly SourcedPeriod[]; changed: boolean } | null {
  const last = proposed.at(-1);
  const endGiven = answer.until !== undefined || answer.ending !== undefined;
  if (!endGiven && answer.from === undefined) return { periods: proposed, changed: false };
  // A past position has ended, and its curator gives either of its days: never how it ended, never no end.
  const sited = says === PLACE_SITED;
  if (sited && (answer.ending !== undefined || answer.until === null)) return null;
  if (!last || (endGiven && !last.ended) || (answer.from !== undefined && last.ended && !sited)) return null;
  const next: SourcedPeriod = {
    ...last,
    ...(answer.until !== undefined ? { until: sourcedDay(answer.until) } : {}),
    ...(answer.ending !== undefined ? { ending: answer.ending } : {}),
    // Another day of what the card asked about: an opening's is an opening (#3355).
    ...(answer.from !== undefined ? { from: worded(sourcedDay(answer.from), isOpening(last.from)) } : {}),
  };
  return { periods: [...proposed.slice(0, -1), next], changed: JSON.stringify(next) !== JSON.stringify(last) };
}

/** What a curator reads where a past position would overlap another or lie outside the time the place stood. */
export const PAST_POSITION_REFUSED = 'Those dates overlap another site, or fall outside the time the place stood. Choose other dates';

/** The reasons an answer offers: a past position's own, or a list's of dates. */
function reasonsOffered(answer: Pick<HeldPeriodAnswer, 'answer' | 'says'>): readonly string[] {
  if (answer.says === PLACE_SITED) {
    return answer.answer === 'yes' ? PAST_POSITION_CONFIRM_REASON_CODES : PAST_POSITION_REFUSE_REASON_CODES;
  }
  return answer.answer === 'yes' ? PERIOD_CONFIRM_REASON_CODES : PERIOD_REFUSE_REASON_CODES;
}

/**
 * A curator's answer to one held list.
 * POST /api/experiences/:id/held-periods
 */
export async function answerHeldPeriod(
  { params: { id: experienceId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: HeldPeriodAnswer; caller: Express.User;
  },
): Promise<HeldPeriodAnswered> {
  // The record's source's curators answer its view, as they answer its other questions.
  const sourceId = await answeredSourceId(experienceId, body.recordId, 'named');
  if (sourceId === null) throw notFound('Experience not found');
  const { permitted, logRegionId } = await resolveExperienceScope(caller.id, caller.role, experienceId, sourceId);
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  const regionId = await loggedRegion(caller, experienceId, body.regionId, logRegionId);
  const outcome = await answerHeldPeriodUnderLock(experienceId, caller.id, regionId, body);
  if (outcome.refusal) {
    const { status, ...payload } = outcome.refusal;
    throw new Refusal(status, payload);
  }
  return outcome.result!;
}

/**
 * A yes to a list with a writer of its own: past positions, settling another
 * source's view asked beside them since the list is now the curator's; or a
 * source's view of a condition, its ruins (#3135) or its spans not in worship
 * (#3254), the place's, decided by the curator, wherever its standing takes
 * them.
 */
async function writeYesOfItsOwn(
  client: PoolClient, lock: LockedExperience, says: typeof PLACE_SITED | PlaceCondition,
  periods: readonly SourcedPeriod[], by: { sourceId: number; decidedBy: number },
): Promise<string | null> {
  if (isCondition(says)) {
    return 'fault' in await writeConditions(client, lock, says, periods, by) ? "Those dates do not fit the place's other dates" : null;
  }
  if (await writePastPositions(client, lock, periods, by)) return PAST_POSITION_REFUSED;
  await refuseRecordedPositions(client, lock, by.decidedBy);
  return null;
}

/** What a curator reads where the year they gave a membership's start is before the place itself began. */
export const ROLE_BEFORE_THE_PLACE = 'That year is before the place itself began. Choose a later year';

/**
 * Whether a membership's start the curator gave comes wholly before the
 * place's own beginning (ADR-0273): a role begins with its place or after it,
 * so 1930 typed for the Valentin pens' memorial, a bunker built from 1943, is
 * refused rather than moving the bunker's beginning back. A place that dates
 * no beginning weighs nothing.
 */
async function beginsBeforeThePlace(
  client: PoolClient, lock: LockedExperience, kindId: number, membership: readonly SourcedPeriod[],
): Promise<boolean> {
  const start = membership[0]?.from;
  if (!start) return false;
  const { stored } = await placeStandingsOf(client, lock.id, kindId);
  const began = stored[PLACE_STOOD]?.periods[0]?.from;
  return !!began && comparePlaceDates(start, began) < 0;
}

/**
 * A yes written onto the place: the source's list, decided by the curator,
 * which its runs keep, or, changed, the curator's own. What the curator reads
 * where it does not fit, or null once written.
 */
async function writeYes(
  client: PoolClient, lock: LockedExperience, list: RecordList, answer: HeldPeriodAnswer,
  record: { kind_id: number; source_id: number; userId: number },
): Promise<string | null> {
  const written = answeredList(await recordListOf(client, list), answer, list.says);
  if (!written) return 'That day or ending does not fit what the source says';
  if (list.ofMembership && answer.from !== undefined && await beginsBeforeThePlace(client, lock, record.kind_id, written.periods)) {
    return ROLE_BEFORE_THE_PLACE;
  }
  const by = { sourceId: written.changed ? CURATOR_SOURCE_ID : record.source_id, decidedBy: record.userId };
  if (list.says === PLACE_SITED || isCondition(list.says)) return writeYesOfItsOwn(client, lock, list.says, written.periods, by);
  const today = latestDayOnEarth(new Date());
  if (periodsFault(list.says, written.periods, today)) {
    return "That day does not fit the place's other dates. Choose another day";
  }
  if (list.says !== PLACE_STOOD) {
    await writePlacePeriods(client, lock, list.says, written.periods, by, list.ofMembership ? record.kind_id : null);
    return null;
  }
  // The record's kind stands as answered, and the place by every kind's standing (#3093).
  const fault = await writeStandingInKind(client, lock, {
    kindId: record.kind_id, of: list.ofMembership ? 'membership' : 'place', standing: written.periods, by,
    placeBy: { sourceId: record.source_id, decidedBy: null },
  });
  if (!fault) return null;
  if ('placeEnded' in fault) return PLACE_END_FIRST;
  return 'stranded' in fault ? strandedWords(fault.stranded) : "That day does not fit the place's other dates. Choose another day";
}

/**
 * The ruin a no writes (#3135): over the long gap the card asked, the list's
 * first (`heldShape`), from the end before it until the start after, where
 * its ruin stood (`ruinStood`); or since the end the source states, where the
 * place stands in ruins (`inRuinsSince`): the Colossus of Rhodes's question
 * offers it beside its end, which the item's destroyed class says (ADR-0267
 * decision 4). A later gap of the same list was never put to the curator, so
 * no ruin is written over it on this answer. Null for a list the answer does
 * not fit, a body the card never sends.
 */
function answeredRuin(proposed: readonly SourcedPeriod[], answer: Pick<HeldPeriodAnswer, 'inRuinsSince'>): SourcedPeriod | null {
  if (answer.inRuinsSince) {
    const last = proposed.at(-1);
    return last?.ended ? { from: last.until, ended: false, until: null, ending: null, what: null } : null;
  }
  const [gap] = longGapsOf(proposed);
  return gap ? { from: gap.until, ended: true, until: gap.from, ending: null, what: null } : null;
}

/**
 * A no's ruin beside the place's other ruins (`answeredRuin`), and whether it
 * was written: a ruin the place's own dates do not take is left out and the
 * answer stands, since the no is true whatever the place holds. The Odeon of
 * Herodes Atticus held as standing only from 1953 does not take a ruin from
 * 267, and the curator is told so rather than refused an answer they cannot
 * change.
 */
async function writeAnsweredRuin(
  client: PoolClient, lock: LockedExperience, list: RecordList, answer: HeldPeriodAnswer, userId: number,
): Promise<{ refusal: string } | { written: boolean }> {
  const ruin = answeredRuin(await recordListOf(client, list), answer);
  if (!ruin) return { refusal: answer.inRuinsSince ? 'The source ends no standing for a ruin to start at' : 'The source states no long gap for a ruin to fill' };
  const held = (await conditionsOf(client, lock.id, PLACE_RUINED)).map((one) => one.period);
  return { written: !('fault' in await writeConditions(client, lock, PLACE_RUINED, [...held, ruin], { sourceId: CURATOR_SOURCE_ID, decidedBy: userId })) };
}

/** What a curator reads where the uses they confirmed and added do not make a list of uses. */
const USES_REFUSED = 'Those years do not fit: a use ends after it starts, and not in a year still ahead';

/** What a curator reads where a yes to a list that names uses does not answer them one by one, or one that names none does. */
const USES_UNANSWERED = "This place's uses are asked one by one. Answer each of them: reload to see them";
const USES_NOT_NAMED = 'Neither this source nor the place names a use. Answer its dates: reload to see them';

/** What a curator reads where the uses kept and added are more than a list holds, which no later answer could name. */
const USES_TOO_MANY = `A place holds at most ${MOST_USES} uses. Say no to some, or add fewer`;

/** What a curator reads where an added use is none the card offers beside the uses it shows. */
const USES_OTHER_KIND = 'That use is none of those offered beside these uses. Reload to see them';

/**
 * Whether a use the curator adds is none the card's menu offers beside the
 * uses it shows (`addableUses`): Places of worship's types beside Hagia
 * Sophia's mosque, never a bridge, whichever membership asks.
 */
function addedOfAnotherKind(shown: readonly SourcedPeriod[], added: readonly { what: string }[]): boolean {
  const offered = new Set(addableUses(shown.map((use) => use.what)).map((entry) => entry.value));
  return added.some((use) => !offered.has(use.what));
}

/** What a curator reads where the place's uses or the source's changed since the card was drawn. */
const USES_CHANGED = "The place's uses or the source's have changed since. Reload to see them";

/**
 * A yes to a place's uses (#3133): the uses the place holds that the curator
 * kept, the source's they said yes to, by their place in its list, and the
 * ones they added, written in time order as the place's list, the curator's.
 * Every use the place holds is answered, so none the curator did not see is
 * dropped: the Registan's end of use of 1420, which another source read, stays
 * unless the curator takes it off. What the curator reads where the place's
 * uses changed since the card was drawn or the list does not fit
 * (`periodsFault`), or null once written.
 */
async function writeUses(
  client: PoolClient, lock: LockedExperience, list: RecordList, uses: NonNullable<HeldPeriodAnswer['uses']>, userId: number,
): Promise<{ fault: string; conflict?: true } | { logged: Record<string, unknown> }> {
  const current = await placeUsesOf(client, lock);
  // The list the card showed, use by use: one that changed since, even to another of the same length, is refused.
  if (uses.current.length !== current.length || current.some((held, index) => keyOfUse(held) !== uses.current[index].use)) {
    return { fault: USES_CHANGED, conflict: true };
  }
  const proposed = await recordListOf(client, list);
  if (uses.confirmed.some((index) => index >= proposed.length)) return { fault: USES_CHANGED, conflict: true };
  if (addedOfAnotherKind([...current, ...proposed], uses.added)) return { fault: USES_OTHER_KIND };
  const kept = current.filter((_, index) => uses.current[index].keep);
  // A source's use the place already holds is answered on the place's row, never as the source's.
  const sourceOwn = proposed.flatMap((use, index) => (current.some((held) => samePeriod(held, use)) ? [] : [{ use, index }]));
  const confirmed = sourceOwn.filter(({ index }) => uses.confirmed.includes(index)).map(({ use }) => use);
  const added: SourcedPeriod[] = uses.added.map((use) => ({
    from: sourcedDay(use.from), ended: use.until !== null, until: sourcedDay(use.until), ending: null, what: use.what,
  }));
  const periods = [...kept, ...confirmed, ...added].sort(startOrder);
  if (periods.length > MOST_USES) return { fault: USES_TOO_MANY };
  if (periodsFault(PLACE_USED, periods, latestDayOnEarth(new Date()))) return { fault: USES_REFUSED };
  await writePlacePeriods(client, lock, PLACE_USED, periods, { sourceId: CURATOR_SOURCE_ID, decidedBy: userId });
  // An empty list is no curator's to keep, so the source's view is refused rather than asked again.
  if (periods.length === 0) await refuseRecordPeriods(client, lock, list, userId);
  await settleOtherUses(client, lock, list, periods, userId);
  return {
    logged: {
      kept: kept.map(loggedUse),
      takenOff: current.filter((_, index) => !uses.current[index].keep).map(loggedUse),
      confirmed: confirmed.map(loggedUse),
      refused: sourceOwn.filter(({ index }) => !uses.confirmed.includes(index)).map(({ use }) => loggedUse(use)),
      added: uses.added,
    },
  };
}

/** The uses the place holds, in their order. */
const placeUsesOf = async (client: PoolClient, lock: LockedExperience): Promise<readonly SourcedPeriod[]> =>
  (await heldPeriodsOf(client, lock.id))[PLACE_USED]?.periods ?? [];

/** A use as the curation log keeps it: what it says, its class and its years. */
const loggedUse = (period: SourcedPeriod) => ({
  what: period.what, item: period.useClass ?? null, from: period.from?.year ?? null, until: period.until?.year ?? null,
});

/**
 * Another source's uses asked of the same place (#3133): one whose every
 * period, named or not, the place's list now holds is settled and refused, as
 * a no on its card would be, until its run reports another; one that still
 * holds a period the list does not, or reports none at all, stays asked, and
 * its card shows the list as it now stands beside it. Source A's end of use
 * of 1420 at the Registan stays asked when the curator answers source B's
 * museum, unless the list kept it. A curator's own list from the Dates
 * section (`datedFacts.ts`) answers no record, so it weighs every one.
 */
export async function settleOtherUses(
  client: PoolClient, lock: LockedExperience, answered: RecordList | null, periods: readonly SourcedPeriod[], userId: number,
): Promise<void> {
  const { rows } = await client.query<{ record_id: number }>(
    `SELECT q.record_id FROM record_period_questions q JOIN ${MEMBERSHIPS} m ON m.id = q.record_id
      WHERE m.experience_id = $1 AND q.record_id IS DISTINCT FROM $2::int AND NOT q.of_membership AND q.says = $3
        AND ${heldPeriodOpenSql('q', 'm')}
      ORDER BY q.record_id`,
    [lock.id, answered?.recordId ?? null, PLACE_USED],
  );
  for (const { record_id: recordId } of rows) {
    const other: RecordList = { recordId, ofMembership: false, says: PLACE_USED };
    const proposed = await recordListOf(client, other);
    const settled = proposed.length > 0 && proposed.every((use) => periods.some((held) => samePeriod(held, use)));
    if (settled) await refuseRecordPeriods(client, lock, other, userId);
  }
}

/**
 * What an answer writes: a no refuses the list and writes the ruin it asks
 * for, a yes writes the list, or the uses said yes to, and unmarks it. What
 * the curator reads where it is refused, and whether a ruin asked was written.
 */
async function writeAnswer(
  client: PoolClient, lock: LockedExperience, list: RecordList, answer: HeldPeriodAnswer,
  record: { kind_id: number; source_id: number; userId: number },
): Promise<{ fault: string | null; conflict?: true; ruinWritten: boolean | null; uses?: Record<string, unknown> }> {
  if (answer.answer === 'no') {
    await refuseRecordPeriods(client, lock, list, record.userId);
    const ruin = answer.ruinStood || answer.inRuinsSince ? await writeAnsweredRuin(client, lock, list, answer, record.userId) : null;
    if (ruin && 'refusal' in ruin) return { fault: ruin.refusal, ruinWritten: null };
    return { fault: null, ruinWritten: ruin?.written ?? null };
  }
  const misfit = list.says === PLACE_USED ? await usesMisfit(client, lock, list, answer) : null;
  if (misfit) return { fault: misfit, ruinWritten: null };
  const written = answer.uses
    ? await writeUses(client, lock, list, answer.uses, record.userId)
    : { fault: await writeYes(client, lock, list, answer, record) };
  const fault = 'fault' in written ? written.fault : null;
  if (!fault) await setRecordAsked(client, lock, list, false);
  return {
    fault, ruinWritten: null,
    ...('conflict' in written && written.conflict ? { conflict: true as const } : {}),
    ...('logged' in written ? { uses: written.logged } : {}),
  };
}

/**
 * Whether a yes to a use list answers it as the list asks, read under the
 * lock: one where the source or the place names a use is answered use by use
 * (`uses`), so a source's unnamed end never replaces, unseen, the uses a
 * curator confirmed; and one where neither does, Göbekli Tepe's end of use,
 * as dates. What the curator reads where it does not, or null.
 */
async function usesMisfit(
  client: PoolClient, lock: LockedExperience, list: RecordList, answer: HeldPeriodAnswer,
): Promise<string | null> {
  const named = (await recordListOf(client, list)).some(namesUse) || (await placeUsesOf(client, lock)).some(namesUse);
  if (named && !answer.uses) return USES_UNANSWERED;
  if (!named && answer.uses) return USES_NOT_NAMED;
  return null;
}

/** The answer under the place's lock, in one transaction. */
export async function answerHeldPeriodUnderLock(
  experienceId: number, userId: number, logRegionId: number | null, answer: HeldPeriodAnswer,
): Promise<{ result?: HeldPeriodAnswered; refusal?: AnswerRefusal }> {
  const offered = reasonsOffered(answer);
  if (!offered.includes(answer.reasonCode)) {
    return { refusal: { status: 400, error: 'Choose a reason this answer offers' } };
  }
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const refuse = async (refusal: AnswerRefusal): Promise<{ refusal: AnswerRefusal }> => {
      unusable = await rollbackQuietly(client);
      return { refusal };
    };
    const locked = await lockExperience(client, experienceId);
    if (!locked) return await refuse({ status: 404, error: 'Experience not found' });
    const list: RecordList = { recordId: answer.recordId, ofMembership: answer.ofMembership, says: answer.says };
    // The card as the curator saw it: the same list, still asked, asked on the same day.
    const open = await client.query<{ kind_id: number; source_id: number }>(
      `SELECT m.kind_id, m.source_id FROM ${MEMBERSHIPS} m
        WHERE m.id = $1 AND m.experience_id = $2
          AND EXISTS (SELECT 1 FROM record_period_questions q
                       WHERE q.record_id = m.id AND q.of_membership = $3 AND q.says = $4
                         AND ${heldPeriodOpenSql('q', 'm')}
                         AND date_trunc('milliseconds', q.asked_at) = date_trunc('milliseconds', $5::timestamptz))`,
      [list.recordId, experienceId, list.ofMembership, list.says, answer.expected.askedAt],
    );
    const record = open.rows[0];
    if (!record) return await refuse({ status: 409, error: 'Already answered, or the source has said something else since. Reload to see it' });

    const { fault, conflict, ruinWritten, uses } = await writeAnswer(client, locked.lock, list, answer, { ...record, userId });
    if (fault) return await refuse({ status: conflict ? 409 : 400, error: fault });
    const { rows: [{ gone }] } = await client.query<{ gone: boolean }>('SELECT gone FROM experiences WHERE id = $1', [experienceId]);
    await logCurationAct(client, {
      experienceId, curatorId: userId, regionId: logRegionId, action: 'held_period_answered',
      membership: { id: list.recordId, kindId: record.kind_id },
      reasonCode: answer.reasonCode,
      details: {
        answer: answer.answer, says: list.says, ofMembership: list.ofMembership,
        until: answer.until ?? null, ending: answer.ending ?? null, from: answer.from ?? null,
        ...(answer.ruinStood ? { ruinStood: true, ruinWritten } : {}),
        ...(answer.inRuinsSince ? { inRuinsSince: true, ruinWritten } : {}),
        ...(uses ? { uses } : {}), note: answer.note ?? null,
      },
    });
    await client.query('COMMIT');
    return { result: { experienceId, gone, ruinWritten } };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
