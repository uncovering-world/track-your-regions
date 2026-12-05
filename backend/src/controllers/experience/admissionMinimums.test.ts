import { describe, expect, it } from 'vitest';
import { admissionMinimums } from './admissionMinimums.js';

describe('mandatory checks as the saved surroundings decision reached them', () => {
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
