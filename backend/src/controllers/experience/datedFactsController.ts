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
 * to another. Whether its start is an opening is part of what it says
 * (#3355), stored as the property it was read from (`isOpening`).
 */

import { isOpening, samePeriod, withOpening } from '@tyr/shared/lifetime';
import { DATED_FACTS, type DatedFact } from '@tyr/shared/datedFacts';
import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { ClosuresChanged, HeldDatedFact, PlaceDatedFacts } from '../../api/responses/periods.js';
import { inTransaction, pool } from '../../db/index.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import { loggedRegion } from '../../middleware/auth.js';
import type { DatedFactChange, idParamSchema } from '../../types/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { OPEN_UNDATED, type HeldPeriods, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { CURATOR_SOURCE_ID, membershipOfferedSql, MEMBERSHIPS } from '../../db/membership.js';
import { statedByCurator } from '../../db/statedBy.js';
import { DATED_FACT_RULES, type DatedFactMove, type DatedFactRefusal } from './datedFacts.js';
import { answersKind, resolveExperienceScope } from './experienceScope.js';
import { factKindsOf, NOTHING_DIFFERS, type FactKind } from './kindStart.js';
import { sourcedDay, worded } from './kindListingController.js';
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
 * The periods an act on the fact may name, those of its list. A fact that is
 * an end alone (`days: 'end'`) is of a place that stands: where it holds no
 * list, one period open since a date not known.
 */
const periodsOf = (fact: DatedFact, held: HeldPeriods | undefined): readonly SourcedPeriod[] =>
  held?.periods ?? (DATED_FACTS[fact].days === 'end' ? [OPEN_UNDATED] : []);

/** The source a run read the list from, and the item that source knows the place by; null where none is held and on a curator's own. */
async function readFrom(experienceId: number, held: HeldPeriods | undefined): Promise<HeldDatedFact['readFrom']> {
  if (!held || held.sourceId === CURATOR_SOURCE_ID) return null;
  const { rows: [source] } = await pool.query<{ source: string; item: string | null }>(
    `SELECT src.name AS source,
            (SELECT m.external_id FROM ${MEMBERSHIPS} m
              WHERE m.experience_id = $1 AND m.source_id = src.id AND m.external_id ~ '^Q[1-9][0-9]*$'
              ORDER BY m.id LIMIT 1) AS item
       FROM experience_sources src WHERE src.id = $2`, [experienceId, held.sourceId],
  );
  return source ?? null;
}

/**
 * The place's periods of every dated fact, whose word each list is, and what
 * may be added to it; a fact of a kind once for each kind of the place that
 * takes one.
 * GET /api/experiences/:id/dated-facts
 */
export async function getDatedFacts(
  { params: { id: experienceId }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User },
): Promise<PlaceDatedFacts> {
  await placeScope(experienceId, caller);
  const kindIds = await kindsOf(pool, experienceId);
  const { rows: [place] } = await pool.query<{ claims: string[] }>('SELECT curated_fields AS claims FROM experiences WHERE id = $1', [experienceId]);
  const listed = async (fact: DatedFact, kind: FactKind | null): Promise<HeldDatedFact> => {
    const rule = DATED_FACT_RULES[fact];
    const held = await rule.held(pool, experienceId, kind);
    const periods = periodsOf(fact, held);
    return {
      fact,
      ...(kind ? { of: await shownKind(experienceId, caller, kind) } : {}),
      periods: await Promise.all(periods.map(withOpening).map(async ({ from, ended, until, ending, what, by }) => ({
        from, ended, until, ending, ...(what ? { what } : {}), ...(by ? { source: await rule.whose(pool, by) } : {}),
      }))),
      source: await rule.whose(pool, held),
      readFrom: await readFrom(experienceId, held),
      byCurator: held !== undefined && statedByCurator(held),
      addable: rule.addable(kindIds, place?.claims ?? []) && !holdsItsOne(fact, periods),
      choices: [...rule.choices(kindIds)],
    };
  };
  const facts = await Promise.all((Object.keys(DATED_FACT_RULES) as DatedFact[]).map(async (fact) => {
    const of = await DATED_FACT_RULES[fact].listedFor(pool, experienceId);
    return Promise.all(of.map((kind) => listed(fact, kind)));
  }));
  return { facts: facts.flat() };
}

/** The kind a fact is of, as the read names it, with whether the caller answers for its source. */
async function shownKind(experienceId: number, caller: Express.User, { kindId, kindName, type, sourceId }: FactKind) {
  const { permitted } = await resolveExperienceScope(caller.id, caller.role, experienceId, sourceId);
  return { kindId, kindName, type, canAnswer: permitted };
}

/** Whether the list takes no other period: a fact of one day, a founding or a start, holds one. */
const holdsItsOne = (fact: DatedFact, periods: readonly unknown[]): boolean => DATED_FACTS[fact].days === 'start' && periods.length > 0;

/**
 * The kind an act is on, read under the lock: its fact is its source's, so
 * the caller is asked again of the membership the lock found, whatever was
 * read before it.
 */
async function kindActedOn(client: PoolClient, experienceId: number, userId: number, kindId: number): Promise<FactKind> {
  const [kind] = await factKindsOf(client, experienceId, [kindId]);
  if (!kind) throw notFound('The place is not offered in that kind');
  if (!await answersKind(client, userId, experienceId, kind.sourceId)) {
    throw createError('You do not have curator permissions for this experience', 403);
  }
  return kind;
}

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
 * its name stays, the Wikidata class it was read as (`useClass`). A start the
 * act does not state is the held one, and an end alone is the last period's,
 * while a standing's start is worded in any period (`worded`, #3355). Null
 * where the list no longer holds the period.
 */
export function moveOf(held: readonly SourcedPeriod[], body: DatedFactChange): DatedFactMove | null {
  const { act } = body;
  const opening = act === 'remove' ? undefined : body.period.opening;
  const named = DATED_FACTS[body.fact].days === 'end' && opening === undefined ? held.slice(-1) : held;
  const was = act === 'add' ? undefined : named.find((one) => samePeriod(withOpening(one), body.seen));
  if (act !== 'add' && !was) return null;
  if (act === 'remove') return { act, was };
  const { from, ended, until, ending = null, what = null } = body.period;
  return {
    act, was,
    now: {
      from: worded(from === undefined ? was?.from ?? null : keptEnd(from, was?.from), opening), ended, until: keptEnd(until, was?.until), ending, what,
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

/** Why the list does not take the act, whatever the fact: it changes nothing, or the list holds the period or its only one already. */
function unfitMove(body: DatedFactChange, held: HeldPeriods | undefined, periods: readonly SourcedPeriod[], { was, now }: DatedFactMove): DatedFactRefusal | null {
  const { one: called } = DATED_FACT_RULES[body.fact];
  if (!was && holdsItsOne(body.fact, periods)) return { status: 409, error: `A ${called} is already there. Reload to see it` };
  if (!now) return null;
  const opening = body.act === 'remove' ? undefined : body.period.opening;
  if (opening && !isOpening(now.from)) return { status: 400, error: 'Give the year it opened, 1700 or later. A decade, a century or an earlier year says when it was made' };
  const saysNow = (one: SourcedPeriod) => samePeriod(withOpening(one), withOpening(now));
  // A run's dates saved as they are become the curator's; a curator's own would only repeat themselves in the log,
  // and so would the word a standing's start has already.
  if (held && was && saysNow(was) && (statedByCurator(was.by ?? held) || (body.fact === 'stood' && opening !== undefined))) {
    return { status: 409, error: NOTHING_DIFFERS };
  }
  // An act finds its period by what it says (`moveOf`), so a list never holds the same one twice.
  return periods.some((one) => one !== was && saysNow(one)) ? { status: 409, error: `That ${called} is already there` } : null;
}

/**
 * Add a period of a dated fact, date or end one, or take one off.
 * POST /api/experiences/:id/dated-facts
 */
export async function changeDatedFact(
  { params: { id: experienceId }, body, caller }: { params: z.output<typeof idParamSchema>; body: DatedFactChange; caller: Express.User },
): Promise<ClosuresChanged> {
  const rule = DATED_FACT_RULES[body.fact];
  const kindId = body.of?.kindId;
  if (kindId !== undefined && rule.kinds && !rule.kinds.ids.includes(kindId)) refuse({ status: 400, error: rule.kinds.none });
  const { logRegionId } = await placeScope(experienceId, caller, kindId);
  const regionId = await loggedRegion(caller, experienceId, body.regionId, logRegionId);
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, experienceId);
    if (!locked) throw notFound('Experience not found');
    const kind = kindId === undefined ? null : await kindActedOn(client, experienceId, caller.id, kindId);
    const held = await rule.held(client, experienceId, kind);
    const periods = periodsOf(body.fact, held);
    const move = moveOf(periods, body);
    if (!move) return refuse({ status: 409, error: `That ${rule.one} is no longer there. Reload to see it` });
    const { now } = move;
    const unfit = unfitMove(body, held, periods, move);
    if (unfit) return refuse(unfit);
    const barred = now && rule.barred(move, await kindsOf(client, experienceId));
    if (barred) return refuse(barred);
    const written = await rule.write(client, locked.lock, { periods: listAfter(periods, move), move, curatorId: caller.id, kind });
    if ('refusal' in written) return refuse(written.refusal);
    await logCurationAct(client, {
      experienceId, curatorId: caller.id, regionId, action: rule.action(move), reasonCode: body.reasonCode,
      ...(kind ? { membership: { id: kind.id, kindId: kind.kindId } } : {}),
      details: { ...rule.logged(move), ...written.moved, ...(body.note ? { note: body.note } : {}) },
    });
  });
  return { experienceId };
}
