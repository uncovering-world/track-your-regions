/**
 * Tests for the page's promise about what visitors can see.
 *
 * The sentence claims nothing on the review page has changed what a visitor sees, and one
 * of the queue's kinds is a counter-example — so the claim is only true with the caveat,
 * and only honest when the caveat names the kind actually on screen. A curator who can
 * see a counter-example to a promise on the same screen learns to read past the promise.
 */

import { describe, it, expect } from 'vitest';
import { visibilityCaveat } from './ReviewPage';
import type { RowKind } from './queueRows';

function kinds(...list: RowKind[]): Set<RowKind> {
  return new Set(list);
}

describe('visibilityCaveat', () => {
  it('makes the promise unqualified when the exception is not on the page', () => {
    // The ordinary page: unread arrivals, conflicts, objects a run stopped finding. An
    // object flagged `missing` reads as ordinary on every reader-facing surface, so it is
    // genuinely no exception — naming one here would tell a curator something is hidden
    // when nothing is.
    expect(visibilityCaveat(kinds('missing', 'conflicts', 'waiting'))).toBe('.');
  });

  it('names the refusal, which was never shown at all', () => {
    const tail = visibilityCaveat(kinds('missing', 'refused'));

    expect(tail).toContain('our own rule for a list turned down');
    expect(tail).toContain('hidden already');
    expect(tail.startsWith(', except ')).toBe(true);
  });

  it('makes no exception of a withdrawn line, whose part readers see until it is answered', () => {
    // ADR-0216: a part whose line the list stopped giving stays shown until a curator
    // answers, so a caveat saying readers stopped seeing it would be the false promise.
    expect(visibilityCaveat(kinds('withdrawn'))).toBe('.');
  });
});
