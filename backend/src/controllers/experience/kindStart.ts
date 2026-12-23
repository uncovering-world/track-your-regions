/**
 * When a place became what a kind offers it as (#3133, ADR-0273), a
 * curator's word from the curate dialog's Dates section, through the
 * standing's own endpoint (`setExperienceStanding`, `answer: 'began'`): the
 * Genbaku Dome, built in 1915, a memorial since 1966; the Valentin pens, a
 * bunker of 1943, a memorial since 2015; or one since it was built, which
 * takes the kind's own start off.
 *
 * Only a kind that reads a start of its own takes one (`KINDS_READING_A_START`).
 * The start falls within the place's last standing period, which is still
 * open: the Cathedral of Christ the Saviour, which stood from 1883 until its
 * destruction in 1931 and again from 2000, may be a memorial since 2005, and
 * its first life stays as it was. The start is written as the membership's
 * own list, the curator's, which the kind's run keeps: the place's list with
 * its last period started later. The place itself never moves, whatever the
 * place holds: one that dates no beginning keeps dating none, and its other
 * kinds offer it as before.
 *
 * Since it was built is what the held-period card's *No, since it was built*
 * means: the membership holds no list of its own and follows the place
 * again, and the source's reading of a later start is refused, so it is not
 * asked again until the source says something else.
 *
 * The log names the act as a correction by hand (`edited`) on that
 * membership, with the start before and after.
 */

