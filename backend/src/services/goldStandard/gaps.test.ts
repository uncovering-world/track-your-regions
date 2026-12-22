/**
 * The gap register tallied by class (#3294): a class counted by its cities, facts and subjects, the classes met in
 * most cities first, and the committed register read whole.
 */
import { describe, expect, it } from 'vitest';
import { readCoverageFiles } from '../catalogueCoverage/files.js';
import { repoFile } from '../../testSupport/repoFile.js';
import { renderGaps, tallyGaps, type Gap } from './gaps.js';
import { goldRegistry } from './registry.js';
import { validateGold } from './validate.js';

const gap = (subject: string, name: string, fact = `${subject} ${name}`): Gap => ({ fact, subject, class: name });

describe('tallyGaps', () => {
  const classes = [
    { class: 'attribution', verdict: 'asked' as const, issues: [7, 8], definition: 'a maker held as an attribution' },
    { class: 'bounded-date', verdict: 'prose' as const, definition: 'a date known only by its bounds' },
    { class: 'founding', verdict: 'prose' as const, definition: 'an institution\'s founding' },
  ];

  it('orders the classes met in most cities first, then by facts, then by name', () => {
    const rows = tallyGaps([
      gap('rome/pantheon', 'bounded-date'), gap('rome/pantheon', 'bounded-date', 'a second fact'), gap('rome/forum', 'bounded-date'),
      gap('rome/column', 'attribution'), gap('kyoto/kinkaku-ji', 'attribution'), gap('world/louvre', 'founding'),
    ], classes);
    expect(rows.map((row) => [row.class, row.cities, row.facts, row.subjects])).toEqual([
      ['attribution', ['kyoto', 'rome'], 2, 2],
      ['bounded-date', ['rome'], 3, 2],
      ['founding', [], 1, 1],
    ]);
    expect(rows[1]!.example).toBe('rome/pantheon bounded-date');
  });

  it('renders one row a class and the definitions', () => {
    const text = renderGaps(tallyGaps([gap('rome/column', 'attribution'), gap('kyoto/kinkaku-ji', 'attribution')], classes.slice(0, 1)));
    expect(text).toContain('2 facts in 1 class, met in 2 cities: kyoto, rome.');
    expect(text).toContain('| attribution | asked in #7, #8 | 2 | 2 | 2 | kyoto, rome | rome/column attribution |');
    expect(text).toContain('- **attribution**: a maker held as an attribution');
  });
});

describe('the committed gap register', () => {
  it('files every gap under a defined class, and every class holds a gap', () => {
    const gold = validateGold(repoFile('db', 'catalogue-coverage', 'gold'), goldRegistry(), readCoverageFiles(repoFile('db', 'catalogue-coverage')));
    expect(gold.problems.filter((problem) => /gap/.test(problem))).toEqual([]);
    const rows = tallyGaps(gold.gaps, gold.gapClasses);
    expect(rows.reduce((sum, row) => sum + row.facts, 0)).toBe(gold.gaps.length);
    expect(rows.every((row) => row.facts > 0)).toBe(true);
  });
});
