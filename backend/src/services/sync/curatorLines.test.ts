import { describe, expect, it } from 'vitest';
import type { Commemorates } from '@tyr/shared/commemorates';
import { answerHolds, type LineAnswer } from './curatorLines.js';

/** The Cenotaph in Whitehall commemorates World War I (Q361); World War II (Q362) is another line. */
const line = (item: string, label: string): Commemorates => ({ via: 'commemorates', subjects: [{ item, label, articleUrl: null, readFrom: 'statement' }] });
const FIRST = line('Q361', 'World War I');
const SECOND = line('Q362', 'World War II');
const answered = (answer: LineAnswer['answer'], value: unknown, sinceWritten: boolean): LineAnswer => ({ answer, value, sinceWritten });

describe('a curator\'s answer about a line (#3365, ADR-0295 decision 8)', () => {
  it('holds the line they answered about since it was written, whichever way they answered', () => {
    expect(answerHolds(answered('published', FIRST, true), FIRST, null)).toBe(true);
    // Refusing another line leaves this one, which they saw beside it.
    expect(answerHolds(answered('refused', SECOND, true), FIRST, null)).toBe(true);
    expect(answerHolds(answered('published', FIRST, false), FIRST, null)).toBe(false);
  });

  it('holds back the very value they refused, however long ago, and no other', () => {
    expect(answerHolds(answered('refused', SECOND, false), FIRST, SECOND)).toBe(true);
    expect(answerHolds(answered('refused', SECOND, false), null, SECOND)).toBe(true);
    expect(answerHolds(answered('refused', SECOND, false), null, FIRST)).toBe(false);
  });

  it('holds an absent line only where they published its removal', () => {
    expect(answerHolds(answered('published', null, false), null, FIRST)).toBe(true);
    expect(answerHolds(answered('published', FIRST, false), null, FIRST)).toBe(false);
    expect(answerHolds(null, null, FIRST)).toBe(false);
  });
});
