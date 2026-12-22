import { describe, expect, it } from 'vitest';
import type { ListedPerson } from '../../famousPeople/people.js';
import { chooseHomes, isTheirMuseum, type ArticleLives, type HomePlace } from './choice.js';

const LISTED = new Map<string, ListedPerson>([
  ['Q1001', { wikidata: 'Q1001', name: 'Mahatma Gandhi', list: 'world' }],
  ['Q7327', { wikidata: 'Q7327', name: 'Yuri Gagarin', list: 'world' }],
  ['Q5', { wikidata: 'Q5', name: 'A Local Poet', list: 'local' }],
]);
const TEXT = { place: 'A house', text: 'They lived here.' };
const place = (item: string, wikis: number, more: Partial<HomePlace> = {}): HomePlace => ({
  item, titles: Object.fromEntries(Array.from({ length: wikis }, (_, i) => [`w${i}wiki`, `House ${item}`])), tomb: false, museum: false, statements: [], ...more,
});
const says = (...people: string[]): ArticleLives => people.map(person => ({ person, name: person, article: TEXT }));
const born = (person: string) => [{ person, act: 'born' as const, statement: `${person}$1` }];
const choose = (places: HomePlace[], read: Record<string, ArticleLives> = {}, held: string[] = []) => {
  const { chosen, standing, waiting } = chooseHomes(places, new Map(Object.entries(read)), LISTED, new Set(held));
  return { chosen: chosen.map(home => [home.place.item, ...home.lives.map(({ person }) => person)]), standing: standing.map(({ item }) => item), waiting };
};

describe('which houses become places (ADR-0293)', () => {
  it('takes a listed person by their statement or by the article, however little known the house', () => {
    expect(choose([place('Q10', 0, { statements: born('Q7327') }), place('Q11', 1)], { Q11: says('Q7327') }).chosen)
      .toEqual([['Q10', 'Q7327'], ['Q11', 'Q7327']]);
  });

  it('takes anybody else only at a house three Wikipedias write about', () => {
    expect(choose([place('Q10', 3), place('Q11', 2)], { Q10: says('Q900'), Q11: says('Q900') }).chosen).toEqual([['Q10', 'Q900']]);
  });

  it('names the house for the listed alone, the world list first', () => {
    const { chosen } = chooseHomes([place('Q10', 5, { statements: born('Q1001') })], new Map([['Q10', says('Q900', 'Q5', 'Q1001')]]), LISTED, new Set());
    expect(chosen[0].lives.map(({ name, list, statements, article }) => [name, list, statements.length, article !== null]))
      .toEqual([['Mahatma Gandhi', 'world', 1, true], ['A Local Poet', 'local', 0, true]]);
  });

  it('takes no tomb, whatever names it', () => {
    expect(choose([place('Q10', 9, { tomb: true, statements: born('Q7327') })], { Q10: says('Q7327') }).chosen).toEqual([]);
  });

  it('takes no house nobody is read at', () => {
    expect(choose([place('Q10', 9), place('Q11', 0)], { Q10: [] })).toEqual({ chosen: [], standing: [], waiting: 0 });
  });

  it('leaves a held house standing where its article is unread, and a new one waiting or in by a statement', () => {
    const unread = { Q10: 'unread', Q11: 'unread', Q12: 'unread' } as const;
    expect(choose([place('Q10', 3), place('Q11', 3), place('Q12', 3, { statements: born('Q7327') })], unread, ['Q10']))
      .toEqual({ chosen: [['Q12', 'Q7327']], standing: ['Q10'], waiting: 1 });
  });
});

describe("whether a place is the person's own museum (ADR-0294 decision 6)", () => {
  const theirs = (title: string, museum: boolean) => isTheirMuseum({
    place: place('Q10', 0, { titles: { enwiki: title }, museum }),
    lives: [{ person: 'Q7327', name: 'Yuri Gagarin', list: 'world', statements: [], article: TEXT }],
  });

  it('takes a museum named after them, and neither another museum nor a school that bears their name', () => {
    expect([theirs('Gagarin Museum (Saratov)', true), theirs('Museum of Technical Education', true), theirs('Gagarin Technical School', false)])
      .toEqual([true, false, false]);
  });
});
