import { describe, expect, it } from 'vitest';
import { brokenOutlinesSentence } from './runLog.js';

describe('the places whose border is broken on OpenStreetMap, on the closing line (#3876)', () => {
  it('names each of them, and says nothing where there is none', () => {
    expect(brokenOutlinesSentence(['Ephesus (12)', 'Troy (34)'])).toBe(
      '. The outline read before is kept where the border is broken on OpenStreetMap now: Ephesus (12), Troy (34)',
    );
    expect(brokenOutlinesSentence([])).toBe('');
    expect(brokenOutlinesSentence(undefined)).toBe('');
  });
});
