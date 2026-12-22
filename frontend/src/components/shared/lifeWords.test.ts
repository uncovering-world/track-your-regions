import { describe, expect, it } from 'vitest';
import type { LifeAct } from '@tyr/shared/commemorates';
import { lifeWords } from './lifeWords';

const said = (name: string, acts: LifeAct[], near?: boolean) => {
  const { before, after } = lifeWords(acts, near);
  return `${before}${name}${after}`;
};

describe('lifeWords', () => {
  it('says what happened there', () => {
    expect(said('Albert Einstein', ['worked'])).toBe('Albert Einstein worked here');
    expect(said('Franz Kafka', ['born'])).toBe('Franz Kafka was born here');
    expect(said('John Cockcroft', ['born', 'lived'])).toBe('John Cockcroft was born and lived here');
  });

  it('tells the acts in the order of a life, whatever order they come in', () => {
    expect(said('Elin Pelin', ['died', 'worked', 'lived'])).toBe('Elin Pelin lived, worked and died here');
  });

  it('says near here of everything they did, where the inscription speaks of somewhere near', () => {
    expect(said('Ada Lovelace', ['lived'], true)).toBe('Ada Lovelace lived near here');
    expect(said('Charles Dickens', ['lived', 'born'], true)).toBe('Charles Dickens was born and lived near here');
  });

  it('claims no act where none was read, near or not', () => {
    expect(said('J. R. R. Tolkien', [])).toBe('A place in the life of J. R. R. Tolkien');
    expect(said('Karl Marx', [], true)).toBe('A place in the life of Karl Marx');
  });
});
