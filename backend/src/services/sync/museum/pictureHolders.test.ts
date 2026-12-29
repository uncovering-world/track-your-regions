/** What Commons files a print's shared picture under (#1733), with its Action API answering what the test names. */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { WaitBudget } from '../sourceRetry.js';

const { ask } = vi.hoisted(() => ({ ask: vi.fn() }));
vi.mock('../wikipediaCategories.js', async (original) => ({ ...(await original<object>()), askWikipediaOnce: ask }));

const { commonsFileCategories } = await import('./pictureHolders.js');
const address = (name: string) => `http://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(name)}`;
const JEROME = address('Albrecht Dürer - St. Jerome.jpg');
const categories = (...titles: string[]) => titles.map((title) => ({ title: `Category:${title}` }));
const read = commonsFileCategories(new WaitBudget(0), () => false);

afterEach(() => { vi.restoreAllMocks(); ask.mockReset(); });

describe('commonsFileCategories', () => {
  it('reads every page of the answer and leaves out a file Commons does not hold', async () => {
    ask.mockResolvedValueOnce({ continue: { clcontinue: 'x' }, query: { pages: [
      { title: 'File:Albrecht Dürer - St. Jerome.jpg', categories: categories('Engravings') }, { title: 'File:Gone.jpg', missing: true }] } })
      .mockResolvedValueOnce({ query: { pages: [{ title: 'File:Albrecht Dürer - St. Jerome.jpg', categories: categories('Prints in the Cleveland Museum of Art') }] } });
    expect(await read([JEROME, address('Gone.jpg')])).toEqual(new Map([[JEROME, ['Engravings', 'Prints in the Cleveland Museum of Art']]]));
    expect(ask.mock.calls[1][0]).toMatchObject({ clcontinue: 'x', prop: 'categories' });
  });

  it('answers nothing, and fails no run, where Commons cannot be read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    ask.mockRejectedValue(new Error('503'));
    expect(await read([JEROME])).toEqual(new Map());
  });
});
