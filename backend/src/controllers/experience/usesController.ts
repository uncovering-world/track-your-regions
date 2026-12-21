/**
 * A place's uses in the curate dialog's Dates section (#3133, ADR-0217
 * decision 2, ADR-0274 decision 2): what the place was used as, each a type
 * of a kind it is in. The Mosque-Cathedral of Córdoba was a mosque until 1236
 * and has been a cathedral since. A curator adds a use, dates or renames one,
 * or takes one off; the list is then the curator's, written whole by the
 * place's period writer (`writePlacePeriods`), which the runs keep. A
 * source's asked uses are settled only where the list holds them all, as the
 * card's answer settles them (`settleOtherUses`); one the list leaves out
 * stays asked on the review page.
 * A use names no kind, so no list moves.
 *
 * A use is named only as a type of a kind the place is in (`usesOfKinds`):
 * World Heritage's criteria are none, and neither is a kind the place is not
 * in. A use is named by its identity as the row showed it (`keyOfUse`), so an
 * act on a list another curator changed since is refused rather than applied
 * to another use.
 */

import { keyOfUse, latestDayOnEarth, periodsFault, PLACE_USED, startOrder } from '@tyr/shared/lifetime';
import { usesOfKinds } from '@tyr/shared/placeTypes';
import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { ClosuresChanged, PlaceUses } from '../../api/responses/periods.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { Refusal } from '../../middleware/errorHandler.js';
import { loggedRegion } from '../../middleware/auth.js';
import type { idParamSchema, UseChange } from '../../types/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { heldPeriodsOf, writePlacePeriods, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { CURATOR_SOURCE_ID, membershipOfferedSql, MEMBERSHIPS } from '../../db/membership.js';
import { settleOtherUses } from './heldPeriods.js';
import { whoseWord } from './kindStart.js';
import { MOST_USES } from '../../types/index.js';
import { sourcedDay } from './kindListingController.js';
import { placeScope } from './pastPositionsController.js';

/** What a curator reads where a use is named as no type of the place's kinds. */
const NOT_A_USE_HERE = 'That is not a type of any kind this place is in. Nothing was saved. Choose one from the list';

/** What a curator reads where a use's dates do not fit beside the others. */
const USE_DOES_NOT_FIT = 'Those years do not fit: a use ends after it starts, and neither is still ahead';

/** The kinds the place is offered in, those its card and the curate dialog list (`membershipOfferedSql`). */
async function kindsOf(client: Pick<PoolClient, 'query'>, experienceId: number): Promise<number[]> {
  const { rows } = await client.query<{ kind_id: number }>(
    `SELECT DISTINCT m.kind_id FROM ${MEMBERSHIPS} m
      WHERE m.experience_id = $1 AND ${membershipOfferedSql('m')} ORDER BY m.kind_id`, [experienceId],
  );
  return rows.map((row) => row.kind_id);
}

/**
 * The place's uses, whose word the list is, and what a use may be named.
 * GET /api/experiences/:id/uses
 */
export async function getPlaceUses(
  { params: { id: experienceId }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User },
): Promise<PlaceUses> {
  await placeScope(experienceId, caller);
  const held = (await heldPeriodsOf(pool, experienceId))[PLACE_USED];
  return {
    uses: (held?.periods ?? []).map((use) => {
      const { from, ended, until, ending } = use;
      return { use: keyOfUse(use), what: use.what, period: { from, ended, until, ending } };
    }),
    source: await whoseWord(pool, held),
    choices: [...usesOfKinds(await kindsOf(pool, experienceId))],
  };
}

/** A day the form sends: the day held where the curator left it as it was, a source's "c. 786" or century kept; else the day sent. */
function keptDay(sent: Extract<UseChange, { act: 'add' | 'change' }>['from'], held: SourcedDate | null | undefined): SourcedDate | null {
  if (sent && held && held.year === sent.year && held.month === sent.month && held.day === sent.day) return held;
  return sourcedDay(sent);
}

/**
 * The use an add or a change writes: named, from its first day, ended where
 * it has a last day or the curator says it ended on a day not known, and
 * open otherwise. A change keeps what the curator left as it was: a day's
 * span or circa, and, where the type stays, the Wikidata class it was read
 * as (`useClass`).
 */
