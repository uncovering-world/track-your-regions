/**
 * Whom a house is given to once its article is asked whether it means the
 * person or a namesake (ADR-0317). The places and the people are real ones of
 * the preview of 2026-12-24; the openings are cut short.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AskedAct } from '@tyr/shared/commemorates';
import type { ListedPerson } from '../../famousPeople/people.js';
import { askJevChoices, JEV_MODEL, jevConfigured, type JevChoiceAsked } from '../../jev/jevClient.js';
import { runSpend, type RunSpend } from '../../jev/jevSpend.js';
import type { UnreadWhy } from '../../jev/askPairs.js';
import type { WhoTheyWere } from '../places/whoTheyWere.js';
import type { ArticleLives, HomePlace } from './choice.js';
import { byTheirPost, chooseCheckedHomes } from './namesakes.js';
import type { AskedHomeActs, HomeReadingStore } from './readingStore.js';

vi.mock('../../jev/jevClient.js', async importOriginal => ({
  ...await importOriginal<typeof import('../../jev/jevClient.js')>(), jevConfigured: vi.fn(), askJevChoices: vi.fn(),
}));
vi.mock('../../../db/index.js', () => ({ pool: {} }));

/** What a biography says of a place; nothing here reads it. */
const PASSAGES = { place: 'A house', text: 'They lived there.' };
const [PRINCE, WILLIAM_IV, GAGARIN, VICTORIA, FREDERICK_WILLIAM_IV] = ['Q7542', 'Q130822', 'Q7327', 'Q9439', 'Q57180'];
const LISTED = new Map<string, ListedPerson>([
  [PRINCE, { wikidata: PRINCE, name: 'Prince', list: 'world' }],
  [WILLIAM_IV, { wikidata: WILLIAM_IV, name: 'William IV', list: 'world' }],
  [GAGARIN, { wikidata: GAGARIN, name: 'Yuri Gagarin', list: 'world' }],
  [VICTORIA, { wikidata: VICTORIA, name: 'Queen Victoria', list: 'world' }],
]);
const WORDS: Record<string, string> = {
  [PRINCE]: 'American musician (1958–2016)', [WILLIAM_IV]: 'King of the United Kingdom and Hanover (1765–1837)',
  [GAGARIN]: 'Soviet cosmonaut (1934–1968)', [VICTORIA]: 'Queen of the United Kingdom (1819–1901)',
  [FREDERICK_WILLIAM_IV]: 'King of Prussia (1795–1861)',
};
const ARTICLES = {
  Kensington: { place: 'Kensington Palace', text: 'Queen Victoria was born here in 1819. Diana, Princess of Wales, lived here; Prince Philip did too.' },
  Paisley: { place: 'Paisley Park', text: 'The estate where Prince lived from 1987 until he died there in 2016.' },
  Sanssouci: { place: 'Sanssouci', text: 'Built for Frederick the Great. Frederick William IV lived here from 1840.' },
  Clarence: { place: 'Clarence House', text: 'Built in 1827 for the Duke of Clarence, the future king William IV, who lived here.' },
  Gagarin: { place: 'Gagarin museum', text: 'The house where Yuri Gagarin lived as a boy.' },
};
type Name = keyof typeof ARTICLES;
/** The person and the article that speak of a namesake, as Jev reads them. */
const NAMESAKES: Array<[string, string]> = [['Prince', 'Kensington Palace'], ['William IV', 'Sanssouci']];

const place = (item: Name, more: Partial<HomePlace> = {}): HomePlace => ({
  item, titles: Object.fromEntries(['enwiki', 'dewiki', 'frwiki'].map(wiki => [wiki, ARTICLES[item].place])), tomb: false, museum: false, confines: false, statements: [], ...more,
});
const says = (item: Name, ...people: Array<[person: string, name: string]>): [string, ArticleLives] =>
  [item, people.map(([person, name]) => ({ person, name, article: ARTICLES[item] }))];

