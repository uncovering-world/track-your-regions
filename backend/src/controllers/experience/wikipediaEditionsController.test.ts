/**
 * Which edition each article opens in for a reader's languages (#2209,
 * #2717), worded from the Altes Museum's item as Wikidata links it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn() } }));

import { pool } from '../../db/index.js';
import { getWikipediaEditions } from './wikipediaEditionsController.js';
import { editionUrl, wikiOfLanguage } from '../../services/wikipediaEditionNames.js';
import { wikipediaEditionsQuerySchema } from '../../types/index.js';

const query = pool.query as unknown as ReturnType<typeof vi.fn>;
const ALTES = 'https://en.wikipedia.org/wiki/Altes_Museum';
const ALTAR = 'https://en.wikipedia.org/wiki/Pergamon_Altar';

beforeEach(() => {
  query.mockReset();
});

describe('getWikipediaEditions', () => {
  it('answers each article with the first of the reader\'s languages its item has, and leaves out one with none', async () => {
    query.mockResolvedValue({ rows: [
      { linked_wiki: 'enwiki', linked_title: 'Altes Museum', wiki: 'dewiki', title: 'Altes Museum' },
      { linked_wiki: 'enwiki', linked_title: 'Altes Museum', wiki: 'ruwiki', title: 'Старый музей' },
    ] });
    const answer = await getWikipediaEditions({ query: { articles: [ALTES, ALTAR], languages: ['ru', 'de'] } });

    expect(answer.editions).toEqual([{
      article: ALTES,
      url: 'https://ru.wikipedia.org/wiki/%D0%A1%D1%82%D0%B0%D1%80%D1%8B%D0%B9_%D0%BC%D1%83%D0%B7%D0%B5%D0%B9',
      language: 'ru',
    }]);
    const [, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params).toEqual([['enwiki', 'enwiki'], ['Altes Museum', 'Pergamon Altar'], ['ruwiki', 'dewiki']]);
  });

  it('asks only the languages ahead of English, and nothing for a reader who reads English first', async () => {
    query.mockResolvedValue({ rows: [] });
    await getWikipediaEditions({ query: { articles: [ALTES], languages: ['de', 'en', 'ru'] } });
    expect((query.mock.calls[0] as [string, unknown[]])[1]).toEqual([['enwiki'], ['Altes Museum'], ['dewiki']]);

    query.mockReset();
    expect(await getWikipediaEditions({ query: { articles: [ALTES], languages: ['en', 'ru'] } })).toEqual({ editions: [] });
    expect(query).not.toHaveBeenCalled();
  });

  it('reads only Wikipedia articles, never another address', async () => {
    expect(await getWikipediaEditions({
      query: { articles: ['https://example.com/wiki/Altes_Museum', 'https://en.wikipedia.org/w/index.php'], languages: ['ru'] },
    })).toEqual({ editions: [] });
    expect(query).not.toHaveBeenCalled();
  });

  it("answers a work's German article too, where it has no English one (#2717)", async () => {
    // Bruegel's Head of an Old Peasant Woman in the Alte Pinakothek (Q3985190) has no English
    // article, and its run links the German one: a reader of French is still offered the French.
    const german = 'https://de.wikipedia.org/wiki/Kopf_einer_alten_B%C3%A4uerin';
    query.mockResolvedValue({ rows: [
      { linked_wiki: 'dewiki', linked_title: 'Kopf einer alten Bäuerin', wiki: 'frwiki', title: 'Tête de paysanne' },
    ] });
    const answer = await getWikipediaEditions({ query: { articles: [german], languages: ['fr'] } });
    expect(answer.editions).toEqual([{
      article: german, url: 'https://fr.wikipedia.org/wiki/T%C3%AAte_de_paysanne', language: 'fr',
    }]);
    expect((query.mock.calls[0] as [string, unknown[]])[1]).toEqual([['dewiki'], ['Kopf einer alten Bäuerin'], ['frwiki']]);
  });
});

describe('an article in another language than English (#1964)', () => {
  it('answers a Turkish article with the German edition its item has', async () => {
    // The Petroglyphic Complexes of the Mongolian Altai (Q4361429) have no English article in the
    // subset of 2026-12-07: their place links the Turkish one, and a reader of German reads theirs.
    const turkish = 'https://tr.wikipedia.org/wiki/Mo%C4%9Fol_Altaylar%C4%B1_Petroglif_Kompleksi';
    query.mockResolvedValue({ rows: [
      { linked_wiki: 'trwiki', linked_title: 'Moğol Altayları Petroglif Kompleksi', wiki: 'dewiki', title: 'Petroglyphen des mongolischen Altai' },
    ] });
    const answer = await getWikipediaEditions({ query: { articles: [turkish], languages: ['de'] } });
    expect(answer.editions).toEqual([{
      article: turkish, url: 'https://de.wikipedia.org/wiki/Petroglyphen_des_mongolischen_Altai', language: 'de',
    }]);
    expect((query.mock.calls[0] as [string, unknown[]])[1]).toEqual([['trwiki'], ['Moğol Altayları Petroglif Kompleksi'], ['dewiki']]);
  });
});

describe('two spellings of one article', () => {
  it('answers each spelling the reader\'s links carry', async () => {
    query.mockResolvedValue({ rows: [{ linked_wiki: 'enwiki', linked_title: 'Altes Museum', wiki: 'ruwiki', title: 'Старый музей' }] });
    const spaced = 'https://en.wikipedia.org/wiki/Altes%20Museum';
    const answer = await getWikipediaEditions({ query: { articles: [ALTES, spaced], languages: ['ru'] } });
    expect(answer.editions.map(edition => edition.article)).toEqual([ALTES, spaced]);
    expect((query.mock.calls[0] as [string, unknown[]])[1]).toEqual([['enwiki'], ['Altes Museum'], ['ruwiki']]);
  });
});

describe('the edition a language names', () => {
  it('follows Wikidata\'s sitelinks, the two languages written otherwise included', () => {
    expect(wikiOfLanguage('ru')).toBe('ruwiki');
    expect(wikiOfLanguage('zh-classical')).toBe('zh_classicalwiki');
    expect(wikiOfLanguage('nb')).toBe('nowiki');
    expect(wikiOfLanguage('be-tarask')).toBe('be_x_oldwiki');
    expect(editionUrl('zh_classicalwiki', '長城')).toBe('https://zh-classical.wikipedia.org/wiki/%E9%95%B7%E5%9F%8E');
    expect(editionUrl('be_x_oldwiki', 'Мінск')).toBe('https://be-tarask.wikipedia.org/wiki/%D0%9C%D1%96%D0%BD%D1%81%D0%BA');
  });
});

describe('wikipediaEditionsQuerySchema', () => {
  it('takes one article or many, and languages as a comma list of codes', () => {
    expect(wikipediaEditionsQuerySchema.parse({ articles: ALTES, languages: 'ru,de' }))
      .toEqual({ articles: [ALTES], languages: ['ru', 'de'] });
    expect(wikipediaEditionsQuerySchema.safeParse({ articles: [ALTES], languages: 'ru,<script>' }).success).toBe(false);
    expect(wikipediaEditionsQuerySchema.safeParse({ articles: Array(101).fill(ALTES), languages: 'ru' }).success).toBe(false);
  });
});
