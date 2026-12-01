import { describe, expect, it } from 'vitest';
import { makersOfStatements, type MakerStatement } from './makers.js';

// The Arc de Triomphe's (Q64436) four architects, with each P84 statement's start (P580) as the dump spells it.
const CHALGRIN: MakerStatement = { item: 'Q525487', label: 'Jean-François Chalgrin', role: 'architect', start: '+1806-00-00T00:00:00Z' };
const GOUST: MakerStatement = { item: 'Q3260862', label: 'Louis-Robert Goust', role: 'architect', start: '+1811-00-00T00:00:00Z' };
const HUYOT: MakerStatement = { item: 'Q3168208', label: 'Jean-Nicolas Huyot', role: 'architect', start: '+1823-00-00T00:00:00Z' };
const BLOUET: MakerStatement = { item: 'Q3119629', label: 'Guillaume Abel Blouet', role: 'architect', start: '+1832-00-00T00:00:00Z' };

const labels = (statements: MakerStatement[]) => makersOfStatements(statements).map(maker => maker.label);

describe('makersOfStatements (#2651)', () => {
  it('lists the Arc de Triomphe\'s architects in the order they worked', () => {
    expect(labels([BLOUET, HUYOT, CHALGRIN, GOUST])).toEqual([
      'Jean-François Chalgrin', 'Louis-Robert Goust', 'Jean-Nicolas Huyot', 'Guillaume Abel Blouet',
    ]);
  });

  it('puts a statement with no start after the dated ones, in the order it was read', () => {
    const undated = (item: string, label: string): MakerStatement => ({ item, label, role: 'architect', start: undefined });
    expect(labels([undated('Q9450201', 'Second Read'), GOUST, undated('Q9450202', 'Third Read'), CHALGRIN]))
      .toEqual(['Jean-François Chalgrin', 'Louis-Robert Goust', 'Second Read', 'Third Read']);
  });

  it('orders within a role only, and keeps one maker once per role', () => {
    // The Lincoln Memorial (Q213559): Daniel Chester French its sculptor, Henry Bacon its architect, read twice.
    const french: MakerStatement = { item: 'Q720910', label: 'Daniel Chester French', role: 'creator', start: undefined };
    const bacon: MakerStatement = { item: 'Q2530379', label: 'Henry Bacon', role: 'architect', start: undefined };
    expect(makersOfStatements([french, bacon, bacon])).toEqual([
      { item: 'Q720910', label: 'Daniel Chester French', role: 'creator' },
      { item: 'Q2530379', label: 'Henry Bacon', role: 'architect' },
    ]);
  });
});
