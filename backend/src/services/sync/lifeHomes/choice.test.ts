import { describe, expect, it } from 'vitest';
import type { ListedPerson } from '../../famousPeople/people.js';
import { chooseHomes, isTheirMuseum, type ArticleLives, type HomePlace } from './choice.js';

const LISTED = new Map<string, ListedPerson>([
  ['Q1001', { wikidata: 'Q1001', name: 'Mahatma Gandhi', list: 'world' }],
  ['Q7327', { wikidata: 'Q7327', name: 'Yuri Gagarin', list: 'world' }],
  ['Q5', { wikidata: 'Q5', name: 'A Local Poet', list: 'local' }],
]);
const TEXT = { place: 'A house', text: 'They lived here.' };
/** What a biography says of a place; nothing here reads it. */
const PASSAGES = { place: 'A house', text: 'They lived there.' };
const place = (item: string, wikis: number, more: Partial<HomePlace> = {}): HomePlace => ({
  item, titles: Object.fromEntries(Array.from({ length: wikis }, (_, i) => [`w${i}wiki`, `House ${item}`])), tomb: false, museum: false, confines: false, statements: [], ...more,
});
const says = (...people: string[]): ArticleLives => people.map(person => ({ person, name: person, article: TEXT }));
const born = (person: string) => [{ person, act: 'born' as const, statement: `${person}$1` }];
const choose = (places: HomePlace[], read: Record<string, ArticleLives> = {}, held: Record<string, string[]> = {}, unknown: string[] = []) => {
  const { chosen, standing, waiting, noArticle } = chooseHomes(places, new Map(Object.entries(read)), LISTED, new Map(Object.entries(held)), new Set(unknown));
  return { chosen: chosen.map(home => [home.place.item, ...home.lives.map(({ person }) => person)]), standing: standing.map(({ item }) => item), waiting, noArticle };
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
    const { chosen } = chooseHomes([place('Q10', 5, { statements: born('Q1001') })], new Map([['Q10', says('Q900', 'Q5', 'Q1001')]]), LISTED, new Map(), new Set());
    expect(chosen[0].lives.map(({ name, list, statements, article }) => [name, list, statements.length, article !== null]))
      .toEqual([['Mahatma Gandhi', 'world', 1, true], ['A Local Poet', 'local', 0, true]]);
  });

  it('takes no tomb, whatever names it', () => {
    expect(choose([place('Q10', 9, { tomb: true, statements: born('Q7327') })], { Q10: says('Q7327') }).chosen).toEqual([]);
  });

  it('takes no house nobody is read at', () => {
    expect(choose([place('Q10', 9), place('Q11', 0)], { Q10: [] })).toEqual({ chosen: [], standing: [], waiting: 0, noArticle: 0 });
  });

  it('leaves a held house standing where its article is unread, and a new one waiting or in by a statement', () => {
    const unread = { Q10: 'unread', Q11: 'unread', Q12: 'unread', Q13: 'no-article', Q14: 'no-article' } as const;
    const places = [place('Q10', 3), place('Q11', 3), place('Q12', 3, { statements: born('Q7327') }), place('Q13', 3), place('Q14', 1)];
    expect(choose(places, unread, { Q10: ['Q900'], Q13: ['Q900'] }))
      .toEqual({ chosen: [['Q12', 'Q7327']], standing: ['Q10', 'Q13'], waiting: 1, noArticle: 1 });
  });

  it('decides a held house in no edition read by its statements alone, and waits for no copy with it', () => {
    const places = [place('Q10', 1, { statements: born('Q7327') }), place('Q11', 1)];
    expect(choose(places, {}, { Q10: ['Q7327'], Q11: ['Q7327'] }))
      .toEqual({ chosen: [['Q10', 'Q7327']], standing: [], waiting: 0, noArticle: 0 });
  });

  it('takes a person by their biography, beside whom the house\'s article names, and once where both do (ADR-0336)', () => {
    const told = { lives: [{ person: 'Q7327', acts: ['worked' as const], passages: PASSAGES }], unread: false };
    const { chosen } = chooseHomes(
      [place('Q10', 0, { biographies: told }), place('Q11', 3, { biographies: told }), place('Q12', 3, { biographies: told }), place('Q13', 9, { tomb: true, biographies: told })],
      new Map([['Q11', says('Q1001', 'Q900')], ['Q12', says('Q7327')]]), LISTED, new Map(), new Set(),
    );
    expect(chosen.map(home => [home.place.item, ...home.lives.map(({ name, article, biography }) => [name, article !== null, biography?.acts])])).toEqual([
      ['Q10', ['Yuri Gagarin', false, ['worked']]],
      ['Q11', ['Mahatma Gandhi', true, undefined], ['Yuri Gagarin', false, ['worked']]],
      ['Q12', ['Yuri Gagarin', true, ['worked']]],
    ]);
  });

  it('takes nobody off a house for a listed person whom their biography alone brings there', () => {
    const [IVANA, DONALD, DALI, GALA] = ['Q242351', 'Q22686', 'Q5577', 'Q464056'];
    const listed = new Map<string, ListedPerson>([
      [IVANA, { wikidata: IVANA, name: 'Ivana Trump', list: 'world' }], [DALI, { wikidata: DALI, name: 'Salvador Dalí', list: 'world' }],
    ]);
    const told = (person: string) => ({ biographies: { lives: [{ person, acts: ['lived' as const], passages: PASSAGES }], unread: false } });
    const places = [
      place('Trump Tower', 30, told(IVANA)), place('Castle of Púbol', 12, told(DALI)),
      // At a house few Wikipedias write about nobody else enters, and a statement leaves the listed alone.
      place('Q11', 2, told(IVANA)), place('Q12', 30, { ...told(IVANA), statements: born(IVANA) }),
    ];
    const read = { 'Trump Tower': says(DONALD), 'Castle of Púbol': says(GALA), Q11: says(DONALD), Q12: says(DONALD) };
    const { chosen } = chooseHomes(places, new Map(Object.entries(read)), listed, new Map([['Trump Tower', [DONALD]], ['Castle of Púbol', [GALA]]]), new Set());
    expect(chosen.map(home => [home.place.item, ...home.lives.map(({ person }) => person)]))
      .toEqual([['Trump Tower', IVANA, DONALD], ['Castle of Púbol', DALI, GALA], ['Q11', IVANA], ['Q12', IVANA]]);
  });

  it('leaves a held house standing where a biography went unread, and a new one waiting or in by what was read', () => {
    const unread = { lives: [], unread: true };
    const places = [
      place('Q10', 3, { biographies: unread }), place('Q11', 3, { biographies: unread }), place('Q12', 3, { biographies: unread }),
      place('Q13', 3, { biographies: { lives: [], unread: false } }),
    ];
    expect(choose(places, { Q10: says('Q7327'), Q12: says('Q7327') }, { Q10: ['Q7327'], Q13: ['Q7327'] }))
      .toEqual({ chosen: [['Q12', 'Q7327']], standing: ['Q10'], waiting: 1, noArticle: 0 });
  });

  it('leaves a held house standing where the Wikidata copy no longer holds its person, and lets it go where it does', () => {
    const places = [place('Q10', 3), place('Q11', 3)];
    const { chosen, standing } = choose(places, { Q10: [], Q11: [] }, { Q10: ['Q900'], Q11: ['Q901'] }, ['Q900']);
    expect({ chosen, standing }).toEqual({ chosen: [], standing: ['Q10'] });
    // The article names somebody else besides, which says nothing of the one it is held for.
    expect(choose([place('Q10', 3)], { Q10: says('Q901') }, { Q10: ['Q900'] }, ['Q900'])).toMatchObject({ chosen: [], standing: ['Q10'] });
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
