import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ListedPerson } from '../../famousPeople/people.js';
import { askJevChoices, JEV_MODEL, jevConfigured } from '../../jev/jevClient.js';
import { runSpend, type RunSpend } from '../../jev/jevSpend.js';
import type { ArticleStore, HomeArticle } from './articleStore.js';
import type { HomePlace } from './choice.js';
import { languageOfWiki, whoseHomes } from './whose.js';

vi.mock('../../jev/jevClient.js', async importOriginal => ({
  ...await importOriginal<typeof import('../../jev/jevClient.js')>(), jevConfigured: vi.fn(), askJevChoices: vi.fn(),
}));
vi.mock('../../../db/index.js', () => ({ pool: {} }));

/** What the fixture's articles say, their links and whom each link is about. */
const ARTICLES: Record<string, { opening: string; further: string; links: string[] }> = {
  // The Casa Azul: the opening says whose home it was.
  Q1: { opening: 'The house where Frida Kahlo lived. Built by Guillermo Kahlo.', further: 'Unasked.', links: ['Frida Kahlo', 'Guillermo Kahlo', 'Mexico'] },
  // Palazzo Viti: read further, a director filmed there, and nobody it is named after.
  Q2: { opening: 'A palace.', further: 'Luchino Visconti lived here while filming. Benedetto Viti lived here.', links: ['Luchino Visconti', 'Benedetto Viti'] },
  // A house two Wikipedias write about, whose links nobody asks.
  Q3: { opening: 'Museum.', further: 'Yuri Gagarin lived here with Anna Gagarina.', links: ['Anna Gagarina'] },
};
/** Mexico is no person, and is absent. */
const PEOPLE: Record<string, { wikidata: string; name: string }> = {
  'Frida Kahlo': { wikidata: 'Q5588', name: 'Frida Kahlo' }, 'Guillermo Kahlo': { wikidata: 'Q61', name: 'Guillermo Kahlo' },
  'Luchino Visconti': { wikidata: 'Q62', name: 'Luchino Visconti' }, 'Benedetto Viti': { wikidata: 'Q63', name: 'Benedetto Viti' },
};
const LISTED = new Map<string, ListedPerson>([['Q7327', { wikidata: 'Q7327', name: 'Yuri Gagarin', list: 'world' }]]);
const place = (item: string, wikis: number, title: string): HomePlace => ({
  item, titles: Object.fromEntries(['enwiki', 'itwiki', 'dewiki'].slice(0, wikis).map(wiki => [wiki, title])), tomb: false, museum: false, confines: false, statements: [],
});
const PLACES = [place('Q1', 3, 'Frida Kahlo Museum'), place('Q2', 3, 'Palazzo Viti'), place('Q3', 2, 'House-museum')];

/** One call as Jev is asked it: each person of it answered by `answer`, or the call failing. */
const answering = (answer: (person: string, text: string) => { choice: string; confidence: number }) =>
  async (state: Record<string, unknown>) => {
    const people = state.people as Record<string, string>;
    asked.push(`${Object.values(people).join(', ')} | ${String(state.text).slice(0, 12)}`);
    const answers = Object.fromEntries(Object.entries(people).map(([key, person]) => [key, { ...answer(person, String(state.text)), probabilities: {} }]));
    return { answers, model: JEV_MODEL, inputTokens: 501 };
  };

const asked: string[] = [];
const kept: Array<{ person: string; reading: string | null; inputTokens: number }> = [];
const phases: string[] = [];
/** What the copy lacks: a place's article, a linked item in the Wikidata copy. */
let lacks: string[] = [];
/** The edition the copy's articles were kept in. */
let inEdition = 'enwiki';
const store: ArticleStore = {
  articles: async items => new Map(items.filter(item => !lacks.includes(item)).map((item): [string, HomeArticle] =>
    [item, { item, wiki: inEdition, title: `Title ${item}`, ...ARTICLES[item] }])),
  linked: async (_wiki, titles) => new Map(titles.flatMap(title =>
    (PEOPLE[title] ? [[title, { ...PEOPLE[title], human: lacks.includes(title) ? null : true }] as const] : []))),
};

/** Gagarin is Гагарин in a Russian article, and nothing else. */
const namesIn = vi.fn();
const run = (places = PLACES, listed = LISTED, spend?: RunSpend) => whoseHomes(places, {
  store, listed, namesIn, onPhase: message => { phases.push(message); },
  jev: { spend, store: { kept: async () => [], keep: async (row) => { kept.push(row); }, keptActs: async () => [], keepActs: async () => undefined, keptBiographies: async () => [], keepBiography: async () => undefined, keptCaptivity: async () => [], keepCaptivity: async () => undefined } },
});
const people = (read: Awaited<ReturnType<typeof run>>['read']) =>
  Object.fromEntries([...read].map(([item, lives]) => [item, typeof lives === 'string' ? lives : lives.map(({ person }) => person)]));

beforeEach(() => {
  asked.length = 0;
  kept.length = 0;
  phases.length = 0;
  lacks = [];
  inEdition = 'enwiki';
  namesIn.mockImplementation(async (languages: readonly string[]) =>
    new Map(languages.filter(language => language === 'ru').map(language => [language, new Map([['Q7327', 'Юрий Гагарин']])])));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(jevConfigured).mockReturnValue(true);
  vi.mocked(askJevChoices).mockImplementation(answering((person, text) => ({ choice: text.includes(`${person} lived`) ? 'yes' : 'no', confidence: 0.9 })));
});
afterEach(() => { vi.resetAllMocks(); vi.restoreAllMocks(); });

