import { describe, expect, it } from 'vitest';
import type { ListedPerson } from '../../famousPeople/people.js';
import { askedAbout, ListedNames, PEOPLE_AN_ARTICLE, titlesNamed } from './named.js';

const person = (wikidata: string, name: string): ListedPerson => ({ wikidata, name, list: 'world' });
const PEOPLE = [
  person('Q7327', 'Yuri Gagarin'), person('Q5582', 'Vincent van Gogh'), person('Q991', 'Fyodor Dostoevsky'),
  person('Q23114', 'Lu Xun'), person('Q9682', 'Elizabeth II'), person('Q179157', 'The Notorious B.I.G.'), person('Q79972', 'James VI and I'), person('Q1067', 'Dante Alighieri'), person('Q692', 'William Shakespeare'), person('Q762', 'Voltaire'), person('Q6691', 'Homer'),
];
const NAMES = new Map([
  ['ru', new Map([['Q7327', 'Юрий Алексеевич Гагарин'], ['Q991', 'Фёдор Михайлович Достоевский']])],
  ['zh', new Map([['Q23114', '鲁迅']])],
]);
const named = (language: string, text: string) => new ListedNames(PEOPLE, NAMES, language).in(text).map(({ wikidata }) => wikidata);

describe('the listed people a text names (ADR-0293 decision 3)', () => {
  it.each([
    ['a bent name and a patronymic', 'ru', 'Дом, где прошло детство Юрия Алексеевича Гагарина', ['Q7327']],
    ['initials', 'ru', 'Музей-квартира Ф. М. Достоевского', ['Q991']],
    ['a surname first', 'ru', 'Гагарин, Юрий — лётчик', ['Q7327']],
    ['a name in a script with no spaces', 'zh', '北京鲁迅博物馆是', ['Q23114']],
    ['the English name in another edition', 'de', 'Das Haus von William Shakespeare', ['Q692']],
    ['a queen by her number', 'en', 'Elizabeth II stayed at Balmoral', ['Q9682']],
    ['a name of one word', 'fr', 'Le château de Voltaire à Ferney', ['Q762']],
  ])('finds %s', (_what, language, text, people) => {
    expect(named(language, text)).toEqual(people);
  });

  it.each([
    ['a brother', 'en', 'Theo van Gogh sold it in 1890'],
    ['a lone letter or number', 'en', 'The house and I: Queen Elizabeth opened it, James and Anna B. G. ran it until World War II'],
    ['a surname alone, as a street carries it', 'ru', 'Музей на улице Гагарина в Калуге'],
    ['a shorter word', 'en', 'It was home to a family of weavers'],
    ['another Yuri', 'en', 'Yuri Dolgorukiy built it'],
    ['nobody', 'en', 'A house of 1780'],
  ])('does not take %s for them', (_what, language, text) => {
    expect(named(language, text)).toEqual([]);
  });
});

it('names the listed in the order the text does, so the fifteen asked about begin with the house\'s own', () => {
  expect(named('en', 'Vincent van Gogh lived here; Voltaire and Dante Alighieri are on the shelves, and Fyodor Dostoevsky'))
    .toEqual(['Q5582', 'Q762', 'Q1067', 'Q991']);
});

describe('the linked titles a text names', () => {
  it('finds one whole or by its longest word, in the order of the text', () => {
    expect(titlesNamed('The house of Leo Tolstoy and of Sofia Behrs in Moscow', ['Moscow', 'Paris', 'Tolstoy, Leo', 'Sophia Tolstaya (writer)', 'Sofia']))
      .toEqual(['Tolstoy, Leo', 'Sofia', 'Moscow']);
  });
  it('finds one the text writes with its stress', () => {
    expect(titlesNamed('Дом-музей Ви́ктора Миха́йловича Васнецо́ва — музей', ['Васнецов, Виктор Михайлович'])).toHaveLength(1);
  });
  it('finds nothing by a short word', () => {
    expect(titlesNamed('A house of the poet', ['Li Po (poet)', '(disambiguation)'])).toEqual([]);
  });
});