const useOf = (body: Extract<UseChange, { act: 'add' | 'change' }>, was?: SourcedPeriod): SourcedPeriod => {
  const until = keptDay(body.until, was?.until);
  const kept = was && was.what === body.what && was.useClass ? { useClass: was.useClass } : {};
  return { from: keptDay(body.from, was?.from), ended: until !== null || body.ended === true, until, ending: null, what: body.what, ...kept };
};

/** The list as the act leaves it, in time order, or null where the use it names is no longer there. */
export function usesAfter(held: readonly SourcedPeriod[], body: UseChange): SourcedPeriod[] | null {
  if (body.act === 'add') return [...held, useOf(body)].sort(startOrder);
  const was = held.find((use) => keyOfUse(use) === body.use);
  if (!was) return null;
  const rest = held.filter((use) => use !== was);
  return body.act === 'remove' ? rest : [...rest, useOf(body, was)].sort(startOrder);
}

/** A day as the log keeps it, to the precision it is stated at. */
const loggedDay = (date: SourcedDate | null) => (date ? { year: date.year, month: date.month, day: date.day } : null);

/** A use as the log keeps it: what it says, its days, and whether it ended. */
const loggedUse = (use: SourcedPeriod | undefined) => (use
  ? { what: use.what, from: loggedDay(use.from), until: use.ended ? loggedDay(use.until) : null, ended: use.ended }
  : null);

/**
 * Add a use, date or rename one, or take one off.
 * POST /api/experiences/:id/uses
 */
export async function changePlaceUse(
  { params: { id: experienceId }, body, caller }: { params: z.output<typeof idParamSchema>; body: UseChange; caller: Express.User },
): Promise<ClosuresChanged> {
  const { logRegionId } = await placeScope(experienceId, caller);
  const regionId = await loggedRegion(caller, experienceId, body.regionId, logRegionId);
  const client = await pool.connect();
  let unusable: Error | undefined;
  const refuse = async (status: number, error: string): Promise<never> => {
    unusable = await rollbackQuietly(client);
    throw new Refusal(status, { error });
  };
  try {
    await client.query('BEGIN');
    const locked = await lockExperience(client, experienceId);
    if (!locked) return await refuse(404, 'Experience not found');
    const held = (await heldPeriodsOf(client, experienceId))[PLACE_USED]?.periods ?? [];
    // A change that keeps the use's name is dated whatever its kind offers now: a type of a kind the place has left stays its own.
    const keepsItsName = body.act === 'change' && held.some((use) => keyOfUse(use) === body.use && use.what === body.what);
    if (body.act !== 'remove' && !keepsItsName && !usesOfKinds(await kindsOf(client, experienceId)).some((choice) => choice.value === body.what)) {
      return await refuse(400, NOT_A_USE_HERE);
    }
    const next = usesAfter(held, body);
    if (!next) return await refuse(409, 'That use is no longer there. Reload to see the uses as they are now');
    if (next.length > MOST_USES) return await refuse(400, `A place holds at most ${MOST_USES} uses. Take one off first`);
    if (periodsFault(PLACE_USED, next, latestDayOnEarth(new Date()))) return await refuse(400, USE_DOES_NOT_FIT);
    if (new Set(next.map(keyOfUse)).size < next.length) return await refuse(409, 'That use is already there, with those years. Nothing was saved');
    await writePlacePeriods(client, locked.lock, PLACE_USED, next, { sourceId: CURATOR_SOURCE_ID, decidedBy: caller.id });
    // A source's asked uses are settled only where the curator's list holds them all, as an answer on the card settles them.
    await settleOtherUses(client, locked.lock, null, next, caller.id);
    const before = body.act === 'add' ? undefined : held.find((use) => keyOfUse(use) === body.use);
    const after = body.act === 'remove' ? null : next.find((use) => keyOfUse(use) === keyOfUse(useOf(body, before)));
    await logCurationAct(client, {
      experienceId, curatorId: caller.id, regionId, action: 'edited', reasonCode: body.reasonCode,
      details: {
        use: { old: loggedUse(before), new: loggedUse(after ?? undefined) },
        ...(body.note ? { note: body.note } : {}),
      },
    });
    await client.query('COMMIT');
    return { experienceId };
  } catch (error) {
    if (!(error instanceof Refusal)) unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
