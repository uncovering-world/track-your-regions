import { describe, expect, it } from 'vitest';
import { joinParagraphs, paragraphsOf } from './paragraphs.js';

describe('paragraphs', () => {
  it('reads back the paragraphs it writes, and drops the empty ones', () => {
    const text = joinParagraphs(['First paragraph.', '', 'Second paragraph.']);
    expect(text).toBe('First paragraph.\n\nSecond paragraph.');
    expect(paragraphsOf(text)).toEqual(['First paragraph.', 'Second paragraph.']);
  });

  it('takes a blank line with spaces in it as a break, and a single line break as none', () => {
    expect(paragraphsOf('One\n  \nTwo\nstill two')).toEqual(['One', 'Two\nstill two']);
    expect(paragraphsOf(null)).toEqual([]);
  });
});
