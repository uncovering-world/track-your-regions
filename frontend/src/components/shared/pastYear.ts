/**
 * The year the lists are read as of (#2653, ADR-0217 decision 6, mock V4): a
 * traveller filling in a trip to Peru in 1980 sets "Places as of: 1980", and
 * the region's list, its counts, the region rows' counts and the map show what
 * stood and was listed then. One setting for the tab; none means today.
 *
 * **Held in the tab's memory only.** The year a traveller was somewhere is
 * their own data: it is in no address, no `localStorage` and no
 * `sessionStorage`, and it travels to the server only in the body of a read
 * under `/api/users/me`. A reload returns to today, and a change of who is
 * signed in forgets it (`forgetPastYear`, from `forgetTraveller`, which every
 * sign-out and session expiry calls). Only a signed-in traveller can set it,
 * since the control is shown to them alone: the year is never set for anyone
 * else, so the reads take it as it is.
 *
 * The menu offers the years the traveller gave in this tab, each with the
 * place it was given for ("The year you gave for Chavin"), which the date
 * line tells the list as it saves them (`noteLineOffer`); and the offer under
 * it asks once per year whether to show the lists as of it (`PastYearOffer`,
 * `answerYearOffer`).
 */

import { useState, useSyncExternalStore } from 'react';
import type { CurrentOffer } from './trips/offerRuntime';
import { isListYear, thisListYear } from '@tyr/shared/visits';

/** A year the traveller gave on a trip in this tab, and the place it was given for. */
export interface GivenYear {
  year: number;
  label: string;
}

interface PastYearState {
  /** The year the lists are read as of; null for today. */
  year: number | null;
  /** The years given in this tab, the latest first. */
  given: readonly GivenYear[];
  /** The years whose offer the traveller answered, either way. */
  answered: ReadonlySet<number>;
  /** The year the date line on screen saved, null while it saved none. */
  lineYear: number | null;
}

const TODAY: PastYearState = { year: null, given: [], answered: new Set(), lineYear: null };
let state: PastYearState = TODAY;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

function set(next: PastYearState): void {
  state = next;
  listeners.forEach(listener => listener());
}

/** Whether a year a trip carried is one to offer the lists of: a list year before this one, which today's lists answer. */
export function isPastYear(year: number, now = Date.now()): boolean {
  return isListYear(year, now) && year < thisListYear(now);
}

/** Show the lists as of `year`, or as of today with null. */
export function showYear(year: number | null): void {
  if (year === state.year) return;
  set({ ...state, year, answered: year === null ? state.answered : new Set([...state.answered, year]) });
}

/** Note a year the traveller gave on a trip, with the place it was given for. */
export function noteGivenYear(year: number, label: string): void {
  if (!isPastYear(year)) return;
  if (state.given[0]?.year === year && state.given[0].label === label) return;
  set({ ...state, given: [{ year, label }, ...state.given.filter(entry => entry.year !== year)] });
}

/**
 * The year the date line on screen saved, with the place it names, or null
 * once it saved none or went: what its offer asks about, and a past year the
 * menu offers from then on.
 */
function noteLineYear(year: number | null, label: string): void {
  if (year !== null) noteGivenYear(year, label);
  if (state.lineYear !== year) set({ ...state, lineYear: year });
}

/**
 * The year the date line on screen saved and the place it names, from its
 * offer: the tick's own, or while that is still asked the year its answer to
 * the guessed dates moved them to, Museo del Prado and Museo
 * Thyssen-Bornemisza to 2019; none once there is no line.
 */
export function noteLineOffer(offer: CurrentOffer | null): void {
  const line = offer?.line.kind === 'saved' ? offer.line : null;
  const moved = offer?.guesses?.kind === 'moved' ? offer.guesses : null;
  noteLineYear(line ? line.date.year : moved?.date.year ?? null, (line ? offer?.where.label : moved?.moved[0]?.label) ?? '');
}

/** The year the date line on screen saved, null while it saved none. */
export function useLineYear(): number | null {
  return useSyncExternalStore(subscribe, () => state.lineYear);
}

/** The offer of `year` was answered: it is not asked again in this tab. */
export function answerYearOffer(year: number): void {
  if (state.answered.has(year)) return;
  set({ ...state, answered: new Set([...state.answered, year]) });
}

/** Forget the year and what was given: a change of who is signed in. */
export function forgetPastYear(): void {
  isJustChosen = false;
  if (state !== TODAY) set(TODAY);
}

/** The year the lists are read as of, null for today. */
export function usePastYear(): number | null {
  return useSyncExternalStore(subscribe, () => state.year);
}

/** The years given in this tab, the latest first. */
export function useGivenYears(): readonly GivenYear[] {
  return useSyncExternalStore(subscribe, () => state.given);
}

/** Whether the date offer may ask to show `year`: a past year not shown and not answered yet. */
export function useYearOffered(year: number | null): boolean {
  return useSyncExternalStore(subscribe, () =>
    year !== null && isPastYear(year) && state.year !== year && !state.answered.has(year));
}

let isJustChosen = false;

/** A year chosen on the control itself: the list is read anew, and the control that comes with it takes the focus. */
export function chooseYear(year: number | null): void {
  isJustChosen = year !== state.year;
  showYear(year);
}

/** Whether the control was used to choose the year on screen, told once. */
export function takeYearChosen(): boolean {
  const was = isJustChosen;
  isJustChosen = false;
  return was;
}

/** Whether the control stands over the list: asked for, reading a past year, or just used to go back to today. */
export function usePastYearShown(): [boolean, () => void] {
  const year = usePastYear();
  const [isShown, setIsShown] = useState(() => isJustChosen);
  if (year !== null && !isShown) setIsShown(true);
  return [isShown || year !== null, () => setIsShown(true)];
}
