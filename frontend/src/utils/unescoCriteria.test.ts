/**
 * Tests for naming UNESCO's selection criteria.
 *
 * The string is a claim by the source about why a place is on the List, so the two
 * properties worth pinning are that every numeral it names is kept and that each known
 * one carries a meaning a traveller can read.
 */

import { describe, it, expect } from 'vitest';
import { criterionLabel, parseCriteria, unescoCriterion } from './unescoCriteria';

describe('parseCriteria', () => {
  it('reads the source string the way the importer does', () => {
    // The Bamiyan Valley, as the export states it.
    const criteria = parseCriteria('(i)(ii)(iii)(iv)');
    expect(criteria.map(c => c.numeral)).toEqual(['i', 'ii', 'iii', 'iv']);
    expect(criteria.every(c => c.kind === 'cultural')).toBe(true);
  });

  it('gives each known numeral its label and its meaning, the meaning in at most 75 characters', () => {
    const [one] = parseCriteria('(i)');
    expect(one.label).toBe('Masterpiece of genius');
    expect(one.meaning).toBe('A masterpiece of human creative genius');
    const all = parseCriteria('(i)(ii)(iii)(iv)(v)(vi)(vii)(viii)(ix)(x)');
    expect(all.map(c => c.label)).toEqual([
      'Masterpiece of genius', 'Exchange of influences', 'Testimony to a civilisation', 'Outstanding of its type',
      'Traditional settlement', 'Tied to events or ideas', 'Natural beauty', 'Earth’s history', 'Living ecosystems',
      'Habitat for biodiversity',
    ]);
    for (const criterion of all) expect(criterion.meaning!.length, criterion.label).toBeLessThanOrEqual(75);
    // No numeral in what a screen shows.
    for (const criterion of all) expect(`${criterion.label} ${criterion.meaning}`).not.toMatch(/\b[ivx]+\b|\([ivx]+\)/);
  });

  it('names a criterion by its label from its code, with or without brackets', () => {
    expect(criterionLabel('(ii)')).toBe('Exchange of influences');
    expect(criterionLabel('vi')).toBe('Tied to events or ideas');
    expect(criterionLabel('(xi)')).toBe('Unknown criterion');
  });

  it('tells the natural criteria from the cultural ones', () => {
    // Getbol, Korean Tidal Flats: inscribed under (x) alone.
    const [ten] = parseCriteria('(x)');
    expect(ten.kind).toBe('natural');
    expect(unescoCriterion('vi')?.kind).toBe('cultural');
    expect(unescoCriterion('vii')?.kind).toBe('natural');
  });

  it('keeps a numeral the Guidelines do not have rather than losing part of the claim', () => {
    const criteria = parseCriteria('(ii)(xi)');
    expect(criteria.map(c => c.numeral)).toEqual(['ii', 'xi']);
    expect(criteria[1].meaning).toBeNull();
    expect(criteria[1].label).toBe('Unknown criterion');
  });

  it('reads nothing from a string with no bracketed numerals', () => {
    expect(parseCriteria('')).toEqual([]);
    expect(parseCriteria('cultural')).toEqual([]);
  });
});