import type { PoolClient } from 'pg';
import { KIND_START_REMOVE_REASON_CODES, KIND_START_SET_REASON_CODES, type CurationReasonCode } from '@tyr/shared/curationLog';
import { comparePlaceDates, latestDayOnEarth, periodsFault, PLACE_STOOD, samePlaceDate, type PlaceDate } from '@tyr/shared/lifetime';
import type { ExperienceStandingResult } from '../../api/responses/curation.js';
import type { PlaceStanding } from '../../api/responses/periods.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { CURATOR_SOURCE_ID, KINDS, MEMBERSHIPS } from '../../db/membership.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { refuseMembershipStart, writePlacePeriods, type HeldPeriods, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { placeStandingsOf } from '../../services/sync/lifetimeWrites.js';
import { KINDS_READING_A_START } from '../../services/sync/places/kindStarts.js';
import { decidedByCurator } from '../../services/sync/standingByRole.js';
import { answersKind, resolveExperienceScope } from './experienceScope.js';
import { sourcedDay } from './kindListingController.js';
import { ROLE_BEFORE_THE_PLACE } from './heldPeriods.js';
import type { AnswerRefusal } from './lifecycleController.js';

/** What a curator sends about a kind's start, and the start as they saw it. */
export interface KindStartVerdict {
  kindId: number;
  /** The day it became what the kind offers it as, or null for since it was built. */
  began: { year: number; month: number | null; day: number | null } | null;
  reasonCode: CurationReasonCode;
  note?: string;
  expected: { began: PlaceDate | null };
}

/** What a curator reads where the kind named holds no start of its own. */
const NO_START_IN_KIND = 'This kind offers the place from the day it was built, and holds no other start. Nothing was saved';

/** What a curator reads where the place, or its time in the kind, has ended: a start is set only within an open one. */
const NO_OPEN_STANDING = 'It no longer stands here, so it takes no later start. Nothing was saved';

/** One open period whose start is not known: the standing of a place that holds no list, which stands. */
const STANDS_UNDATED: SourcedPeriod = { from: null, ended: false, until: null, ending: null, what: null };

/** A year as a curator reads it: "2000", "226 BC". */
const yearWords = (date: PlaceDate): string => (date.year < 0 ? `${-date.year} BC` : String(date.year));

/**
 * A membership's own start where it is later than the start of the place's
 * last standing period, as the Dates section shows it: null where the kind
 * offers the place since it was built, or where its time in the kind has
 * ended. A place that dates no beginning makes any start the kind's.
 */
export function laterStart(own: readonly SourcedPeriod[] | undefined, place: readonly SourcedPeriod[]): SourcedDate | null {
  const last = own?.at(-1);
  if (!last || last.ended || !last.from) return null;
  const began = place.at(-1)?.from ?? null;
  if (!began) return last.from;
  return comparePlaceDates(last.from, began) > 0 ? last.from : null;
}

/** A start or a founding as the log keeps it: its date to its precision, or null for none. */
export const loggedDate = (date: PlaceDate | null) =>
  (date ? { year: date.year, month: date.month, day: date.day, span: date.span, circa: date.circa } : null);

/** Whose word a held list is: "Curators" for a curator's, else its source's name; null where none is held. */
export async function whoseWord(client: Pick<PoolClient, 'query'>, held: HeldPeriods | undefined): Promise<string | null> {
  if (!held) return null;
  return decidedByCurator(held) ? 'Curators' : sourceNameOf(client, held.sourceId);
}

/** The source whose view a held list is, by name: Curators, or the source a run read it from, a view a curator confirmed included. */
export async function sourceNameOf(client: Pick<PoolClient, 'query'>, sourceId: number): Promise<string | null> {
  const { rows: [source] } = await client.query<{ name: string }>('SELECT name FROM experience_sources WHERE id = $1', [sourceId]);
  return source?.name ?? null;
}

/**
 * The membership's own list a start writes: its list, or the place's where it
 * holds none, with the last period, which is open, started on `began`. A
 * refusal where that period has ended, the place's or the kind's, or the
 * start falls before it began, naming that period.
 */
export function startedList(
  own: readonly SourcedPeriod[] | undefined, place: readonly SourcedPeriod[], placeGone: boolean, began: SourcedDate,
): { list: SourcedPeriod[] } | { refusal: AnswerRefusal } {
  const undated = placeGone ? [] : [STANDS_UNDATED];
  const base = own ?? (place.length > 0 ? place : undated);
  const last = base.at(-1);
  const placeLast = place.length > 0 ? place.at(-1) : undated[0];
  if (!last || last.ended || !placeLast || placeLast.ended) return { refusal: { status: 400, error: NO_OPEN_STANDING } };
  const from = placeLast.from;
  if (from && comparePlaceDates(began, from) < 0) {
    const error = place.length > 1
      ? `That year is before its present standing, which began in ${yearWords(from)}. Choose ${yearWords(from)} or later`
      : ROLE_BEFORE_THE_PLACE;
    return { refusal: { status: 400, error } };
  }
  return { list: [...base.slice(0, -1), { ...last, from: began }] };
}

/**
 * Why a start cannot be written as it stands, or null: the start the curator
 * saw is no longer the one held, or the answer changes nothing.
 */
function seenFault(before: SourcedDate | null, began: SourcedDate | null, expected: PlaceDate | null): AnswerRefusal | null {
  if (!samePlaceDate(before, expected)) return { status: 409, error: 'Someone else changed this first. Reload to see it' };
  if (samePlaceDate(before, began)) return { status: 409, error: 'Already answered: nothing here differs from what is recorded' };
  return null;
}

/** The membership the answer is on, read under the lock, or the refusal: none in the kind, or none the curator answers for. */
async function membershipAnswered(
  client: PoolClient, experienceId: number, userId: number, kindId: number,
): Promise<{ id: number; kindName: string } | { refusal: AnswerRefusal }> {
  const { rows: [membership] } = await client.query<{ id: number; source_id: number; kind_name: string }>(
    `SELECT m.id, m.source_id, k.name AS kind_name FROM ${MEMBERSHIPS} m JOIN ${KINDS} k ON k.id = m.kind_id
      WHERE m.experience_id = $1 AND m.kind_id = $2`, [experienceId, kindId],
  );
  if (!membership) return { refusal: { status: 404, error: 'The place is not offered in that kind' } };
  // A kind's start is its source's: asked again of the membership the lock found, whatever was read before it.
  if (!await answersKind(client, userId, experienceId, membership.source_id)) {
    return { refusal: { status: 403, error: 'You do not have curator permissions for this experience' } };
  }
  return { id: membership.id, kindName: membership.kind_name };
}

/** Write the answer's list under the lock: the started list, or none for since it was built; a refusal where it does not fit. */
async function writeStart(
  client: PoolClient, locked: { lock: Parameters<typeof writePlacePeriods>[1]; row: { gone: boolean } },
  kindId: number, userId: number, own: readonly SourcedPeriod[] | undefined, place: readonly SourcedPeriod[], began: SourcedDate | null,
): Promise<AnswerRefusal | null> {
  const by = { sourceId: CURATOR_SOURCE_ID, decidedBy: userId };
  if (!began) {
    // Since it was built: the kind follows the place again, and the source's later start is not asked again.
    await writePlacePeriods(client, locked.lock, PLACE_STOOD, [], by, kindId);
    await refuseMembershipStart(client, locked.lock, userId, kindId, { unasked: true });
    return null;
  }
  const started = startedList(own, place, locked.row.gone, began);
  if ('refusal' in started) return started.refusal;
  if (periodsFault(PLACE_STOOD, started.list, latestDayOnEarth(new Date()))) {
    return { status: 400, error: "That year does not fit the place's dates. Choose a year while it stood, up to today" };
  }
  await writePlacePeriods(client, locked.lock, PLACE_STOOD, started.list, by, kindId);
  await refuseMembershipStart(client, locked.lock, userId, kindId, { unasked: false });
  return null;
}

/**
 * The answer, in one transaction under the place's lock. A start the curator
 * saw that is no longer the one held is refused, as is one that changes
 * nothing, one outside the place's last standing period and one whose kind
 * holds none.
 */
export async function answerKindStartUnderLock(
  experienceId: number, userId: number, logRegionId: number | null, verdict: KindStartVerdict,
): Promise<{ result?: ExperienceStandingResult; refusal?: AnswerRefusal }> {
  const reasons: readonly CurationReasonCode[] = verdict.began ? KIND_START_SET_REASON_CODES : KIND_START_REMOVE_REASON_CODES;
  if (!reasons.includes(verdict.reasonCode)) return { refusal: { status: 400, error: 'Choose a reason this answer offers' } };
  if (!KINDS_READING_A_START.includes(verdict.kindId)) return { refusal: { status: 400, error: NO_START_IN_KIND } };
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const refuse = async (refusal: AnswerRefusal): Promise<{ refusal: AnswerRefusal }> => {
      unusable = await rollbackQuietly(client);
      return { refusal };
    };
    const locked = await lockExperience<{ gone: boolean }>(client, experienceId, 'gone');
    if (!locked) return await refuse({ status: 404, error: 'Experience not found' });
    const membership = await membershipAnswered(client, experienceId, userId, verdict.kindId);
    if ('refusal' in membership) return await refuse(membership.refusal);
    const { stored, storedMembership } = await placeStandingsOf(client, experienceId, verdict.kindId);
    const place = stored[PLACE_STOOD]?.periods ?? [];
    const before = laterStart(storedMembership?.periods, place);
    // A start on the day the place's present standing began is since it was built: the kind follows the place.
    const placeFrom = place.at(-1)?.from ?? null;
    const typed = sourcedDay(verdict.began);
    const began = typed && placeFrom && comparePlaceDates(typed, placeFrom) === 0 ? null : typed;
    const unfit = seenFault(before, began, verdict.expected.began)
      ?? await writeStart(client, locked, verdict.kindId, userId, storedMembership?.periods, place, began);
    if (unfit) return await refuse(unfit);
    await logCurationAct(client, {
      experienceId, curatorId: userId, regionId: logRegionId, action: 'edited', reasonCode: verdict.reasonCode,
      membership: { id: membership.id, kindId: verdict.kindId },
      details: {
        kindStart: { kind: membership.kindName, old: loggedDate(before), new: loggedDate(began) },
        ...(verdict.note ? { note: verdict.note } : {}),
      },
    });
    await client.query('COMMIT');
    return { result: { experienceId, gone: locked.row.gone } };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/**
 * Each kind the place is in that reads a start of its own, with that start
 * and whose word it is, for the Dates section: the Valentin pens in
 * Monuments & memorials since 2015, the Genbaku Dome there since it was built.
 */
export async function kindStartsOf(
  client: PoolClient, experienceId: number, caller: Express.User, place: readonly SourcedPeriod[],
): Promise<PlaceStanding['starts']> {
  const { rows } = await client.query<{ kind_id: number; kind_name: string; type: string | null; source_id: number }>(
    `SELECT m.kind_id, k.name AS kind_name, m.type, m.source_id FROM ${MEMBERSHIPS} m JOIN ${KINDS} k ON k.id = m.kind_id
      WHERE m.experience_id = $1 AND m.kind_id = ANY($2::int[]) ORDER BY k.display_priority, k.id`,
    [experienceId, KINDS_READING_A_START],
  );
  const starts: PlaceStanding['starts'] = [];
  for (const row of rows) {
    const { storedMembership: held } = await placeStandingsOf(client, experienceId, row.kind_id);
    const since = laterStart(held?.periods, place);
    const { permitted } = await resolveExperienceScope(caller.id, caller.role, experienceId, row.source_id, client);
    starts.push({
      kindId: row.kind_id, kindName: row.kind_name, type: row.type, since,
      // Whose word the start is; none where the kind offers the place since it was built.
      source: since ? await whoseWord(client, held) : null,
      canAnswer: permitted,
    });
  }
  return starts;
}
