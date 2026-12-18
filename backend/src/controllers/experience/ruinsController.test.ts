/**
 * The curate dialog's word on a place's ruins (#3135, ADR-0267): a ruin added
 * by hand joins the others, one dated or ended replaces itself and nothing
 * else, one taken off leaves the rest, and one already gone is said so.
 */

import { describe, expect, it } from 'vitest';
import type { SourcedDate, SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { changedRuin, ruinsAfter } from './ruinsController.js';

const on = (year: number): SourcedDate => ({ year, month: null, day: null, span: null, circa: false, property: null, statement: null });
const day = (year: number) => ({ year, month: null, day: null });
/** Urakami Cathedral in Nagasaki: in ruins from 1945 until 1958. */
const URAKAMI: SourcedPeriod = { from: on(1945), ended: true, until: on(1958), ending: null, what: null };
const HELD = [{ id: 51, period: URAKAMI, sourceId: 11 }];

describe('ruinsAfter (#3135)', () => {
  it('adds a ruin beside the held one, open where no end is given', () => {
    expect(ruinsAfter(HELD, { act: 'add', from: day(1600), until: null, reasonCode: 'place-history' })).toEqual([
      URAKAMI, { from: on(1600), ended: false, until: null, ending: null, what: null },
    ]);
  });

  it('dates or ends the ruin it names and nothing else', () => {
    expect(ruinsAfter(HELD, { act: 'change', ruinId: 51, from: day(1945), until: day(1959), reasonCode: 'rebuilt' })).toEqual([
      { ...URAKAMI, until: on(1959) },
    ]);
  });

  it('keeps an end the curator left as it was, with its precision and its source', () => {
    // The Odeon of Herodes Atticus, held in ruins from about 267, a source's reading, until 1953.
    const sacked: SourcedDate = { ...on(267), span: 'decade', circa: true, property: 'P576', statement: 'Q211184$x' };
    const odeon = [{ id: 52, period: { from: sacked, ended: true, until: on(1953), ending: null, what: null }, sourceId: 11 }];
    expect(ruinsAfter(odeon, { act: 'change', ruinId: 52, from: day(267), until: day(1950), reasonCode: 'rebuilt' })).toEqual([
      { from: sacked, ended: true, until: on(1950), ending: null, what: null },
    ]);
    // The history names what was written: the start kept as about the 260s, not a typed 267.
    expect(changedRuin(odeon, { act: 'change', ruinId: 52, from: day(267), until: day(1950), reasonCode: 'rebuilt' })).toEqual({
      act: 'change',
      from: { year: 267, month: null, day: null, span: 'decade', circa: true },
      until: { year: 1950, month: null, day: null, span: null, circa: false },
      was: {
        from: { year: 267, month: null, day: null, span: 'decade', circa: true },
        until: { year: 1953, month: null, day: null, span: null, circa: false },
      },
    });
    // A year the curator typed anew is theirs, exact and with no citation.
    expect(ruinsAfter(odeon, { act: 'change', ruinId: 52, from: day(268), until: day(1953), reasonCode: 'place-history' })).toEqual([
      { from: on(268), ended: true, until: on(1953), ending: null, what: null },
    ]);
  });

  it('takes one off, and says so where the ruin named is already gone', () => {
    expect(ruinsAfter(HELD, { act: 'remove', ruinId: 51, reasonCode: 'never-ruined' })).toEqual([]);
    expect(ruinsAfter(HELD, { act: 'remove', ruinId: 99, reasonCode: 'never-ruined' })).toBeNull();
    expect(ruinsAfter(HELD, { act: 'change', ruinId: 99, from: null, until: null, reasonCode: 'other' })).toBeNull();
  });
});
