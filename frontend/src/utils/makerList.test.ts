import { describe, expect, it } from 'vitest';
import { makersSentence } from './makerList';

describe('makersSentence', () => {
  it('names each role as the card does, in the roles\' order, plural over several (#2651)', () => {
    // The Lincoln Memorial: made by Daniel Chester French to Henry Bacon's design.
    expect(makersSentence([
      { label: 'Henry Bacon', role: 'architect' }, { label: 'Daniel Chester French', role: 'creator' },
    ])).toBe('Made by: Daniel Chester French; Architect: Henry Bacon');
    // The Arc de Triomphe's four architects.
    expect(makersSentence(['Jean Chalgrin', 'Louis-Robert Goust', 'Jean-Nicolas Huyot', 'Abel Blouet']
      .map(label => ({ label, role: 'architect' }))))
      .toBe('Architects: Jean Chalgrin, Louis-Robert Goust, Jean-Nicolas Huyot, Abel Blouet');
  });

  it('says after a name that it is held by attribution (ADR-0320)', () => {
    // Shōren-in's garden, which Wikidata names Sōami and Kobori Enshū for "allegedly".
    expect(makersSentence([{ label: 'Sōami', role: 'architect', attributed: true }, { label: 'Kobori Enshū', role: 'architect' }]))
      .toBe('Architects: Sōami (attributed), Kobori Enshū');
  });

  it('says nothing of a value that names no maker, a list of plain names among them', () => {
    expect(makersSentence(null)).toBeNull();
    expect(makersSentence([])).toBeNull();
    expect(makersSentence(['Ivan Shishkin'])).toBeNull();
  });
});