describe('whose home an article says a place was (ADR-0293 decision 3)', () => {
  it('reads the opening first, and further only where it admits nobody', async () => {
    const { read, why, articles } = await run();
    expect(people(read)).toEqual({ Q1: ['Q5588'], Q2: ['Q63'], Q3: ['Q7327'] });
    expect(articles).toBe(3);
    expect(asked.some(text => text.includes('Unasked'))).toBe(false);
    expect(why).toBeNull();
  });

  it('asks further only of a listed person and of whom the place is named after, and of nobody unlinked', async () => {
    await run();
    expect(asked.sort()).toEqual(['Benedetto Viti | Luchino Visc', 'Frida Kahlo, Guillermo Kahlo | The house wh', 'Yuri Gagarin | Yuri Gagarin']);
  });

  it('keeps an answer a person, with their share of the one call, and says how many calls it makes and their price', async () => {
    await run();
    expect(kept.filter(({ person }) => ['Q5588', 'Q61'].includes(person))).toMatchObject([
      { person: 'Q5588', reading: 'life', inputTokens: 251 }, { person: 'Q61', reading: 'none', inputTokens: 250 },
    ]);
    expect(phases).toContain('Reading what the openings say of each person, from 1 article for about $0.00');
    expect(phases).toContain('Reading what the articles say further of each person: 2 of 2 answers, from 2 articles for about $0.00');
  });

  it('leaves unread the one person Jev answered outside the options, and keeps the others\' answers', async () => {
    vi.mocked(askJevChoices).mockImplementation(answering(person => ({ choice: 'yes', confidence: 0.9, ...(person === 'Guillermo Kahlo' ? { refused: true } : {}) })));
    expect(people((await run()).read)).toMatchObject({ Q1: 'unread' });
    expect(kept.filter(({ person }) => ['Q5588', 'Q61'].includes(person)).map(({ reading }) => reading)).toEqual(['life', null]);
  });

  it('asks nobody about a linked item the Wikidata copy does not hold, and counts it', async () => {
    lacks = ['Benedetto Viti'];
    const { read, unknown } = await run();
    expect(people(read)).toEqual({ Q1: ['Q5588'], Q2: [], Q3: ['Q7327'] });
    expect([...unknown]).toEqual(['Q63']);
  });

  it('asks about a listed person the text calls by another name, whether or not the Wikidata copy holds them', async () => {
    lacks = ['Benedetto Viti'];
    const listed = new Map(LISTED).set('Q63', { wikidata: 'Q63', name: 'Il Volterrano', list: 'local' });
    const { read, unknown } = await run(PLACES, listed);
    expect(asked).toContain('Il Volterrano | Luchino Visc');
    expect(people(read)).toHaveProperty('Q2');
    expect(unknown.size).toBe(0);
  });

  it('asks for the names in the languages of the articles kept, whatever edition a place would be read in now', async () => {
    inEdition = 'ruwiki';
    ARTICLES.Q6 = { opening: 'Дом, где жил Юрий Гагарин.', further: '', links: [] };
    await run([place('Q6', 1, 'House of Gagarin')]);
    delete ARTICLES.Q6;
    expect(namesIn).toHaveBeenCalledWith(['ru']);
    expect(asked).toEqual([expect.stringContaining('Yuri Gagarin | Дом, где')]);
  });

  it('leaves unread a place whose article the copy lacks, not one with an article in no edition read, and one with an unanswered person', async () => {
    lacks = ['Q2'];
    const without = await run();
    expect(people(without.read)).toEqual({ Q1: ['Q5588'], Q2: 'no-article', Q3: ['Q7327'] });
    const elsewhere = { ...place('Q4', 0, ''), titles: { bewiki: 'Дом' } };
    expect(people((await run([elsewhere, place('Q5', 0, '')])).read)).toEqual({});
    lacks = [];
    vi.mocked(askJevChoices).mockImplementation(answering((person) => {
      if (person === 'Guillermo Kahlo') throw new Error('Jev answered 500');
      return { choice: 'yes', confidence: 0.9 };
    }));
    const { read, why } = await run();
    expect(people(read)).toMatchObject({ Q1: 'unread', Q3: ['Q7327'] });
    expect(why).toBe('failed');
  });

  it('names the limit that stopped the further reading, and not a call that failed before it', async () => {
    vi.mocked(askJevChoices).mockImplementation(answering((person) => {
      if (person === 'Frida Kahlo') throw new Error('Jev answered 500');
      return { choice: 'no', confidence: 0.9 };
    }));
    // Its opening is answered, and that spends all the run may.
    ARTICLES.Q7 = { opening: 'Yuri Gagarin spoke here.', further: '', links: [] };
    const places = [...PLACES, place('Q7', 1, 'Hall')];
    expect((await run(places, LISTED, runSpend(0.000001))).why).toBe('run-limit');
    expect((await run(places)).why).toBe('failed');
    delete ARTICLES.Q7;
  });

  it('admits a yes from the measured bar on, and none less sure', async () => {
    vi.mocked(askJevChoices).mockImplementation(answering(() => ({ choice: 'yes', confidence: 0.49 })));
    expect(people((await run()).read)).toEqual({ Q1: [], Q2: [], Q3: [] });
    vi.mocked(askJevChoices).mockImplementation(answering(() => ({ choice: 'yes', confidence: 0.5 })));
    expect(people((await run()).read)).toMatchObject({ Q3: ['Q7327'] });
  });
});

describe('the language an edition is written in', () => {
  it.each([['enwiki', 'en'], ['simplewiki', 'en'], ['nowiki', 'nb'], ['pt_brwiki', 'pt-br'], ['be_x_oldwiki', 'be-tarask']])('of %s is %s', (wiki, language) => {
    expect(languageOfWiki(wiki)).toBe(language);
  });
});
