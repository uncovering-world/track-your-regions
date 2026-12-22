import { describe, expect, it } from 'vitest';
import { lineChecksSentence } from './runLog.js';

describe('the closing line on the Commemorates lines checked (#3365)', () => {
  it('says how many were checked, how many had a name refused and how many were left', () => {
    expect(lineChecksSentence({ checked: 606, dropped: 58, unread: 0 }))
      .toBe('. Commemorates lines: 606 checked against their articles, 58 had a name refused');
    expect(lineChecksSentence({ checked: 600, dropped: 58, unread: 6 }))
      .toBe('. Commemorates lines: 600 checked against their articles, 58 had a name refused, 6 left as they were, as Wikipedia or a model did not answer');
    expect(lineChecksSentence({ checked: 0, dropped: 0, unread: 6, limited: 'month' }))
      .toBe(". Commemorates lines: 0 checked against their articles, 0 had a name refused, 6 left as they were, as this month's AI spending limit was reached");
    expect(lineChecksSentence({ checked: 1000, dropped: 90, unread: 40, spent: true }))
      .toBe('. Commemorates lines: 1000 checked against their articles, 90 had a name refused, 40 left as they were, as this run had asked the most questions one may, and the next asks about them');
  });

  it('says nothing of a run that checks no line', () => {
    expect(lineChecksSentence(undefined)).toBe('');
    expect(lineChecksSentence({ checked: 0, dropped: 0, unread: 0 })).toBe('');
  });
});