const kept: AskedHomeActs[] = [];
const asked = () => vi.mocked(askJevChoices).mock.calls.map(([state]) => `${state.person} at ${state.place}`).sort();
const store: HomeReadingStore = {
  kept: async () => [], keep: async () => undefined,
  keptActs: async () => kept.flatMap(({ person, key, reading }) => (reading ? [{ person, key, reading }] : [])),
  keepActs: async (row) => { kept.push(row); },
  keptBiographies: async () => [], keepBiography: async () => undefined,
  keptCaptivity: async () => [], keepCaptivity: async () => undefined,
};
const describedBy = (words: Record<string, string>) => vi.fn(async (people: readonly string[]) =>
  new Map(people.map((person): [string, WhoTheyWere] => [person, { articleUrl: null, description: words[person] ?? null }])));

async function choose(
  places: HomePlace[], read: Array<[string, ArticleLives]>,
  { held = [], words = WORDS, spend, unread = null }: { held?: string[]; words?: Record<string, string>; spend?: RunSpend; unread?: UnreadWhy | null } = {},
) {
  const homes = { read: new Map(read), listed: LISTED, held: new Map(held.map(item => [item, [PRINCE]])), unknown: new Set<string>(), why: unread };
  const { chosen, standing, ...rest } = await chooseCheckedHomes(places, homes, { store, spend, whoTheyWere: describedBy(words) });
  return { ...rest, whose: Object.fromEntries(chosen.map(home => [home.place.item, home.lives.map(({ name }) => name)])), standing: standing.map(({ item }) => item) };
}

/** Answers as the articles above read: a namesake where one stands, that they lived there, and, of all but `dull`, that one would come for them. */
const answering = (confidence = 0.9, dull: readonly string[] = []) => async (state: Record<string, unknown>, questions: Record<string, JevChoiceAsked>) => {
  const another = NAMESAKES.some(([name, title]) => name === state.person && title === state.place);
  const choiceOf = (key: string) => {
    if (key === 'whom') return another ? 'another' : 'them';
    if (key === 'knownFor') return dull.includes(String(state.person)) ? 'station' : 'deeds';
    if (key === 'comesFor') return 'person';
    if (['from', 'until'].includes(key)) return 'none';
    return key === 'lived' ? 'yes' : 'no';
  };
  return {
    answers: Object.fromEntries(Object.keys(questions).map(key => [key, { choice: choiceOf(key), confidence, probabilities: { [choiceOf(key)]: confidence } }])),
    model: JEV_MODEL, inputTokens: 1200,
  };
};

beforeEach(() => {
  kept.length = 0;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(jevConfigured).mockReturnValue(true);
  vi.mocked(askJevChoices).mockImplementation(answering());
});
afterEach(() => { vi.resetAllMocks(); vi.restoreAllMocks(); });

