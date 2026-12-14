/**
 * The offer of a date after a tick, as it runs (#2120): the line under the
 * newest tick, the session in the trips chunk's memory, and the trip writes, each
 * carrying the visit-write key so every visit control waits for it. The
 * rules are `dateOffer.ts`'s; this module only applies them.
 */
import { useSyncExternalStore } from 'react';
import { MutationObserver, type QueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../../api/queryKeys';
import {
  addTrips, changeTrips, moveTrips, type Ticked, type TripDateBody, type TripsDated, type TripTarget,
} from '../../../api/trips';
import { invalidateVisitedStatus } from '../../../utils/queryInvalidation';
import { dateLineAt, isCurrentOrigin, showDateLine, visitKey, type RowKey, type WriteOrigin } from '../visitRemovals';
import {
  answerGuesses, answerOffer, dropGuesses, dropHeldGuesses, forgetSession, noteGuesses, offerForTick, readSession,
  refusedDate, silence, writeSession, yearsMeet, type Guess, type OfferLine, type OfferSession, type Spot,
} from './dateOffer';

/**
 * The question about the dates the offer guessed, asked once a session before
 * the tick's own (#773): the guesses while it asks, then what its answer moved
 * with the year it carried and the one carried before, for its Undo.
 */
export type GuessesLine =
  | { kind: 'ask'; guesses: Guess[]; why?: string }
  | { kind: 'moved'; moved: Guess[]; date: TripDateBody; carried: OfferSession['carried']; before: OfferSession['carried'] };

/** The line on screen: under which row, what it says, and the visits and trips its answer moves. */
export interface CurrentOffer {
  at: RowKey;
  line: OfferLine;
  /** Asked before the line's own question when the tick turned a trip into past travels. */
  guesses: GuessesLine | null;
  /** The place the line was opened for last: its name, and where the next answer counts from. */
  where: Spot & { label: string };
  /** The visits the line's answer dates: places, works with their venue, regions. */
  visits: TripTarget[];
  trips: number[];
  client: QueryClient;
  /** The traveller whose tick opened it: the only one it is shown to, and whose session it reads. */
  owner: number;
  /** The tick's sign-in, checked again before a choice on the line stores or writes anything. */
  origin: WriteOrigin;
}

let current: CurrentOffer | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

function show(next: CurrentOffer | null): void {
  current = next;
  listeners.forEach(listener => listener());
  showDateLine(next);
}

export function useCurrentOffer(): CurrentOffer | null {
  return useSyncExternalStore(subscribe, () => current);
}

/** A trip write as every visit write is: under the visit-write key, the visits read again after it. */
function write(client: QueryClient, run: () => Promise<TripsDated>): Promise<TripsDated> {
  return new MutationObserver(client, {
    mutationKey: queryKeys.visited.write,
    mutationFn: run,
    onSuccess: () => invalidateVisitedStatus(client),
  }).mutate();
}

/**
 * Whether a write's answer may reach the line on screen: the same row, the
 * same tick, a sign-in still current. Another line opened meanwhile, under
 * the same row or another traveller's, is left as it is.
 */
const mine = (offer: CurrentOffer): boolean =>
  current?.at === offer.at && current.origin === offer.origin && isCurrentOrigin(offer.origin);

/** Whether two parts of a session hold the same, as the tab's storage gives them back. */
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * A write of the line's date that failed: refused because the place did not
 * stand then, it asks again saying why, and each part of the session the
 * answer changed (the year carried, the date followed, a past session turned
 * into a trip by "today") goes back to what it was `before` the answer, only
 * while it still holds what the answer set (`answered`), so a tick or an
 * answer since keeps its own; any other failure closes the line.
 */
function failedOn(offer: CurrentOffer, error: unknown, before?: OfferSession, answered?: OfferSession): void {
  const why = refusedDate(error);
  if (why && before && answered && isCurrentOrigin(offer.origin)) {
    const now = readSession(offer.owner);
    const back = Object.fromEntries((Object.keys(answered) as (keyof OfferSession)[])
      .filter(part => !same(before[part], answered[part]) && same(now[part], answered[part]))
      .map(part => [part, before[part]]));
    writeSession({ ...now, ...back }, offer.owner);
  }
  if (mine(offer)) {
    show(why && current
      ? { ...current, line: { kind: 'ask', count: current.line.count, first: null, why, seen: current.line.seen, stood: current.line.stood } }
      : null);
  }
}

/**
 * How many things the traveller met in a batch of visits: a work seen and the
 * visit its venue took with it are one, so the Venus de Milo seen at the
 * Louvre is never "these 2 places" (#2856).
 */
function thingsIn(visits: TripTarget[]): number {
  const venues = new Set(visits.flatMap(v => (v.of === 'work' && typeof v.venueId === 'number' ? [v.venueId] : [])));
  return visits.filter(v => !(v.of === 'place' && venues.has(v.id))).length;
}

/**
 * Save `date` on the line's visits: a new trip under each visit that has none
 * from this line yet, the line's own trips moved otherwise. A date refused
 * because the place did not stand then asks again, saying why, and takes back
 * what the answer changed in the session (`failedOn`), so the refused year is
 * carried to no other place (#2653); any other failure closes the line, which would
 * otherwise name a date nobody saved.
 * Trips saved on the offer's own guess of today (`guessed`, what the tick
 * gave a visit) are kept in the session to be asked about, whether or not
 * the line is still open.
 */
async function saveOn(
  offer: CurrentOffer, date: TripDateBody, guessed?: Ticked[], before?: OfferSession, answered?: OfferSession,
): Promise<void> {
  let answer: TripsDated;
  try {
    answer = offer.trips.length
      ? await write(offer.client, () => changeTrips(offer.trips, date))
      : await write(offer.client, () => addTrips(offer.visits, date));
  } catch (error) {
    failedOn(offer, error, before, answered);
    return;
  }
  if (guessed && isCurrentOrigin(offer.origin)) {
    const time = Date.now();
    const guesses = answer.trips.flatMap(({ visitOf, trip }) => {
      const visit = visitKey(visitOf);
      const met = guessed.find(t => visitKey(t.visitOf) === visit);
      return met ? [{ trip: trip.id, visit, label: met.name, lat: met.latitude, lon: met.longitude, time, date }] : [];
    });
    writeSession(noteGuesses(readSession(offer.owner), guesses), offer.owner);
  }
  if (!mine(offer) || !current) return;
  // The batch leaves out a visit removed meanwhile: the line says only what
  // was saved, and closes when nothing was. A work unticked meanwhile leaves
  // its venue's trip, which the line no longer names as the work seen.
  const saved = answer.trips;
  if (!saved.length) return show(null);
  const savedKeys = new Set(saved.map(s => visitKey(s.visitOf)));
  const visits = current.visits.filter(v => savedKeys.has(visitKey(v)));
  const seen = visits.some(v => v.of === 'work') ? current.line.seen : undefined;
  show({
    ...current,
    trips: saved.map(s => s.trip.id),
    visits,
    line: current.line.kind === 'saved' ? { ...current.line, count: thingsIn(visits), seen } : current.line,
  });
}

/** The question on screen about trips not yet saved, which the next tick moves down to itself; null where none is. */
function openQuestion(): CurrentOffer | null {
  return current && dateLineAt() !== null && current.line.kind === 'ask' && !current.trips.length ? current : null;
}

/**
 * A tick's answer, from the shell: what it saved and the line it opens, under
 * the row `at`, for the traveller who ticked. Nothing is stored or written for
 * a tick of an earlier sign-in.
 */
export function offerDate(at: RowKey, ticked: Ticked[], client: QueryClient, origin: WriteOrigin): void {
  if (!isCurrentOrigin(origin)) return;
  const { owner, createdAt } = origin;
  const place = ticked[0];
  const visits: TripTarget[] = ticked.map(t => ({ ...t.visitOf, venueId: t.venueId }));
  // A work seen is named with its venue, whose visit the tick gave too (#2856).
  const work = ticked.find(t => t.visitOf.of === 'work');
  const venue = work && ticked.find(t => t.visitOf.of === 'place' && t.visitOf.id === work.venueId);
  const tick = {
    time: Date.now(), lat: place.latitude, lon: place.longitude, count: thingsIn(visits), label: place.name,
    seen: work && { work: work.name, at: venue?.name ?? null },
    stood: ticked.map(t => t.stood),
  };
  // A question still on screen moves down to this tick; one closed is gone,
  // and so is one asked again about trips already saved, which a new trip
  // would not move (#2653).
  const open = openQuestion();
  // A question about places that never stood in one year is left undated
  // rather than joined: no answer could date them all (#3042).
  const pending = open && yearsMeet([...(open.line.stood ?? []), ...tick.stood], tick.time) ? open : null;
  // An account with no recorded sign-up time is read as not new.
  const created = createdAt ? Date.parse(createdAt) : null;
  const { session, save, guessed, line, today } = offerForTick(readSession(owner), tick, created, pending?.line ?? null);
  writeSession(session, owner);
  // The question about the guessed dates, still unanswered, moves down with the line's own.
  const unanswered = open?.guesses?.kind === 'ask' ? open.guesses : null;
  const guesses: GuessesLine | null = today ? { kind: 'ask', guesses: today } : unanswered;
  const offer: CurrentOffer = {
    at, client, owner, origin, visits: pending && line ? [...pending.visits, ...visits] : visits, trips: [],
    where: { lat: tick.lat, lon: tick.lon, label: tick.label },
    line: line ?? { kind: 'ask', count: 0, first: null },
    guesses,
  };
  show(line ? offer : null);
  if (save) void saveOn(offer, save, guessed ? ticked : undefined);
}

/** The line on screen while its tick's sign-in is still the current one: a choice on any other stores and writes nothing. */
const liveOffer = () => (current && isCurrentOrigin(current.origin) ? current : null);

/** The traveller's answer on the line: its date on every visit the line covers. */
export function answerDate(date: TripDateBody): void {
  const live = liveOffer();
  if (!live) return;
  const before = readSession(live.owner);
  const { session, line } = answerOffer(before, live.line, date, live.where, Date.now());
  // The traveller has said when for the line's own trips: they are no longer
  // a guess, unless the date is refused, which takes the guess back too.
  const answered = dropGuesses(session, g => !live.trips.includes(g.trip));
  writeSession(answered, live.owner);
  const offer = { ...live, line };
  show(offer);
  void saveOn(offer, date, undefined, before, answered);
}

/** The tick's own question, offering first the year carried now, as a tick far from the place that set it is. */
const offeringFirst = (line: OfferLine, carried: OfferSession['carried']): OfferLine =>
  (line.kind === 'ask' ? { ...line, first: carried && { year: carried.year, label: carried.label } } : line);

/**
 * The answer to the question about the guessed dates: every one of them moved
 * to `date`, each only while it still holds the date guessed, so a date the
 * traveller set meanwhile, here or in another tab, stays. The line then says
 * what moved, with an Undo, above the tick's own question, which offers
 * the year first; nothing moved, or a write that fails, leaves the tick's
 * own question alone, and a year refused because a place did not stand then
 * asks about the guesses again, saying why (#2653).
 */
export async function answerGuessedDates(date: TripDateBody): Promise<void> {
  const live = liveOffer();
  if (live?.guesses?.kind !== 'ask') return;
  const { guesses } = live.guesses;
  let answer: TripsDated;
  try {
    answer = await write(live.client, () => moveTrips(guesses.map(g => ({ id: g.trip, date, from: g.date }))));
  } catch (error) {
    // A year refused for one of the places asks again, saying why; any other failure drops the question.
    const why = refusedDate(error);
    if (mine(live) && current) show({ ...current, guesses: why ? { kind: 'ask', guesses, why } : null });
    return;
  }
  if (!mine(live) || !current) return;
  const moved = guesses.filter(g => answer.trips.some(t => t.trip.id === g.trip));
  if (!moved.length) return show({ ...current, guesses: null });
  const before = readSession(live.owner);
  const after = answerGuesses(before, moved, date);
  writeSession(after, live.owner);
  show({
    ...current,
    line: offeringFirst(current.line, after.carried),
    guesses: { kind: 'moved', moved, date, carried: after.carried, before: before.carried },
  });
}

/** "Today is right": the guessed dates stay, and the tick's own question is asked. */
export function keepGuessedDates(): void {
  const live = liveOffer();
  if (live) show({ ...live, guesses: null });
}

/**
 * The Undo of that answer: each trip it moved back to the date guessed, only
 * while it still holds the answer, and the year it carried taken back if no
 * later answer replaced it. A write that fails leaves the Undo to try again.
 */
export async function undoGuessedDates(): Promise<void> {
  const live = liveOffer();
  if (live?.guesses?.kind !== 'moved') return;
  const { moved, date, carried, before } = live.guesses;
  try {
    await write(live.client, () => moveTrips(moved.map(g => ({ id: g.trip, date: g.date, from: date }))));
  } catch {
    return;
  }
  if (!mine(live) || !current) return;
  const session = readSession(live.owner);
  if (session.carried !== carried) return show({ ...current, guesses: null });
  writeSession({ ...session, carried: before }, live.owner);
  show({ ...current, line: offeringFirst(current.line, before), guesses: null });
}

/** Visits removed (`visitKey`): the trips guessed under them went with them, and are never asked about. */
export function forgetGuessesOn(visits: string[]): void {
  dropHeldGuesses(g => !visits.includes(g.visit));
}

/** The cross: the line goes; a date it showed stays saved, a question it asked saves none. */
export function closeOffer(): void {
  show(null);
}

/** "Don't ask in this session": the line goes, and no line opens for SILENCE_HOURS or until the tab closes. */
export function silenceOffer(): void {
  const live = liveOffer();
  if (live) writeSession(silence(readSession(live.owner), Date.now()), live.owner);
  show(null);
}

/** Who is signed in changed (`forgetTraveller`): the offer on screen goes with its traveller. */
export function forgetOffer(): void {
  current = null;
  forgetSession();
  listeners.forEach(listener => listener());
}
