/**
 * The clauses two batch notices share: what refused and why, what was left
 * alone.
 *
 * `curationGateNotice.ts` (the admin's *Publish all waiting*) and the review
 * feed's batch answer (#852) report the same two things about a run of
 * per-object acts, and each clause is a claim that had to be corrected once for
 * saying something the response did not support — so they are written once.
 * Pure string assembly, no React, tested directly.
 */

import { plural } from './plural';
import { placeInSentence } from '@tyr/shared/commemorates';

/** The first five names, then a count — safe where the list is in the same sentence. */
export function namedWithRest(names: string[], cap = 5, at?: 'start'): string {
  const rest = names.length > cap ? ` and ${names.length - cap} more` : '';
  const shown = names.slice(0, cap).map((name, index) => placeInSentence(name, index === 0 ? at : undefined));
  return `${shown.join(', ')}${rest}`;
}

/**
 * One clause per distinct reason, naming the objects it applies to.
 *
 * The reasons are not interchangeable: the endpoint sends the server's 409 text for a
 * row holding a newer proposal and a generic "failed — open it" for a thrown database
 * error. Naming one of five can therefore explain a deadlock while the other four are
 * stale proposals, and the curator opens the wrong object first. Five names per
 * reason, then a count — safe here because its list is in the same sentence.
 */
export function refusalClauses(refused: Array<{ name: string; error: string }>): string[] {
  const byReason = new Map<string, string[]>();
  for (const r of refused) byReason.set(r.error, [...(byReason.get(r.error) ?? []), r.name]);
  return [...byReason].map(([reason, names]) => {
    // Quoted and attributed rather than spliced in after a count, because every
    // message `publishUnderLock` produces is phrased for one row ("This row is
    // holding a proposal from a different run — reload to see it"). Reading that
    // after "2 objects refused —" makes it a claim about a row that is not named.
    // Terminated here, because the notice joins clauses with a single space and the
    // server's reason carries no full stop of its own — without these the next clause
    // ran on from "reload to see it 3 objects outside your scope".
    if (names.length === 1) return `${namedWithRest(names, 1, 'start')} refused — ${reason}.`;
    return `${plural(names.length, 'object')} refused — ${namedWithRest(names)}. Each: “${reason}”.`;
  });
}

/**
 * What a region-scoped curator's batch left alone. Through `plural` like every
 * sibling clause: this is the one sentence whose only reader is such a curator, so
 * it is the one that most needs to say *what* was left rather than a bare number.
 */
export function outOfScopeClause(outOfScope: number): string[] {
  if (outOfScope === 0) return [];
  return [`${plural(outOfScope, 'object')} outside your scope, left alone.`];
}
