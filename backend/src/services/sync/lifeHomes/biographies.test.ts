import { describe, expect, it, vi } from 'vitest';
import type { BiographyReading } from '../../jev/biographyQuestion.js';
import { toldOf, withoutParts } from './biographies.js';
import type { ChosenHome, HomeLife } from './choice.js';
import { keyOfHome } from './homeText.js';

vi.mock('../../../db/index.js', () => ({ pool: {} }));

const [MICHELANGELO, BENEDICT] = ['Q5592', 'Q2494'];
const [CHAPEL, CEILING, GARDENS, MONASTERY] = ['Q2943', 'Q844675', 'Q42003', 'Q1908640'];

describe('what the answers tell of each place', () => {
  const pair = (person: string, item: string) => ({ person, name: person, item, article: { place: item, text: `${person} at ${item}` } });

  it('gathers the lives read there, and says where an answer did not come', () => {
    const pairs = [pair('Q1', CHAPEL), pair('Q2', CHAPEL), pair('Q3', CHAPEL), pair('Q1', GARDENS)];
    const readings = new Map<string, BiographyReading>([
      [keyOfHome(pairs[0]), { life: true, acts: ['worked'] }], [keyOfHome(pairs[1]), { life: false, acts: ['studied'] }], [keyOfHome(pairs[3]), { life: false, acts: [] }],
    ]);
    expect(toldOf(pairs, readings)).toEqual(new Map([
      [CHAPEL, { lives: [{ person: 'Q1', acts: ['worked'], passages: pairs[0].article }], unread: true }], [GARDENS, { lives: [], unread: false }],
    ]));
  });
});

describe('a person told of at a place and at a part of it', () => {
  const life = (person: string, more: Partial<HomeLife> = {}): HomeLife =>
    ({ person, name: person, list: 'world', statements: [], article: null, biography: { person, acts: ['worked'], passages: { place: 'Chapel', text: 'They worked there.' } }, ...more });
  const home = (item: string, ...lives: HomeLife[]): ChosenHome => ({ place: { item, titles: {}, tomb: false, museum: false, confines: false, statements: [] }, lives });
  const named = (homes: ChosenHome[]) => homes.map(({ place, lives }) => [place.item, lives.map(({ person }) => person)] as const);
  const left = (homes: ChosenHome[], givingWay: Record<string, string[]>, heldAt: Record<string, string[]> = {}) =>
    withoutParts(homes, new Map(Object.entries(givingWay)), new Map([...named(homes), ...Object.entries(heldAt)])).items.map(({ place, lives }) => [place.item, ...lives.map(({ person }) => person)]);

  it('stays at the chapel and not at its ceiling, and at the monastery and not in the gardens around it', () => {
    expect(left([home(CEILING, life(MICHELANGELO)), home(CHAPEL, life(MICHELANGELO))], { [CEILING]: [CHAPEL] })).toEqual([[CHAPEL, MICHELANGELO]]);
    expect(left([home(GARDENS, life(BENEDICT)), home(MONASTERY, life(BENEDICT))], { [GARDENS]: [MONASTERY] })).toEqual([[MONASTERY, BENEDICT]]);
  });

  it('says what each place left with nobody gave way to', () => {
    const homes = [home(CEILING, life(MICHELANGELO)), home(CHAPEL, life(MICHELANGELO))];
    const { gaveWay } = withoutParts(homes, new Map([[CEILING, [CHAPEL]]]), new Map(named(homes)));
    expect(gaveWay).toEqual(new Map([[CEILING, CHAPEL]]));
  });

  it('stays at the part where only somebody else is at the whole', () => {
    expect(left([home(CEILING, life(MICHELANGELO)), home(CHAPEL, life(BENEDICT))], { [CEILING]: [CHAPEL] })).toEqual([[CEILING, MICHELANGELO], [CHAPEL, BENEDICT]]);
  });

  it('stays at the part where a curator keeps them off the whole', () => {
    expect(left([home(CEILING, life(MICHELANGELO)), home(CHAPEL, life(MICHELANGELO))], { [CEILING]: [CHAPEL] }, { [CHAPEL]: [] })).toHaveLength(2);
  });

  it('gives way to a whole left standing for them', () => {
    expect(left([home(CEILING, life(MICHELANGELO))], { [CEILING]: [CHAPEL] }, { [CHAPEL]: [MICHELANGELO] })).toEqual([]);
  });

  it('stays at both where the house\'s own article or a statement names them, or each is said to be in the other', () => {
    const article = { place: 'Ceiling', text: 'Michelangelo painted it.' };
    const statements = [{ person: MICHELANGELO, act: 'worked' as const, statement: `${MICHELANGELO}$1` }];
    for (const more of [{ article }, { statements }]) {
      expect(left([home(CEILING, life(MICHELANGELO, more)), home(CHAPEL, life(MICHELANGELO))], { [CEILING]: [CHAPEL] })).toHaveLength(2);
    }
    expect(left([home(CEILING, life(MICHELANGELO)), home(CHAPEL, life(MICHELANGELO))], { [CEILING]: [CHAPEL], [CHAPEL]: [CEILING] })).toHaveLength(2);
  });

  it('stays at all of three said to be in each other in a circle, and at the last alone of three each in the next', () => {
    const three = [CEILING, CHAPEL, MONASTERY].map(item => home(item, life(MICHELANGELO)));
    const row = { [CEILING]: [CHAPEL], [CHAPEL]: [MONASTERY] };
    expect(left(three, { ...row, [MONASTERY]: [CEILING] })).toHaveLength(3);
    expect(left(three, row)).toEqual([[MONASTERY, MICHELANGELO]]);
    // The reason names the place that is there, not the one that went too.
    expect(withoutParts(three, new Map(Object.entries(row)), new Map(named(three))).gaveWay).toEqual(new Map([[CEILING, MONASTERY], [CHAPEL, MONASTERY]]));
  });
});
