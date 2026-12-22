import { describe, expect, it } from 'vitest';
import { mayBeHomes, namedAfter, surnamesOf, type PoolBuilding } from './candidates.js';

const PEOPLE = [{ name: 'Yuri Gagarin' }, { name: 'José Martí' }, { name: 'Simón Bolívar' }];
const building = (item: string, more: Partial<PoolBuilding>): PoolBuilding => ({
  item, museum: false, home: false, livedIn: true, wikis: 1, titles: '', words: '', ...more,
});
const chosen = (...buildings: PoolBuilding[]) => [...mayBeHomes(buildings, surnamesOf(PEOPLE))];

describe('which places may be somebody\'s home (ADR-0293 decision 4)', () => {
  it('knows a surname by its last long word, without accents', () => {
    expect([...surnamesOf([...PEOPLE, { name: 'Lu Xun' }, { name: 'Louis XIV' }])]).toEqual(['gagarin', 'marti', 'bolivar', 'louis']);
  });

  it('takes a house museum three Wikipedias write about, and not one two do', () => {
    expect(chosen(building('Q1', { home: true, museum: true, wikis: 3 }), building('Q2', { home: true, museum: true, wikis: 2 }))).toEqual(['Q1']);
  });

  it('takes a museum described as a home, and not any museum', () => {
    expect(chosen(
      building('Q1', { museum: true, wikis: 3, words: 'biographical museum | former home of a painter' }),
      building('Q2', { museum: true, wikis: 9, words: 'railway museum' }),
    )).toEqual(['Q1']);
  });

  it('takes a museum or a house that holds a listed surname, however little known', () => {
    expect(chosen(
      building('Q1', { museum: true, titles: 'Museo Casa Natal de José Marti' }),
      building('Q2', { titles: 'Дом Gagarin' }),
      // A house with a listed surname and no word for a home, and one whose class nobody lives in.
      building('Q3', { titles: 'Villa Bolívar' }),
      building('Q4', { livedIn: false, museum: false, titles: 'Birthplace of Simón Bolívar' }),
    )).toEqual(['Q1', 'Q2']);
  });

  it('leaves out a surname 120 of the buildings hold', () => {
    const many = Array.from({ length: 120 }, (_, i) => building(`Q${i + 1}`, { museum: true, titles: `Museo Bolívar ${i}` }));
    expect(chosen(...many)).toEqual([]);
    expect(chosen(...many.slice(1))).toHaveLength(119);
  });
});

describe('whom a place is named after', () => {
  it('finds a word of their name in a title of any edition', () => {
    expect(namedAfter('Lu Xun', ['Lu Xun Museum'])).toBe(true);
    expect(namedAfter('Émile Zola', ['Maison d\'Emile Zola'])).toBe(true);
    expect(namedAfter('Franco Zeffirelli', ['Palazzo Viti', 'Палаццо Вити'])).toBe(false);
  });
  it('takes no word of two letters for a name', () => {
    expect(namedAfter('Li Bo', ['Museum of the Libyan Border'])).toBe(false);
  });
});
