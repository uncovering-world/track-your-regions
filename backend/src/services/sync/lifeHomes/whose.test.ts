import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ListedPerson } from '../../famousPeople/people.js';
import { askJevChoice, JEV_MODEL, jevConfigured, type JevChoiceQuestion } from '../../jev/jevClient.js';
import type { ArticleReader } from './articles.js';
import type { HomeArticle, LinkedPerson } from './articleStore.js';
import type { HomePlace } from './choice.js';
import { languageOfWiki, whoseHomes } from './whose.js';

vi.mock('../../jev/jevClient.js', async importOriginal => ({
  ...await importOriginal<typeof import('../../jev/jevClient.js')>(), jevConfigured: vi.fn(), askJevChoice: vi.fn(),
}));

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

const asked: string[] = [];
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
  reader: from, listed: LISTED, names: new Map(), onPhase: () => undefined,
  jev: { store: { kept: async () => [], keep: async () => undefined, keptActs: async () => [], keepActs: async () => undefined } },
});
const people = (read: Awaited<ReturnType<typeof run>>['read']) =>
  Object.fromEntries([...read].map(([item, lives]) => [item, lives === 'unread' ? lives : lives.map(({ person }) => person)]));

beforeEach(() => {
  asked.length = 0;
  links = true;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.mocked(jevConfigured).mockReturnValue(true);
  vi.mocked(askJevChoice).mockImplementation(async ({ state }: JevChoiceQuestion) => {
    asked.push(`${state.person} | ${String(state.text).slice(0, 12)}`);
    const choice = String(state.text).includes(`${state.person} lived`) ? 'life' : 'made';
    return { choice, confidence: 0.9, probabilities: {}, model: JEV_MODEL, inputTokens: 500 };
  });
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
    expect(asked.sort()).toEqual(['Benedetto Viti | Luchino Visc', 'Frida Kahlo | The house wh', 'Guillermo Kahlo | The house wh', 'Yuri Gagarin | Yuri Gagarin']);
  });

  it('leaves unread a place whose links could not be read, and one with an unanswered person', async () => {
    links = false;
    expect(people((await run()).read)).toEqual({ Q1: 'unread', Q2: 'unread', Q3: ['Q7327'] });
    links = true;
    vi.mocked(askJevChoice).mockImplementation(async ({ state }) => {
      if (state.person === 'Guillermo Kahlo') throw new Error('Jev answered 500');
      return { choice: 'life', confidence: 0.9, probabilities: {}, model: JEV_MODEL, inputTokens: 500 };
    });
    const { read, why } = await run();
    expect(people(read)).toMatchObject({ Q1: 'unread', Q3: ['Q7327'] });
    expect(why).toBe('failed');
  });

  it('admits no answer less sure than an inscription\'s', async () => {
    vi.mocked(askJevChoice).mockResolvedValue({ choice: 'life', confidence: 0.59, probabilities: {}, model: JEV_MODEL, inputTokens: 500 });
    expect(people((await run()).read)).toEqual({ Q1: [], Q2: [], Q3: [] });
  });
});

describe('the language an edition is written in', () => {
  it.each([['enwiki', 'en'], ['simplewiki', 'en'], ['nowiki', 'nb'], ['pt_brwiki', 'pt-br'], ['be_x_oldwiki', 'be-tarask']])('of %s is %s', (wiki, language) => {
    expect(languageOfWiki(wiki)).toBe(language);
  });
});
