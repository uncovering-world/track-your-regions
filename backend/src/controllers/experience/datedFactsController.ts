/**
 * A curator's correction of a dated fact of a place, one path for every fact
 * (#3353, ADR-0302): the curate dialog's Dates section lists the periods of
 * each, "In ruins since 22 November 1943 (Curators)" [Change…] [Remove],
 * [It stood in ruins…], and an act adds a period, dates or ends one, or takes
 * one off. The list is then the curator's, written whole under the place's
 * lock, and the runs keep it. What differs between the facts is
 * `DATED_FACT_RULES` (`datedFacts.ts`).
 *
 * The period an act is on is the one the curator's form opened on (`seen`),
 * found in the list by what it says to its precision (`samePeriod`): an act on
 * a period another curator or a run changed since is refused, never applied
 * to another.
 */

import { samePeriod } from '@tyr/shared/lifetime';
import { DATED_FACTS, type DatedFact } from '@tyr/shared/datedFacts';
import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { ClosuresChanged, PlaceDatedFacts } from '../../api/responses/periods.js';
import { inTransaction, pool } from '../../db/index.js';
import { notFound, Refusal } from '../../middleware/errorHandler.js';
import { loggedRegion } from '../../middleware/auth.js';
import type { DatedFactChange, idParamSchema } from '../../types/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { heldPeriodsOf, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { membershipOfferedSql, MEMBERSHIPS } from '../../db/membership.js';
import { statedByCurator } from '../../db/statedBy.js';
import { DATED_FACT_RULES, type DatedFactMove, type DatedFactRefusal } from './datedFacts.js';
import { sourcedDay } from './kindListingController.js';
import { placeScope } from './pastPositionsController.js';

/** The kinds the place is offered in, those its card and the curate dialog list. */
async function kindsOf(client: Pick<PoolClient, 'query'>, experienceId: number): Promise<number[]> {
  const { rows } = await client.query<{ kind_id: number }>(
    `SELECT DISTINCT m.kind_id FROM ${MEMBERSHIPS} m
      WHERE m.experience_id = $1 AND ${membershipOfferedSql('m')} ORDER BY m.kind_id`, [experienceId],
  );
  return rows.map((row) => row.kind_id);
}

/**
 * The place's periods of every dated fact, whose word each list is, and what
 * may be added to it.
 * GET /api/experiences/:id/dated-facts
 */
export async function getDatedFacts(
  { params: { id: experienceId }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User },
): Promise<PlaceDatedFacts> {
  await placeScope(experienceId, caller);
  const held = await heldPeriodsOf(pool, experienceId);
  const kindIds = await kindsOf(pool, experienceId);
  const { rows: [place] } = await pool.query<{ claims: string[] }>('SELECT curated_fields AS claims FROM experiences WHERE id = $1', [experienceId]);
  return {
    facts: await Promise.all((Object.keys(DATED_FACT_RULES) as DatedFact[]).map(async (fact) => {
      const rule = DATED_FACT_RULES[fact];
      const periods = held[fact]?.periods ?? [];
      return {
        fact,
        periods: periods.map(({ from, ended, until, ending, what }) => ({ from, ended, until, ending, ...(what ? { what } : {}) })),
        source: await rule.whose(pool, held[fact]),
        addable: rule.addable(kindIds, place?.claims ?? []) && !holdsItsOne(fact, periods),
        choices: [...rule.choices(kindIds)],
      };
    })),
  };
}

/** Whether the list takes no other period: a fact of one day, a founding, holds one. */
const holdsItsOne = (fact: DatedFact, periods: readonly unknown[]): boolean => DATED_FACTS[fact].days === 'start' && periods.length > 0;

/**
 * The end the curator sent, or the one held where they left it as it was: the
 * form sends a day as its year, month and day, so an end held around 1700, or
 * one a source stated, would otherwise come back exact and without its
 * citation.
 */
function keptEnd(sent: { year: number; month: number | null; day: number | null } | null, held: SourcedDate | null | undefined): SourcedDate | null {
  if (sent && held && held.year === sent.year && held.month === sent.month && held.day === sent.day) return held;
  return sourcedDay(sent);
}

/**
 * The act as the list takes it: the period it is on, `was`, and the period it
 * writes, `now`, which keeps each end the curator left as it was and, where
 * its name stays, the Wikidata class it was read as (`useClass`). Null where
 * the list no longer holds the period.
 */
export function moveOf(held: readonly SourcedPeriod[], body: DatedFactChange): DatedFactMove | null {
  const { act } = body;
  const was = act === 'add' ? undefined : held.find((one) => samePeriod(one, body.seen));
  if (act !== 'add' && !was) return null;
  if (act === 'remove') return { act, was };
  const { from, ended, until, what = null } = body.period;
  return {
    act, was,
    now: {
      from: keptEnd(from, was?.from), ended, until: keptEnd(until, was?.until), ending: null, what,
      ...(was?.useClass && was.what === what ? { useClass: was.useClass } : {}),
    },
  };
}

/** The list as the act leaves it, the changed period where the held one was; its fact's writer puts it in time order. */
export function listAfter(held: readonly SourcedPeriod[], { was, now }: DatedFactMove): SourcedPeriod[] {
  if (!was) return now ? [...held, now] : [...held];
  return held.flatMap((one) => {
    if (one !== was) return [one];
    return now ? [now] : [];
  });
}

/** Refuse the act: nothing it wrote stays. */
function refuse({ status, error }: DatedFactRefusal): never {
  throw new Refusal(status, { error });
}

/**
 * Add a period of a dated fact, date or end one, or take one off.
 * POST /api/experiences/:id/dated-facts
 */
export async function changeDatedFact(
  { params: { id: experienceId }, body, caller }: { params: z.output<typeof idParamSchema>; body: DatedFactChange; caller: Express.User },
): Promise<ClosuresChanged> {
  const rule = DATED_FACT_RULES[body.fact];
  const { logRegionId } = await placeScope(experienceId, caller);
  const regionId = await loggedRegion(caller, experienceId, body.regionId, logRegionId);
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, experienceId);
    if (!locked) throw notFound('Experience not found');
    const held = (await heldPeriodsOf(client, experienceId))[body.fact];
    const periods = held?.periods ?? [];
    const move = moveOf(periods, body);
    if (!move) return refuse({ status: 409, error: `That ${rule.one} is no longer there. Reload to see it` });
    const { was, now } = move;
    if (!was && holdsItsOne(body.fact, periods)) return refuse({ status: 409, error: `A ${rule.one} is already there. Reload to see it` });
    // A run's dates saved as they are become the curator's; a curator's own would only repeat themselves in the log.
    if (held && was && now && samePeriod(was, now) && statedByCurator(held)) {
      return refuse({ status: 409, error: 'Already answered: nothing here differs from what is recorded' });
    }
    const barred = now && rule.barred(move, await kindsOf(client, experienceId));
    if (barred) return refuse(barred);
    const written = await rule.write(client, locked.lock, { periods: listAfter(periods, move), move, curatorId: caller.id });
    if ('refusal' in written) return refuse(written.refusal);
    await logCurationAct(client, {
      experienceId, curatorId: caller.id, regionId, action: rule.action, reasonCode: body.reasonCode,
      details: { ...rule.logged(move), ...written.moved, ...(body.note ? { note: body.note } : {}) },
    });
  });
  return { experienceId };
}
