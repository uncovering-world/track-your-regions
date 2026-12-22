import { describe, expect, it } from 'vitest';
import type { LinkPeriod } from '../../../db/linkPeriodsWriter.js';
import { linkAction, withLinkTimes, type LinkGate } from './linkPeriodWrites.js';

const TODAY = { year: 2026, month: 12, day: 1 };
const MUSEUMS = 2;
const date = (year: number, month: number | null = null, day: number | null = null, statement: string | null = null) =>
  ({ year, month, day, span: null, circa: false, property: 'P276', statement });
const here = (from: number | null = null): LinkPeriod => ({ from: from === null ? null : date(from), ended: false, until: null, ending: null });
const left = (from: number | null, until: ReturnType<typeof date>, ending: LinkPeriod['ending'] = 'lost'): LinkPeriod =>
  ({ from: from === null ? null : date(from), ended: true, until, ending });
const held = (periods: LinkPeriod[], sourceId = MUSEUMS, decided = false) => ({ periods, sourceId, decided });
const gate = (over: Partial<LinkGate> = {}): LinkGate => ({ sourceId: MUSEUMS, gated: true, seen: true, refused: false, ...over });

// The Concert: hanging at the Gardner, read as gone since 18 March 1990.
const CONCERT_LEFT = [left(1892, date(1990, 3, 18))];

describe('linkAction', () => {
  it('keeps a list the link already holds', () => {
    expect(linkAction(held(CONCERT_LEFT), CONCERT_LEFT, gate(), TODAY)).toBe('keep');
  });

  it('asks the curator before a work a reader sees leaves the list', () => {
    expect(linkAction(undefined, CONCERT_LEFT, gate(), TODAY)).toBe('held');
    expect(linkAction(undefined, CONCERT_LEFT, gate({ gated: false }), TODAY)).toBe('held');
  });

  it('writes the end on a link no reader saw: the Concert arrives with its end', () => {
    expect(linkAction(undefined, CONCERT_LEFT, gate({ seen: false }), TODAY)).toBe('written');
  });

  it('does not ask again what a curator kept the work here against', () => {
    expect(linkAction(undefined, CONCERT_LEFT, gate({ refused: true }), TODAY)).toBe('keep');
  });

  it('lets a first date through: the Mona Lisa, undated, read as here since 1797', () => {
    expect(linkAction(held([here()]), [here(1797)], gate(), TODAY)).toBe('passed');
    expect(linkAction(undefined, [here(1797)], gate(), TODAY)).toBe('passed');
  });

  it('lets a difference before 1900 through, the work gone today alike', () => {
    const before = [left(1850, date(1897))];
    const after = [left(1850, date(1897, 6, 3))];
    expect(linkAction(held(before), after, gate(), TODAY)).toBe('passed');
  });

  it('asks a change after 1900 under a gated source, and writes it under an ungated one', () => {
    const before = [left(1892, date(1990))];
    expect(linkAction(held(before), CONCERT_LEFT, gate(), TODAY)).toBe('held');
    expect(linkAction(held(before), CONCERT_LEFT, gate({ gated: false }), TODAY)).toBe('written');
  });

  it('leaves what a curator decided, and what another source set, but for an end a reader would see', () => {
    // A curator's "here since 1892": a later start is kept, the theft asked, and a no to it stands.
    expect(linkAction(held([here(1892)], MUSEUMS, true), [here(1893)], gate(), TODAY)).toBe('keep');
    expect(linkAction(held([here(1892)], MUSEUMS, true), CONCERT_LEFT, gate(), TODAY)).toBe('held');
    expect(linkAction(held([here(1892)], MUSEUMS, true), CONCERT_LEFT, gate({ refused: true }), TODAY)).toBe('keep');
    expect(linkAction(held([here(1892)], MUSEUMS, true), CONCERT_LEFT, gate({ seen: false }), TODAY)).toBe('keep');
    expect(linkAction(held([here(1890)], 5), [here(1892)], gate(), TODAY)).toBe('keep');
    expect(linkAction(held([here(1890)], 5), CONCERT_LEFT, gate(), TODAY)).toBe('held');
  });
});

describe('withLinkTimes', () => {
  it('files a work\'s periods with its other rewrites, one entry per work', () => {
    const field = { field: 'periods', old: null, new: CONCERT_LEFT, significance: 'minor' as const, curatedConflict: false, held: true };
    const named = { field: 'name', old: 'Concert', new: 'The Concert', significance: 'minor' as const, curatedConflict: false, held: false };
    const merged = withLinkTimes(
      [{ item: { name: 'The Concert', ref: 'Q1169395' }, fields: [named] }],
      [{ item: { name: 'The Concert', ref: 'Q1169395' }, fields: [field] }, { item: { name: 'The Storm', ref: 'Q2246489' }, fields: [field] }],
    );
    expect(merged).toEqual([
      { item: { name: 'The Concert', ref: 'Q1169395' }, fields: [named, field] },
      { item: { name: 'The Storm', ref: 'Q2246489' }, fields: [field] },
    ]);
  });
});
