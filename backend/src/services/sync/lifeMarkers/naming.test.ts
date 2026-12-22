import { describe, expect, it } from 'vitest';
import { markerName } from './naming.js';

const people = (...names: string[]) => names.map(name => ({ name }));

describe('what a marker is called (ADR-0277)', () => {
  it('names the person and what the marker is', () => {
    expect(markerName('plaque', people('Ada Lovelace'))).toBe('Ada Lovelace plaque');
    expect(markerName('blue_plaque', people('Ada Lovelace'))).toBe('Ada Lovelace blue plaque');
    expect(markerName('stone', people('Franz Kafka'))).toBe('Franz Kafka memorial stone');
    expect(markerName('stele', people('Franz Kafka'))).toBe('Franz Kafka stele');
    expect(markerName('tablet', people('Franz Kafka'))).toBe('Franz Kafka tablet');
  });

  it('joins several people', () => {
    expect(markerName('plaque', people('Madeleine Renaud', 'Jean-Louis Barrault'))).toBe('Madeleine Renaud and Jean-Louis Barrault plaque');
    expect(markerName('plaque', people('A', 'B', 'C'))).toBe('A, B and C plaque');
  });
});