describe('whom one article is asked about', () => {
  const linkedAs = (wikidata: string, name: string, title = name) => ({ wikidata, name, title });
  const namesAsked = (...given: Parameters<typeof askedAbout>) => askedAbout(...given).map(({ name }) => name);

  it('asks of the listed first, of nobody twice, and of no more than the most an article is asked about', () => {
    const linked = Array.from({ length: PEOPLE_AN_ARTICLE + 5 }, (_, i) => ({ wikidata: `Q${i + 100}`, name: `Person ${i}`, title: `Person ${i}` }));
    const asked = askedAbout('Gagarin was born here', [PEOPLE[0]], [{ wikidata: 'Q7327', name: 'Gagarin', title: 'Gagarin' }, ...linked]);
    expect(asked).toHaveLength(PEOPLE_AN_ARTICLE);
    expect(asked.slice(0, 2)).toEqual([{ wikidata: 'Q7327', name: 'Yuri Gagarin' }, { wikidata: 'Q100', name: 'Person 0' }]);
  });

  it('asks nothing of a name of one word that only stands in a longer one', () => {
    const prophet = person('Q9458', 'Muhammad');
    const poet = { wikidata: 'Q484141', name: 'Muhammad Iqbal', title: 'Muhammad Iqbal' };
    const asked = (text: string) => askedAbout(text, [prophet], [poet]).map(({ wikidata }) => wikidata);
    expect(asked('Iqbal Manzil is the birthplace of the poet Muhammad Iqbal in Sialkot')).toEqual(['Q484141']);
    expect(asked('A house of the poet Muhammad Iqbal, with a verse on the life of Muhammad in its hall')).toEqual(['Q9458', 'Q484141']);
  });

  it('asks of Jesus beside his mother, whose longer name holds his', () => {
    const [jesus, mary] = [person('Q302', 'Jesus'), { wikidata: 'Q345', name: 'Mary, mother of Jesus', title: 'Mary, mother of Jesus' }];
    expect(askedAbout('The grotto is the birthplace of Jesus. The icon is of Mary, his mother', [jesus], [mary]).map(({ name }) => name)).toContain('Jesus');
  });

  it('asks of a listed person the text only links before anybody on no list, and of no relative for it', () => {
    const parr = { ...linkedAs('Q192943', 'Catherine Parr', 'Katherine Parr'), onList: true };
    const painters = Array.from({ length: PEOPLE_AN_ARTICLE }, (_, i) => linkedAs(`Q${i + 100}`, `Painter ${i}`));
    const text = 'Sizergh Castle. Katherine Parr, the sixth wife of Henry VIII, is thought to have lived here.';
    expect(namesAsked(text, [], [...painters, parr])[0]).toBe('Catherine Parr');
    // Louis X, Duke of Bavaria, named in full, is no reason to leave out a listed Ludwig of the same last word.
    const [louis, ludwig] = [linkedAs('Q61496', 'Louis X, Duke of Bavaria'), linkedAs('Q44361', 'Ludwig I of Bavaria')];
    const landshut = 'Built for Louis X, Duke of Bavaria, after he had seen the Palazzo Te. Crown Prince Ludwig lived here.';
    expect(namesAsked(landshut, [], [louis, ludwig])).toEqual(['Louis X, Duke of Bavaria']);
    expect(namesAsked(landshut, [], [louis, { ...ludwig, onList: true }])).toEqual(['Ludwig I of Bavaria', 'Louis X, Duke of Bavaria']);
  });

  it('gives no place to somebody who may not be asked about', () => {
    const many = Array.from({ length: PEOPLE_AN_ARTICLE }, (_, i) => linkedAs(`Q${i + 100}`, `Painter ${i}`));
    const last = linkedAs('Q7726', 'Joseph Bonaparte');
    expect(askedAbout('The palace', [], [...many, last], ({ wikidata }) => wikidata === 'Q7726')).toEqual([{ wikidata: 'Q7726', name: 'Joseph Bonaparte' }]);
  });

  it('asks nothing of a relative the text holds by the surname alone', () => {
    const mary = linkedAs('Q1', 'Mary Welsh Hemingway');
    const text = 'Finca Vigía was once the residence of Ernest Hemingway.';
    expect(namesAsked(text, [person('Q23434', 'Ernest Hemingway')], [mary])).toEqual(['Ernest Hemingway']);
    expect(namesAsked(text, [], [linkedAs('Q23434', 'Ernest Hemingway'), mary])).toEqual(['Ernest Hemingway']);
    expect(namesAsked(`${text} Mary Hemingway gave it away.`, [person('Q23434', 'Ernest Hemingway')], [mary])).toEqual(['Ernest Hemingway', 'Mary Welsh Hemingway']);
  });

  it('asks of a namesake the text names in its own language', () => {
    const text = 'Музей-квартира А. Н. Толстого. Здесь Алексей Николаевич Толстой жил, а Лев Толстой не бывал.';
    expect(namesAsked(text, [person('Q7243', 'Leo Tolstoy')], [linkedAs('Q192555', 'Aleksey Tolstoy', 'Толстой, Алексей Николаевич')]))
      .toEqual(['Leo Tolstoy', 'Aleksey Tolstoy']);
  });

  it('asks of somebody no one else of the surname is named beside, and takes no number for a surname', () => {
    expect(namesAsked('The Blanco museum in Ubud', [], [linkedAs('Q2', 'Antonio Blanco')])).toEqual(['Antonio Blanco']);
    expect(namesAsked('A palace of Victor Emmanuel III and of King Umberto', [], [linkedAs('Q3', 'Victor Emmanuel III'), linkedAs('Q4', 'Gustav III')]))
      .toEqual(['Victor Emmanuel III', 'Gustav III']);
  });
});