describe('a namesake at a house (ADR-0317)', () => {
  it('keeps the musician Prince out of Kensington Palace and in at Paisley Park', async () => {
    const { whose, namesakes, acts, who } = await choose(
      [place('Kensington'), place('Paisley')],
      [says('Kensington', [PRINCE, 'Prince'], [VICTORIA, 'Queen Victoria']), says('Paisley', [PRINCE, 'Prince'])],
    );
    expect(whose).toEqual({ Kensington: ['Queen Victoria'], Paisley: ['Prince'] });
    expect(namesakes).toBe(1);
    expect(acts.size).toBe(3);
    expect(who.get(PRINCE)?.description).toBe('American musician (1958–2016)');
  });

  it('gives the house to somebody on no list where the listed one was a namesake, and asks what they did there', async () => {
    const { whose } = await choose(
      [place('Sanssouci'), place('Clarence')],
      [says('Sanssouci', [WILLIAM_IV, 'William IV'], [FREDERICK_WILLIAM_IV, 'Frederick William IV']), says('Clarence', [WILLIAM_IV, 'William IV'])],
    );
    expect(whose).toEqual({ Sanssouci: ['Frederick William IV'], Clarence: ['William IV'] });
    // In a turn of its own: nobody else is asked about while a listed person stands.
    expect(asked()).toEqual(['Frederick William IV at Sanssouci', 'William IV at Clarence House', 'William IV at Sanssouci']);
  });

  it('gives it to nobody on no list where fewer than three Wikipedias write about it', async () => {
    const read = [says('Sanssouci', [WILLIAM_IV, 'William IV'], [FREDERICK_WILLIAM_IV, 'Frederick William IV'])];
    expect((await choose([place('Sanssouci', { titles: { enwiki: 'Sanssouci' } })], read)).whose).toEqual({});
  });

  it('lets a held house go whose only person was a namesake', async () => {
    expect(await choose([place('Kensington')], [says('Kensington', [PRINCE, 'Prince'])], { held: ['Kensington'] }))
      .toMatchObject({ whose: {}, standing: [], waiting: 0, namesakes: 1 });
  });

  it('keeps whoever their own biography brings there, though the house\'s article means another or was not read (ADR-0336)', async () => {
    const told = { biographies: { lives: [{ person: WILLIAM_IV, acts: ['lived' as const], passages: PASSAGES }], unread: false } };
    const read = [says('Sanssouci', [WILLIAM_IV, 'William IV'])];
    expect(await choose([place('Sanssouci', told)], read)).toMatchObject({ whose: { Sanssouci: ['William IV'] }, namesakes: 1 });
    kept.length = 0;
    vi.mocked(askJevChoices).mockRejectedValue(new Error('Jev is down'));
    expect(await choose([place('Sanssouci', told)], read)).toMatchObject({ whose: { Sanssouci: ['William IV'] }, actsUnread: 1 });
    expect(await choose([place('Sanssouci')], read)).toMatchObject({ whose: {}, waiting: 1 });
    // What the article said they did there before is on the card: it stands until the article is read again.
    expect(await choose([place('Sanssouci', told)], read, { held: ['Sanssouci'] })).toMatchObject({ whose: {}, standing: ['Sanssouci'] });
  });

  it('keeps Gagarin at the museum whose article does not link him', async () => {
    expect((await choose([place('Gagarin')], [says('Gagarin', [GAGARIN, 'Yuri Gagarin'])])).whose).toEqual({ Gagarin: ['Yuri Gagarin'] });
  });

  it('takes nobody for a namesake whose own statement names the house', async () => {
    const statements = [{ person: PRINCE, act: 'lived' as const, statement: `${PRINCE}$1` }];
    expect(await choose([place('Kensington', { statements })], [says('Kensington', [PRINCE, 'Prince'])]))
      .toMatchObject({ whose: { Kensington: ['Prince'] }, namesakes: 0 });
  });

  it('asks nothing of a person a statement alone brings', async () => {
    const statements = [{ person: PRINCE, act: 'lived' as const, statement: `${PRINCE}$1` }];
    expect(await choose([place('Paisley', { statements })], [])).toMatchObject({ whose: { Paisley: ['Prince'] }, actsUnread: 0, why: null });
    expect(askJevChoices).not.toHaveBeenCalled();
  });

  it('believes no answer less sure than the bar', async () => {
    vi.mocked(askJevChoices).mockImplementation(answering(0.59));
    expect((await choose([place('Kensington')], [says('Kensington', [PRINCE, 'Prince'])])).whose).toEqual({ Kensington: ['Prince'] });
  });
});

