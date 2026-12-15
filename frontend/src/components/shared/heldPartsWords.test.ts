import { describe, expect, it } from 'vitest';
import { heldPartsSentence } from './heldPartsWords';

describe('heldPartsSentence', () => {
  it('names the one part an item holds, and lists several', () => {
    expect(heldPartsSentence([])).toBeNull();
    expect(heldPartsSentence([{ ref: '1631-077', name: 'Köln-Deutz' }]))
      .toBe('This item holds another part of this site, Köln-Deutz (1631-077).');
    expect(heldPartsSentence([
      { ref: '1078bis-002', name: 'The Jewish Cemetery' }, { ref: '1078bis-003', name: 'St Procopius’ Basilica' },
    ])).toBe('This item holds other parts of this site: The Jewish Cemetery (1078bis-002), St Procopius’ Basilica (1078bis-003).');
  });
});
