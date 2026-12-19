/**
 * An item's name where the subset holds no label for it in the reading
 * languages (#3164). The items are real, read off the development subset on
 * 2026-12-19: the memorial to the children of Krasny Bereg (Q96781729, with
 * Belarusian and Russian articles), the water towers of Grodno (Q13028907,
 * whose Belarusian title carries the edition's disambiguation), the Rahima
 * Khanum shrine at Nardaran (Q16413649, with Azerbaijani, Persian, Armenian,
 * Russian and Ukrainian articles), all three without a label in any language
 * the subset keeps, and Cologne Cathedral (Q4176), which has one. Belarus is
 * Q184 and Azerbaijan Q227; the language facts are written for the test, as
 * `subsetLanguageFacts` would answer them.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./entities.js', () => ({ termsOf: vi.fn() }));
vi.mock('./ownLanguage.js', () => ({ subsetLanguageFacts: vi.fn() }));
vi.mock('../../../db/index.js', () => ({ pool: { query: vi.fn() } }));
vi.mock('./kit.js', () => ({ NOT_WIKIPEDIA: ['commonswiki'] }));

import { termsOf, type Terms } from './entities.js';
import { subsetLanguageFacts, type LanguageFacts } from './ownLanguage.js';
import { pool } from '../../../db/index.js';
import { namedTermsOf } from './names.js';

const KRASNY_BEREG_MEMORIAL = 'Q96781729';
const GRODNO_WATER_TOWERS = 'Q13028907';
const NARDARAN_SHRINE = 'Q16413649';
const COLOGNE_CATHEDRAL = 'Q4176';
const BELARUS = 'Q184';
const AZERBAIJAN = 'Q227';

const SITELINKS: Record<string, Record<string, string>> = {
  [KRASNY_BEREG_MEMORIAL]: {
    bewiki: 'Помнік дзецям — ахвярам Вялікай Айчыннай вайны',
    ruwiki: 'Памятник детям — жертвам Великой Отечественной войны',
  },
  [GRODNO_WATER_TOWERS]: { bewiki: 'Воданапорныя вежы (Гродна)', ruwiki: 'Кася и Бася' },
  [NARDARAN_SHRINE]: {
    azwiki: 'Rəhimə xanım ziyarətgahı', fawiki: 'مسجد نارداران', hywiki: 'Նարդարան մզկիթ',
    ruwiki: 'Нардаранская мечеть', ukwiki: 'Нардаранська мечеть',
  },
};

function facts(over: Partial<LanguageFacts> = {}): LanguageFacts {
  return {
    countries: new Map([[KRASNY_BEREG_MEMORIAL, [BELARUS]], [GRODNO_WATER_TOWERS, [BELARUS]], [NARDARAN_SHRINE, [AZERBAIJAN]]]),
    languages: new Map([[BELARUS, ['be', 'ru']], [AZERBAIJAN, ['az']]]),
    sitelinks: new Map(Object.entries(SITELINKS)),
    ...over,
  };
}

const labelled = (entries: Array<[string, string | null]>) =>
  new Map<string, Terms>(entries.map(([id, label]) => [id, { label, description: null }]));

/** The sitelinks' index, as the facts' articles have it: an item there has an article at all. */
function indexOf(facts: LanguageFacts) {
  vi.mocked(pool.query).mockImplementation((async (_sql: string, [ids]: [string[]]) => ({
    rows: ids.filter((id) => Object.keys(facts.sitelinks.get(id) ?? {}).length).map((id) => ({ id })),
  })) as never);
  vi.mocked(subsetLanguageFacts).mockResolvedValue(facts);
}

beforeEach(() => {
  vi.mocked(termsOf).mockReset().mockResolvedValue(labelled([[COLOGNE_CATHEDRAL, 'Cologne Cathedral']]));
  vi.mocked(subsetLanguageFacts).mockReset();
  indexOf(facts());
});

describe('namedTermsOf (#3164)', () => {
  it('names an item with no label from its article in its country\'s language, never by its id', async () => {
    const terms = await namedTermsOf([KRASNY_BEREG_MEMORIAL, NARDARAN_SHRINE]);

    expect(terms.get(KRASNY_BEREG_MEMORIAL)?.label).toBe('Помнік дзецям — ахвярам Вялікай Айчыннай вайны');
    expect(terms.get(NARDARAN_SHRINE)?.label).toBe('Rəhimə xanım ziyarətgahı');
  });

  it('leaves out the edition\'s disambiguation in brackets', async () => {
    const terms = await namedTermsOf([GRODNO_WATER_TOWERS]);

    expect(terms.get(GRODNO_WATER_TOWERS)?.label).toBe('Воданапорныя вежы');
  });

  it('keeps a label the reading languages hold, and asks no article for it', async () => {
    const terms = await namedTermsOf([COLOGNE_CATHEDRAL, KRASNY_BEREG_MEMORIAL]);

    expect(terms.get(COLOGNE_CATHEDRAL)?.label).toBe('Cologne Cathedral');
    expect(subsetLanguageFacts).toHaveBeenCalledWith([KRASNY_BEREG_MEMORIAL]);
  });

  it('takes the English article first, as the label service\'s first language', async () => {
    indexOf(facts({
      sitelinks: new Map([[NARDARAN_SHRINE, { ...SITELINKS[NARDARAN_SHRINE], enwiki: 'Rahima Khanum Shrine' }]]),
    }));

    const terms = await namedTermsOf([NARDARAN_SHRINE]);

    expect(terms.get(NARDARAN_SHRINE)?.label).toBe('Rahima Khanum Shrine');
  });

  it('takes the first edition by name where its country\'s languages have no article', async () => {
    indexOf(facts({ countries: new Map() }));

    const terms = await namedTermsOf([KRASNY_BEREG_MEMORIAL]);

    expect(terms.get(KRASNY_BEREG_MEMORIAL)?.label).toBe('Помнік дзецям — ахвярам Вялікай Айчыннай вайны');
  });

  it('gives an item with no label and no article no name, and never its id', async () => {
    indexOf(facts({ sitelinks: new Map() }));

    const terms = await namedTermsOf([KRASNY_BEREG_MEMORIAL]);

    expect(terms.get(KRASNY_BEREG_MEMORIAL)?.label ?? null).toBeNull();
  });
});