describe('somebody there for a post alone', () => {
  const at = (name: string, acts: AskedAct[], description: string | null, title: string, more: { list?: 'local'; likely?: boolean } = {}) =>
    byTheirPost({ name, list: more.list ?? null }, { acts, likely: more.likely ?? false }, description, [title]);

  it('is a museum\'s director, and a governor in the mansion', () => {
    expect(at('Bill Lacy', ['worked'], 'American political consultant', 'Robert J. Dole Institute of Politics')).toBe(true);
    expect(at('Monika Sommer-Sieghart', ['worked'], null, 'Haus der Geschichte Österreich')).toBe(true);
    expect(at('Kay Ivey', ['lived'], 'Governor of Alabama since 2017', 'Alabama Governor\'s Mansion')).toBe(true);
  });

  it('is nobody for a name inside another word, an art practised since a year, or a century they may still live in', () => {
    expect(at('Ann Demeester', ['worked'], 'Belgian museum director', 'Historisches Museum Hannover')).toBe(true);
    expect(at('A Painter', ['lived'], 'painter active since 1960', 'Some House')).toBe(false);
    expect(at('A Curator', ['worked'], '21st-century British curator', 'Some Museum')).toBe(true);
  });

  it('is nobody whose life is over, who lived there, whose name the house bears, or who is on a list', () => {
    expect(at('Giovanni Battista Tiepolo', ['worked'], 'Italian painter (1696–1770)', 'Würzburg Residence')).toBe(false);
    expect(at('Juan Pablos', ['worked'], '16th century Italian printer active in Mexico City', 'House of the First Print Shop')).toBe(false);
    expect(at('Donald Dewar', ['lived'], 'Scottish politician', 'Bute House')).toBe(false);
    expect(at('John Palmer Parker', ['worked'], 'American rancher', 'Parker Ranch')).toBe(false);
    expect(at('Jacques Le Ber', ['worked'], 'French merchant', 'LeBer-LeMoyne House')).toBe(false);
    expect(at('Ann Demeester', ['worked'], null, 'De Appel', { list: 'local' })).toBe(false);
  });

  it('is not known by an act that is only the likeliest', () => {
    expect(at('Kamma Rahbek', ['worked'], 'Danish salon holder', 'Bakkehuset', { likely: true })).toBe(false);
  });

  it('leaves the house to the others, and no home where there are none', async () => {
    vi.mocked(askJevChoices).mockImplementation(async (state, questions) => {
      const { answers, ...rest } = await answering()(state, questions);
      const did = (choice: string) => ({ choice, confidence: 0.9, probabilities: {} });
      return { answers: state.person === 'A Director' ? { ...answers, lived: did('no'), worked: did('yes') } : answers, ...rest };
    });
    const director: [string, string] = ['Q1', 'A Director'];
    const { whose, posts, namesakes } = await choose([place('Sanssouci'), place('Clarence')],
      [says('Sanssouci', director, [FREDERICK_WILLIAM_IV, 'Frederick William IV']), says('Clarence', director)]);
    expect(whose).toEqual({ Sanssouci: ['Frederick William IV'] });
    expect({ posts, namesakes }).toEqual({ posts: 2, namesakes: 0 });
  });
});

describe('a house nobody of a list is at (ADR-0328)', () => {
  const [DUKE, MORRIS]: Array<[string, string]> = [['Q1', 'A Duke'], ['Q2', 'William Morris']];
  const houses = [place('Sanssouci'), place('Clarence')];

  it('is told of where one of its people draws a traveller, for everybody there, and is no place where none does', async () => {
    vi.mocked(askJevChoices).mockImplementation(answering(0.9, ['A Duke']));
    expect(await choose(houses, [says('Sanssouci', DUKE, MORRIS), says('Clarence', DUKE)]))
      .toMatchObject({ whose: { Sanssouci: ['A Duke', 'William Morris'] }, undrawn: 1, standing: [], waiting: 0 });
  });

  it('leaves the kind where it is held and nobody there draws a traveller', async () => {
    vi.mocked(askJevChoices).mockImplementation(answering(0.9, ['A Duke']));
    expect(await choose([houses[1]], [says('Clarence', DUKE)], { held: ['Clarence'] })).toMatchObject({ whose: {}, undrawn: 1, standing: [] });
  });

  it('asks nothing of the kind of a listed person', async () => {
    expect(await choose([place('Paisley')], [says('Paisley', [PRINCE, 'Prince'])])).toMatchObject({ whose: { Paisley: ['Prince'] }, undrawn: 0 });
    expect(vi.mocked(askJevChoices).mock.calls[0][1]).not.toHaveProperty('knownFor');
  });

  it('keeps those who draw a traveller beside a listed person whom their biography alone brings there', async () => {
    vi.mocked(askJevChoices).mockImplementation(answering(0.9, ['A Duke']));
    const biographies = { lives: [{ person: GAGARIN, acts: ['worked' as const], passages: PASSAGES }], unread: false };
    const told = [place('Sanssouci', { biographies }), place('Clarence', { biographies })];
    expect(await choose(told, [says('Sanssouci', DUKE, MORRIS), says('Clarence', DUKE)]))
      .toMatchObject({ whose: { Sanssouci: ['Yuri Gagarin', 'William Morris'], Clarence: ['Yuri Gagarin'] }, undrawn: 0 });
    kept.length = 0;
    vi.mocked(askJevChoices).mockRejectedValue(new Error('Jev is down'));
    // Nobody is taken off a held house on an answer that did not come.
    expect(await choose(told, [says('Sanssouci', MORRIS), says('Clarence', MORRIS)], { held: ['Clarence'] }))
      .toMatchObject({ whose: { Sanssouci: ['Yuri Gagarin'] }, standing: ['Clarence'] });
  });

  it('waits where it is new and stands where it is held, while the one who might draw is unread', async () => {
    vi.mocked(askJevChoices).mockImplementation(async (state, questions) => {
      if (state.person === 'William Morris') throw new Error('Jev answered 500');
      return answering(0.9, ['A Duke'])(state, questions);
    });
    expect(await choose(houses, [says('Sanssouci', DUKE, MORRIS), says('Clarence', DUKE, MORRIS)], { held: ['Clarence'] }))
      .toMatchObject({ whose: {}, undrawn: 0, standing: ['Clarence'], waiting: 1, why: 'failed' });
  });

  it('asks again of somebody a list named when their answer was kept', async () => {
    LISTED.set(MORRIS[0], { wikidata: MORRIS[0], name: MORRIS[1], list: 'local' });
    await choose([houses[1]], [says('Clarence', MORRIS)]);
    LISTED.delete(MORRIS[0]);
    expect(await choose([houses[1]], [says('Clarence', MORRIS)])).toMatchObject({ whose: { Clarence: ['William Morris'] } });
    expect(askJevChoices).toHaveBeenCalledTimes(2);
    await choose([houses[1]], [says('Clarence', MORRIS)]);
    expect(askJevChoices).toHaveBeenCalledTimes(2);
  });
});

