import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ListedPerson } from '../../famousPeople/people.js';
import { askJevChoices, JEV_MODEL, jevConfigured } from '../../jev/jevClient.js';
import type { ArticleReader } from './articles.js';
import type { HomeArticle, LinkedPerson } from './articleStore.js';
import type { HomePlace } from './choice.js';
import { languageOfWiki, whoseHomes } from './whose.js';

vi.mock('../../jev/jevClient.js', async importOriginal => ({
  ...await importOriginal<typeof import('../../jev/jevClient.js')>(), jevConfigured: vi.fn(), askJevChoices: vi.fn(),
}));
vi.mock('../../../db/index.js', () => ({ pool: {} }));

/** What the fixture's articles say, their links and whom each link is about. */
const ARTICLES: Record<string, { opening: string; further: string; links: string[] }> = {
  // The Casa Azul: the opening says whose home it was.
  Q1: { opening: 'The house where Frida Kahlo lived. Built by Guillermo Kahlo.', further: 'unasked', links: ['Frida Kahlo', 'Guillermo Kahlo', 'Mexico'] },
  // Palazzo Viti: read further, a director filmed there, and nobody it is named after.
  Q2: { opening: 'A palace.', further: 'Luchino Visconti lived here while filming. Benedetto Viti lived here.', links: ['Luchino Visconti', 'Benedetto Viti'] },
  // A house two Wikipedias write about, whose links nobody asks.
  Q3: { opening: 'Museum.', further: 'Yuri Gagarin lived here with Anna Gagarina.', links: ['Anna Gagarina'] },
};
const PEOPLE: Record<string, LinkedPerson> = {
  'Frida Kahlo': { wikidata: 'Q5588', name: 'Frida Kahlo' }, 'Guillermo Kahlo': { wikidata: 'Q61', name: 'Guillermo Kahlo' }, Mexico: null,
  'Luchino Visconti': { wikidata: 'Q62', name: 'Luchino Visconti' }, 'Benedetto Viti': { wikidata: 'Q63', name: 'Benedetto Viti' },
};
const LISTED = new Map<string, ListedPerson>([['Q7327', { wikidata: 'Q7327', name: 'Yuri Gagarin', list: 'world' }]]);
const place = (item: string, wikis: number, title: string): HomePlace => ({
  item, titles: Object.fromEntries(['enwiki', 'itwiki', 'dewiki'].slice(0, wikis).map(wiki => [wiki, title])), tomb: false, museum: false, statements: [],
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
let links = true;
/** The reader over the fixture; what it was asked for further text is told by `further`. */
function reader(further = vi.fn()): ArticleReader {
  const standIn = {
    articles: async (editions: Map<string, unknown>) => new Map([...editions.keys()].map((item): [string, HomeArticle] => [item, {
      item, wiki: 'enwiki', title: `Title ${item}`, revision: 1, opening: ARTICLES[item].opening, further: null, links: null, checkedAt: new Date(),
    }])),
    links: async (items: string[], articles: Map<string, HomeArticle>) => {
      if (links) for (const item of items) articles.set(item, { ...articles.get(item)!, links: ARTICLES[item].links });
    },
    further: async (items: string[], articles: Map<string, HomeArticle>) => {
      further(items);
      for (const item of items) articles.set(item, { ...articles.get(item)!, further: ARTICLES[item].further });
    },
    people: async (titles: Map<string, Set<string>>) => new Map([...titles].map(([wiki, of]) => [wiki, new Map([...of].map(title => [title, PEOPLE[title]]))])),
  };
  return standIn as unknown as ArticleReader;
}

const run = (from = reader()) => whoseHomes(PLACES, {
  reader: from, listed: LISTED, names: new Map(), onPhase: message => { phases.push(message); },
  jev: { store: { kept: async () => [], keep: async (row) => { kept.push(row); }, keptActs: async () => [], keepActs: async () => undefined } },
});
const people = (read: Awaited<ReturnType<typeof run>>['read']) =>
  Object.fromEntries([...read].map(([item, lives]) => [item, lives === 'unread' ? lives : lives.map(({ person }) => person)]));

beforeEach(() => {
  asked.length = 0;
  kept.length = 0;
  phases.length = 0;
  links = true;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(jevConfigured).mockReturnValue(true);
  vi.mocked(askJevChoices).mockImplementation(answering((person, text) => ({ choice: text.includes(`${person} lived`) ? 'yes' : 'no', confidence: 0.9 })));
});
afterEach(() => { vi.resetAllMocks(); vi.restoreAllMocks(); });

describe('whose home an article says a place was (ADR-0293 decision 3)', () => {
  it('reads the opening first, and further only where it admits nobody', async () => {
    const further = vi.fn();
    const { read, why } = await run(reader(further));
    expect(people(read)).toEqual({ Q1: ['Q5588'], Q2: ['Q63'], Q3: ['Q7327'] });
    expect(further).toHaveBeenCalledWith(['Q2', 'Q3']);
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

  it('leaves unread a place whose links could not be read, and one with an unanswered person', async () => {
    links = false;
    expect(people((await run()).read)).toEqual({ Q1: 'unread', Q2: 'unread', Q3: ['Q7327'] });
    links = true;
    vi.mocked(askJevChoices).mockImplementation(answering((person) => {
      if (person === 'Guillermo Kahlo') throw new Error('Jev answered 500');
      return { choice: 'yes', confidence: 0.9 };
    }));
    const { read, why } = await run();
    expect(people(read)).toMatchObject({ Q1: 'unread', Q3: ['Q7327'] });
    expect(why).toBe('failed');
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
