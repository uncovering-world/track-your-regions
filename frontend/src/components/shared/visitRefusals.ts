import { useSyncExternalStore } from 'react';
import { ApiError } from '../../api/fetchUtils';
import { isCurrentOrigin, type WriteOrigin } from './visitRemovals';

/**
 * A tick or an untick the server refused (#2856), said on the screen rather
 * than left as a checkbox that did not move: a work a curator took off the
 * list meanwhile answers 404, a place gone before 1900 and a region not on
 * the map yet answer 409 with a sentence written for the traveller. One at a
 * time, since it answers the last click, and only to the traveller whose
 * write it was, in the sign-in that made it (`isCurrentOrigin`). `VisitRefusedSnackbar` draws it, once, in the shell.
 */

/**
 * What the refused write was on: what its words name where the server's are
 * not a traveller's. A `side` is the answer to which region of a place the
 * traveller was in, whose place stays offered when its 404 comes.
 */
export type VisitTarget = 'place' | 'work' | 'region' | 'side';

/**
 * A 404: what was ticked is no longer one a reader is offered, by the time the
 * write arrived; for a side, the traveller's visit on the place or a region
 * chosen is gone: under *Both* the sides before it stand, and it and the rest are not saved.
 */
const GONE: Record<VisitTarget, string> = {
  place: 'This place is no longer offered, so your visits were not changed. Reload the page to see the list as it is now.',
  work: 'This work is no longer offered, so your visits were not changed. Reload the page to see the list as it is now.',
  region: 'This region is no longer in this world view, so your visits were not changed. Reload the page to see it as it is now.',
  side: 'Your visit to this place, or a region you chose, is gone, so nothing from that region on was saved. Reload the page to see your visits as they are now.',
};

/**
 * Anything else: the server failed, or no answer came. The write may have
 * been made before its answer was lost, so nothing is said of the visits.
 */
const NOT_CONFIRMED = 'Saving this could not be confirmed. Reload the page to see your visits as they are now.';

/** A side's session that could not be renewed: under *Both* the sides before it stand, so the call's "nothing was done" would be false. */
const SIDE_SESSION_UNREACHABLE = 'Your session could not be renewed just now, so nothing from that region on was saved. Try again in a moment.';

/**
 * What the traveller reads of a refused visit write: the server's sentence
 * where it wrote one for them (a 409, or a session that could not be
 * renewed), what became of the thing ticked on a 404, whose own sentence
 * ("Treasure not found") is not theirs, and otherwise that saving could not
 * be confirmed.
 */
export function refusalWords(error: unknown, target: VisitTarget): string {
  if (error instanceof ApiError) {
    if (error.status === 404) return GONE[target];
    if (error.status === 409 && error.sentence) return error.sentence;
    if (error.code === 'SESSION_UNREACHABLE') return target === 'side' ? SIDE_SESSION_UNREACHABLE : error.message;
  }
  return NOT_CONFIRMED;
}

/** A refusal and whose write it was, in which sign-in (`WriteOrigin`). */
interface Refusal { error: Error; origin: WriteOrigin & { owner: number } }

let refusal: Refusal | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const emit = () => listeners.forEach(listener => listener());

/** Why a visit write was refused, kept for the traveller who made it. */
export function noteRefusedVisit(error: unknown, target: VisitTarget, origin: WriteOrigin | undefined): void {
  if (!isCurrentOrigin(origin)) return;
  refusal = { error: new Error(refusalWords(error, target)), origin };
  emit();
}

/** A visit write's `onError`: its refusal kept, for the traveller whose write it was (`onMutate`'s origin). */
export const refusedVisit = (target: VisitTarget) =>
  (error: unknown, _variables: unknown, origin: WriteOrigin | undefined): void => noteRefusedVisit(error, target, origin);

/** Dismissed, or answered by the next visit write. */
export function clearRefusedVisit(): void {
  if (refusal !== null) { refusal = null; emit(); }
}

/**
 * The refusal as `owner` may see it: none for another traveller, for no one
 * signed in, or for the same traveller once they signed out and in again,
 * which forgets what their visit writes left (`forgetTraveller`).
 */
export function useRefusedVisit(owner: number | undefined): Error | null {
  const held = useSyncExternalStore(subscribe, () => refusal);
  return held && held.origin.owner === owner && isCurrentOrigin(held.origin) ? held.error : null;
}
