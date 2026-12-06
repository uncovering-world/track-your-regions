import { describe, expect, it } from 'vitest';
import { admissionMinimums } from './admissionMinimums.js';
import { surroundingsVerdict, SURROUNDINGS_CUT, yearCut, type Surroundings } from '../../services/sync/places/surroundingsCut.js';

describe('mandatory checks as the saved surroundings decision reached them', () => {
  // Skopje Clock Tower: the guides qualify it, but the year's readership floor decides its stay.
  const tower = { editions: 10, guideEditions: 2, readers: 2862 };
  const around: Surroundings = { groupSize: 805, topEditions: [32, 29], topGuideEditions: [6, 4], topReaders: [38000, 30000] };
  it.each([
    { held: false, yearly: 2728, line: 2728, result: 'passed' },
    { held: false, yearly: 3000, line: 3000, result: 'failed' },
    { held: true, yearly: 3000, line: 2400, result: 'passed' },
    { held: true, yearly: 4000, line: 3200, result: 'failed' },
  ] as const)('shows the saved yearly minimum: %j', ({ held, yearly, line, result }) => {
    const saved = surroundingsVerdict(tower, around, yearCut(SURROUNDINGS_CUT, yearly), held).why;
    // JSON round-trip represents the evidence persisted by the membership writer.
    expect(admissionMinimums(saved.code, JSON.parse(JSON.stringify(saved.evidence)))).toEqual([
      { signal: 'editions', value: 10, line: 2, result: 'passed' },
      { signal: 'readers', value: 2862, line, result },
    ]);
  });
  it('keeps minimums distinct from the neighbour-count floor on an isolated place', () => {
    const saved = surroundingsVerdict(tower, { ...around, groupSize: 1 }, SURROUNDINGS_CUT, true).why;
    expect(saved.code).toBe('too-few-neighbours');
    expect(admissionMinimums(saved.code, saved.evidence)).toEqual([
      { signal: 'editions', value: 10, line: 2, result: 'passed' },
      { signal: 'readers', value: 2862, line: 2400, result: 'passed' },
    ]);
  });
  it('stops at the language minimum and never claims readership was checked', () => {
    expect(admissionMinimums('under-surroundings-editions', { editions: 1, floor: 2 })).toEqual([
      { signal: 'editions', value: 1, line: 2, result: 'failed' },
      { signal: 'readers', value: null, line: null, result: 'notRead' },
    ]);
  });
  it('keeps the saved readership minimum, with no invented language figure', () => {
    expect(admissionMinimums('under-surroundings-readers', { readers: 2300, floor: 2400, held: true })).toEqual([
      { signal: 'editions', value: null, line: null, result: 'passed' },
      { signal: 'readers', value: 2300, line: 2400, result: 'failed' },
    ]);
  });
  it.each(['admitted-surroundings', 'stays-surroundings', 'below-surroundings-cut', 'too-few-neighbours', 'kept-surroundings-unread'] as const)(
    'knows the minimums passed before %s without substituting current thresholds', code => {
      expect(admissionMinimums(code, { editions: 6, readers: 8000, guideEditions: 2 })).toEqual([
        { signal: 'editions', value: 6, line: null, result: 'passed' },
        { signal: 'readers', value: 8000, line: null, result: 'passed' },
      ]);
    },
  );
});
