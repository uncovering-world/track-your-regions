import { describe, expect, it } from 'vitest';
import type { ChangeSetResult, FieldSignificance } from './changeSet.js';
import { fileChange, gateVerdict, nothingFiled, withFiled, type GateQuestion, type GateVerdict } from './gate.js';

const UNCHANGED: ChangeSetResult = {
  changeType: 'unchanged', changedFields: [], significance: null, curatedConflicts: [], heldFields: [],
};

const change = (field: string, significance: FieldSignificance = 'minor') => ({ field, old: null, new: 'read', significance });

describe('gateVerdict', () => {
  const cases: [string, GateQuestion, GateVerdict][] = [
    ['writes where nothing holds the place', { claimed: false, held: false }, 'written'],
    ['asks about a change to what a reader sees', { claimed: false, held: true }, 'held'],
    ['lets a rewrite that replaces no fact through', { claimed: false, held: true, pass: 'first-makers' }, 'passed'],
    ['says so of a trusted source\'s too', { claimed: false, held: false, pass: 'first-makers' }, 'passed'],
    ['keeps a curator\'s word before the gate', { claimed: true, held: true }, 'claimed'],
    ['keeps a curator\'s word before a pass', { claimed: true, held: true, pass: 'unseen' }, 'claimed'],
    ['keeps a curator\'s word before a question asked of any source', { claimed: true, held: false, asksAlways: true }, 'claimed'],
    ['asks a trusted source what is a curator\'s to settle', { claimed: false, held: false, asksAlways: true }, 'held'],
    ['asks it though it also fills a blank', { claimed: false, held: true, pass: 'first-date', asksAlways: true }, 'held'],
  ];
  it.each(cases)('%s', (_name, question, verdict) => {
    expect(gateVerdict(question)).toBe(verdict);
  });
});

describe('fileChange', () => {
  it('files each verdict in its own bucket, with the flags that follow from it', () => {
    const filed = nothingFiled();
    fileChange(filed, 'claimed', change('a'));
    fileChange(filed, 'held', change('b'));
    fileChange(filed, 'passed', change('c'), 'first-date');
    fileChange(filed, 'written', change('d'));

    expect(filed.claimed).toEqual([{ ...change('a'), curatedConflict: true, held: false }]);
    expect(filed.held).toEqual([{ ...change('b'), curatedConflict: false, held: true }]);
    expect(filed.written).toEqual([
      { ...change('c'), curatedConflict: false, held: false, passedTheGate: 'first-date' },
      { ...change('d'), curatedConflict: false, held: false },
    ]);
  });

  it('names no pass on a value that did not need one', () => {
    const filed = nothingFiled();
    fileChange(filed, 'written', change('a'), 'first-date');
    fileChange(filed, 'held', change('b'), 'first-date');
    expect(filed.written[0]).not.toHaveProperty('passedTheGate');
    expect(filed.held[0]).not.toHaveProperty('passedTheGate');
  });
});

describe('withFiled', () => {
  const filedAs = (verdict: GateVerdict, significance?: FieldSignificance) => {
    const filed = nothingFiled();
    fileChange(filed, verdict, change('a', significance));
    return filed;
  };

  it('answers the same change set where nothing was filed', () => {
    expect(withFiled(UNCHANGED, undefined)).toBe(UNCHANGED);
    expect(withFiled(UNCHANGED, nothingFiled())).toBe(UNCHANGED);
  });

  it('makes a row updated by what was written, never by what was refused', () => {
    expect(withFiled(UNCHANGED, filedAs('written')).changeType).toBe('updated');
    expect(withFiled(UNCHANGED, filedAs('held')).changeType).toBe('unchanged');
    expect(withFiled(UNCHANGED, filedAs('claimed')).changeType).toBe('unchanged');
  });

  it('leaves a created row created', () => {
    expect(withFiled({ ...UNCHANGED, changeType: 'created' }, filedAs('written')).changeType).toBe('created');
  });

  it('weighs a row as its heaviest entry, a refused one included', () => {
    expect(withFiled(UNCHANGED, filedAs('held', 'major')).significance).toBe('major');
    expect(withFiled({ ...UNCHANGED, significance: 'major' }, filedAs('written')).significance).toBe('major');
    expect(withFiled(UNCHANGED, filedAs('written')).significance).toBe('minor');
  });

  it('adds to what the change set already holds', () => {
    const once = withFiled(UNCHANGED, filedAs('held'));
    expect(withFiled(once, filedAs('held')).heldFields).toHaveLength(2);
  });
});
