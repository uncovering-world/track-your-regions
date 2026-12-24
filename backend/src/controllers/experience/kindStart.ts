/**
 * When a place became what a kind offers it as (#3133, ADR-0273), a
 * curator's word from the curate dialog's Dates section, as a dated fact of
 * one kind (`began`, `datedFacts.ts`, ADR-0302): the Genbaku Dome, built in
 * 1915, a memorial since 1966; the Valentin pens, a bunker of 1943, a
 * memorial since 2015; or one since it was built, which takes the kind's own
 * start off.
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
import { comparePlaceDates, isOpening, latestDayOnEarth, periodsFault, PLACE_STOOD, type PlaceDate } from '@tyr/shared/lifetime';
import { CURATOR_SOURCE_ID, KINDS, MEMBERSHIPS } from '../../db/membership.js';
import { statedByCurator, type StatedBy } from '../../db/statedBy.js';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { OPEN_UNDATED, refuseMembershipStart, writePlacePeriods, type HeldPeriods, type SourcedDate, type SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { placeStandingsOf } from '../../services/sync/lifetimeWrites.js';
import { ROLE_BEFORE_THE_PLACE } from './heldPeriods.js';
import type { DatedFactMove, DatedFactRefusal } from './datedFacts.js';

/** A kind the place is in, as a dated fact of the kind is read and corrected in it. */
export interface FactKind {
  /** The place's membership in it. */
  id: number;
  kindId: number;
  kindName: string;
  /** The place's type in it (`memorial`), which names what it became. */
  type: string | null;
  sourceId: number;
}

/** The place's memberships in these kinds, in the order the kinds are shown. */
export async function factKindsOf(
  client: Pick<PoolClient, 'query'>, experienceId: number, kindIds: readonly number[],
): Promise<FactKind[]> {
  const { rows } = await client.query<FactKind>(
    `SELECT m.id, m.kind_id AS "kindId", k.name AS "kindName", m.type, m.source_id AS "sourceId"
       FROM ${MEMBERSHIPS} m JOIN ${KINDS} k ON k.id = m.kind_id
      WHERE m.experience_id = $1 AND m.kind_id = ANY($2::int[]) ORDER BY k.display_priority, k.id`,
    [experienceId, kindIds],
  );
  return rows;
}

/** What a curator reads where the kind named holds no start of its own. */
export const NO_START_IN_KIND = 'This kind offers the place from the day it was built, and holds no other start. Nothing was saved';

/** What a curator reads where the place, or its time in the kind, has ended: a start is set only within an open one. */
const NO_OPEN_STANDING = 'It no longer stands here, so it takes no later start. Nothing was saved';

/** What a curator reads where an act would leave what is held as it is. */
export const NOTHING_DIFFERS = 'Already answered: nothing here differs from what is recorded';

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

/**
 * The start a kind holds, as one open period from it, and whose word it is;
 * none where the kind offers the place since it was built.
 */
export async function heldStartOf(
  client: Pick<PoolClient, 'query'>, experienceId: number, kindId: number,
): Promise<HeldPeriods | undefined> {
  const { stored, storedMembership: held } = await placeStandingsOf(client, experienceId, kindId);
  const since = laterStart(held?.periods, stored[PLACE_STOOD]?.periods ?? []);
  return held && since ? { ...held, periods: [{ ...OPEN_UNDATED, from: since }] } : undefined;
}

/** A start or a founding as the log keeps it: its date to its precision, or null for none. */
export const loggedDate = (date: PlaceDate | null) =>
  (date ? { year: date.year, month: date.month, day: date.day, span: date.span, circa: date.circa } : null);

/**
 * A founding or a standing's start as an act changed it, before and after; and
 * where either is an opening, which each is, so the history says "opened 1902"
 * became "founded 1902" (#3355).
 */
export function loggedStarts(old: SourcedDate | null, now: SourcedDate | null) {
  const opened = isOpening(old) || isOpening(now);
  const logged = (date: SourcedDate | null) => date && { ...loggedDate(date), ...(opened ? { opening: isOpening(date) } : {}) };
  return { old: logged(old), new: logged(now) };
}

/** Whose word a held list, or a period stated apart, is: "Curators" for a curator's, else its source's name; null where none is held. */
export async function whoseWord(client: Pick<PoolClient, 'query'>, stated: StatedBy | undefined): Promise<string | null> {
  if (!stated) return null;
  return statedByCurator(stated) ? 'Curators' : sourceNameOf(client, stated.sourceId);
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
): { list: SourcedPeriod[] } | { refusal: DatedFactRefusal } {
  const undated = placeGone ? [] : [OPEN_UNDATED];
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
 * Write a curator's start in a kind under the place's lock: the started list,
 * or none for since it was built, which a start on the day the place's
 * present standing began is too. The log names the start before and after;
 * a start that falls outside that standing, or changes nothing, is refused.
 */
export async function writeKindStart(
  client: PoolClient, lock: LockedExperience, { was, now }: DatedFactMove, curatorId: number, { kindId, kindName }: FactKind,
): Promise<{ refusal: DatedFactRefusal } | { moved: Record<string, unknown> }> {
  const { stored, storedMembership } = await placeStandingsOf(client, lock.id, kindId);
  const place = stored[PLACE_STOOD]?.periods ?? [];
  const placeFrom = place.at(-1)?.from ?? null;
  const typed = now?.from ?? null;
  const began = typed && placeFrom && comparePlaceDates(typed, placeFrom) === 0 ? null : typed;
  if (!was && !began) return { refusal: { status: 409, error: NOTHING_DIFFERS } };
  let list: SourcedPeriod[] = [];
  if (began) {
    const { rows: [{ gone }] } = await client.query<{ gone: boolean }>('SELECT gone FROM experiences WHERE id = $1', [lock.id]);
    const started = startedList(storedMembership?.periods, place, gone, began);
    if ('refusal' in started) return started;
    if (periodsFault(PLACE_STOOD, started.list, latestDayOnEarth(new Date()))) {
      return { refusal: { status: 400, error: "That year does not fit the place's dates. Choose a year while it stood, up to today" } };
    }
    list = started.list;
  }
  await writePlacePeriods(client, lock, PLACE_STOOD, list, { sourceId: CURATOR_SOURCE_ID, decidedBy: curatorId }, kindId);
  // Since it was built: the source's later start is not asked again, whether or not it was.
  await refuseMembershipStart(client, lock, curatorId, kindId, { unasked: !began });
  return { moved: { kindStart: { kind: kindName, old: loggedDate(was?.from ?? null), new: loggedDate(began) } } };
}