describe('a house whose people could not be checked', () => {
  const read = [says('Kensington', [PRINCE, 'Prince']), says('Paisley', [PRINCE, 'Prince'])];
  const both = [place('Kensington'), place('Paisley')];

  it('waits where it is new and stands where it is held, and is never read as a no', async () => {
    vi.mocked(askJevChoices).mockRejectedValue(new Error('Jev answered 500'));
    expect(await choose(both, read, { held: ['Paisley'] })).toMatchObject({ whose: {}, standing: ['Paisley'], waiting: 1, why: 'failed' });
  });

  it('enters all the same where the person\'s own statement names it, and says their acts were not read', async () => {
    vi.mocked(askJevChoices).mockRejectedValue(new Error('Jev answered 500'));
    const statements = [{ person: PRINCE, act: 'lived' as const, statement: `${PRINCE}$1` }];
    expect(await choose([place('Paisley', { statements })], [read[1]])).toMatchObject({ whose: { Paisley: ['Prince'] }, waiting: 0, actsUnread: 1 });
  });

  it('is given to the others where it is new, and stands whole where it is held', async () => {
    vi.mocked(askJevChoices).mockImplementation(async (state, questions) => {
      if (state.person === 'Prince') throw new Error('Jev answered 500');
      return answering()(state, questions);
    });
    const said = [says('Kensington', [PRINCE, 'Prince'], [VICTORIA, 'Queen Victoria'])];
    expect(await choose([both[0]], said)).toMatchObject({ whose: { Kensington: ['Queen Victoria'] }, standing: [], waiting: 0, why: 'failed' });
    expect(await choose([both[0]], said, { held: ['Kensington'] })).toMatchObject({ whose: {}, standing: ['Kensington'], waiting: 0 });
  });

  it('waits or stands so once the run has spent all it may', async () => {
    const spend = runSpend(0);
    expect(await choose(both, read, { held: ['Paisley'], spend })).toMatchObject({ whose: {}, standing: ['Paisley'], waiting: 1, why: 'run-limit' });
    expect(spend.calls).toBe(0);
  });

  it('names the limit that ended the asking, and not a call that failed before it', async () => {
    expect(await choose(both, read, { spend: runSpend(0), unread: 'failed' })).toMatchObject({ waiting: 2, why: 'run-limit' });
    // Every person checked: what the articles were left unread for stands.
    expect((await choose(both, read, { unread: 'failed' })).why).toBe('failed');
  });

  it('enters where nothing is known of who the person was, and is checked once something is', async () => {
    const once = await choose([both[0]], [read[0]], { words: {} });
    expect(once).toMatchObject({ whose: { Kensington: ['Prince'] }, namesakes: 0, why: null });
    expect(vi.mocked(askJevChoices).mock.calls[0][1]).not.toHaveProperty('whom');
    expect(await choose([both[0]], [read[0]])).toMatchObject({ whose: {}, namesakes: 1 });
    // Known by now, so nothing is asked a third time.
    await choose([both[0]], [read[0]]);
    expect(askJevChoices).toHaveBeenCalledTimes(2);
  });
});
