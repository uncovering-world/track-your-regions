/**
 * The commemorates reading's door to Wikipedia asked of another edition than
 * English (#2491): the item of a title the lead in a country's language links,
 * asked of that edition on the run's transport, User-Agent and pace. No wiki
 * is asked; the fetchers are stood in for. Peter the Great (Q8479) is read off the #2435 measurement.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./articleItems.js', () => ({ articleItemsOfRun: vi.fn() }));
vi.mock('../wikipediaStructure.js', () => ({ structureArticleItems: vi.fn(async () => []), structureCategories: vi.fn() }));

import { articleItemsOfRun } from './articleItems.js';
import { structureArticleItems } from '../wikipediaStructure.js';
import type { CategoryOptions } from '../wikipediaCategories.js';
import { structureWiki } from './commemorates.js';

const PETER = 'Q8479';
const options: CategoryOptions = { userAgent: 'the-run-user-agent', pause: async () => undefined };

describe('the door asked of another edition', () => {
  beforeEach(() => vi.clearAllMocks());

  it('resolves a title on the edition that links it, through that edition\'s own lookup, never English Wikipedia\'s copy', async () => {
    const itemsOn = vi.fn(async () => new Map([['Пётр I', PETER]]));
    vi.mocked(articleItemsOfRun).mockReturnValue(itemsOn);
    const items = await structureWiki(options).articleItems(['Пётр I'], 'ru');
    expect(articleItemsOfRun).toHaveBeenCalledWith(options);
    expect(itemsOn).toHaveBeenCalledWith(['Пётр I'], 'ru');
    expect(structureArticleItems).not.toHaveBeenCalled();
    expect(items).toEqual(new Map([['Пётр I', { item: PETER, redirected: false }]]));
  });
});
