/**
 * An item's name where the subset holds no label for it in the reading
 * languages (#3164). The items are real, read off the development subset on
 * 2026-12-19: the memorial to the children of Krasny Bereg (Q96781729, with
 * Belarusian and Russian articles), the water towers of Grodno (Q13028907,
 * whose Belarusian title carries the edition's disambiguation), the Rahima
 * Khanum shrine at Nardaran (Q16413649, with Azerbaijani, Persian, Armenian,
 * Russian and Ukrainian articles), all three without a label in any language
 * the subset keeps, and Cologne Cathedral (Q4176), which has one. Belarus is
 * Q184, Azerbaijan Q227 and Russia Q159; the language facts are written for the test, as
 * `subsetLanguageFacts` would answer them. St Anastasia's monastery in Zhytomyr
 * (Q4180734) has Polish, Russian and Ukrainian articles and no label.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./entities.js', () => ({ termsOf: vi.fn(), entitiesOf: vi.fn() }));
vi.mock('./ownLanguage.js', () => ({ subsetLanguageFacts: vi.fn() }));
vi.mock('../places/placedCountries.js', () => ({ placedCountriesOf: vi.fn() }));
vi.mock('../../../db/index.js', () => ({ pool: { query: vi.fn() } }));
vi.mock('./kit.js', () => ({ NOT_WIKIPEDIA: ['commonswiki'] }));

import { entitiesOf, termsOf, type Kept, type Terms } from './entities.js';
import { subsetLanguageFacts, type LanguageFacts } from './ownLanguage.js';
import { placedCountriesOf } from '../places/placedCountries.js';
import { pool } from '../../../db/index.js';
import { namedTermsOf } from './names.js';

const KRASNY_BEREG_MEMORIAL = 'Q96781729';
const GRODNO_WATER_TOWERS = 'Q13028907';
const NARDARAN_SHRINE = 'Q16413649';
const ST_ANASTASIA = 'Q4180734';
const COLOGNE_CATHEDRAL = 'Q4176';
const BELARUS = 'Q184';
const AZERBAIJAN = 'Q227';
const RUSSIA = 'Q159';
const UKRAINE = 'Q212';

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
  vi.mocked(placedCountriesOf).mockResolvedValue(facts.countries);
  vi.mocked(subsetLanguageFacts).mockImplementation(async (_ids, countries) => ({ ...facts, countries }));
}

beforeEach(() => {
  vi.mocked(termsOf).mockReset().mockResolvedValue(labelled([[COLOGNE_CATHEDRAL, 'Cologne Cathedral']]));
  vi.mocked(entitiesOf).mockReset().mockResolvedValue(new Map());
  vi.mocked(subsetLanguageFacts).mockReset();
  indexOf(facts());
});

describe('namedTermsOf (#3164)', () => {
  it('names an item with no label from its article in its country\'s language, never by its id', async () => {
    const terms = await namedTermsOf([KRASNY_BEREG_MEMORIAL, NARDARAN_SHRINE]);

    expect(terms.get(KRASNY_BEREG_MEMORIAL)?.label).toBe('Помнік дзецям — ахвярам Вялікай Айчыннай вайны');
    expect(terms.get(NARDARAN_SHRINE)?.label).toBe('Rəhimə xanım ziyarətgahı');
  });

  it('reads the country from where the item stands, never from the item (#2977)', async () => {
    // Were its placement in Russia, its Russian article would name it, and not the Belarusian one.
    vi.mocked(placedCountriesOf).mockResolvedValue(new Map([[KRASNY_BEREG_MEMORIAL, [RUSSIA]]]));
    vi.mocked(subsetLanguageFacts).mockImplementation(async (_ids, countries) => (
      { ...facts(), countries, languages: new Map([[BELARUS, ['be', 'ru']], [RUSSIA, ['ru']]]) }));

    const terms = await namedTermsOf([KRASNY_BEREG_MEMORIAL]);

    expect(placedCountriesOf).toHaveBeenCalledWith([KRASNY_BEREG_MEMORIAL], new Map());
    expect(terms.get(KRASNY_BEREG_MEMORIAL)?.label).toBe('Памятник детям — жертвам Великой Отечественной войны');
  });

  it('gives an arrival\'s own point to say its country, so it is not named by the first edition until it is placed', async () => {
    const point = { latitude: 50.2661, longitude: 28.6181, globe: 'http://www.wikidata.org/entity/Q2' };
    vi.mocked(entitiesOf).mockResolvedValue(new Map([[ST_ANASTASIA, { entity: { claims: { P625: [{ value: point }] } } } as unknown as Kept]]));
    indexOf(facts({
      countries: new Map([[ST_ANASTASIA, [UKRAINE]]]), languages: new Map([[UKRAINE, ['uk']]]),
      sitelinks: new Map([[ST_ANASTASIA, {
        plwiki: 'Monaster św. Anastazji Rzymianki w Żytomierzu', ruwiki: 'Житомирский Свято-Анастасиевский монастырь', ukwiki: 'Свято-Анастасіївський ставропігійний жіночий монастир',
      }]]),
    }));

    const terms = await namedTermsOf([ST_ANASTASIA]);

    expect(placedCountriesOf).toHaveBeenCalledWith([ST_ANASTASIA], new Map([[ST_ANASTASIA, { lat: 50.2661, lon: 28.6181 }]]));
    expect(terms.get(ST_ANASTASIA)?.label).toBe('Свято-Анастасіївський ставропігійний жіночий монастир');
  });

  it('leaves out the edition\'s disambiguation in brackets', async () => {
    const terms = await namedTermsOf([GRODNO_WATER_TOWERS]);

    expect(terms.get(GRODNO_WATER_TOWERS)?.label).toBe('Воданапорныя вежы');
  });

  it('keeps a label the reading languages hold, and asks no article for it', async () => {
    const terms = await namedTermsOf([COLOGNE_CATHEDRAL, KRASNY_BEREG_MEMORIAL]);

    expect(terms.get(COLOGNE_CATHEDRAL)?.label).toBe('Cologne Cathedral');
    expect(subsetLanguageFacts).toHaveBeenCalledWith([KRASNY_BEREG_MEMORIAL], expect.any(Map));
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
