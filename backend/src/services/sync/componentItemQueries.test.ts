/**
 * What the component-item search reads from Wikidata's own API (#1272): every
 * label of a candidate, and the picture and description of a confirmed item.
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('./wikipediaCategories.js', () => ({ askWikipediaOnce: vi.fn() }));
vi.mock('./articleChoice.js', () => ({ otherLanguageArticles: vi.fn(async () => new Map()) }));

const { WaitBudget } = await import('./wikidataUtils.js');
const { contentsOf, labelsOf } = await import('./componentItemQueries.js');
const { askWikipediaOnce } = await import('./wikipediaCategories.js');
const { otherLanguageArticles } = await import('./articleChoice.js');

const hooks = () => ({ budget: new WaitBudget(1000) });

describe('contentsOf', () => {
  it("reads each confirmed item's first picture by its address, its English description, article, label and coordinate, skipping a deprecated statement", async () => {
    vi.mocked(askWikipediaOnce).mockResolvedValue({
      entities: {
        Q98501: {
          labels: { mul: { value: 'Castra of Bologa' } },
          descriptions: { en: { value: 'Roman fort in Cluj County, Romania' } },
          sitelinks: { enwiki: { title: "Castra of Bologa (Cluj)" } },
          claims: {
            P18: [
              { rank: 'normal', mainsnak: { datavalue: { value: 'Castrul roman (Bologa) 2.jpg' } } },
              { rank: 'deprecated', mainsnak: { datavalue: { value: 'A wrong file.jpg' } } },
              { rank: 'normal', mainsnak: { datavalue: { value: 'Castrul roman (Bologa) 1.jpg' } } },
            ],
            P625: [
              { rank: 'deprecated', mainsnak: { datavalue: { value: { latitude: 1, longitude: 2 } } } },
              { rank: 'normal', mainsnak: { datavalue: { value: { latitude: 46.9, longitude: 23.0 } } } },
            ],
            P856: [
              { rank: 'normal', mainsnak: { datavalue: { value: 'https://an-older-address.example/' } } },
              { rank: 'preferred', mainsnak: { datavalue: { value: 'http://whc.unesco.org/en/list/906' } } },
              {
                rank: 'preferred', mainsnak: { datavalue: { value: 'https://castra.example/ended' } },
                qualifiers: { P582: [{ snaktype: 'value' }] },
              },
              {
                rank: 'preferred', mainsnak: { datavalue: { value: 'https://castra.example/ro' } },
                qualifiers: { P582: [{ snaktype: 'novalue' }] },
              },
              { rank: 'preferred', mainsnak: { datavalue: { value: 'https://castra.example/' } } },
            ],
          },
        },
        Q98502: { claims: {} },
        // An id Wikidata does not have comes back as an entry marked missing, not as none.
        Q98503: { id: 'Q98503', missing: '' },
      },
    } as never);

    const contents = await contentsOf(['Q98501', 'Q98502', 'Q98503'], hooks());

    expect(vi.mocked(askWikipediaOnce).mock.calls[0][0]).toMatchObject({
      action: 'wbgetentities', ids: 'Q98501|Q98502|Q98503', props: 'claims|descriptions|labels|sitelinks', languages: 'en|mul', sitefilter: 'enwiki',
    });
    // The query service's spelling of a file: a space as %20, a parenthesis as %28,
    // so the picture is the same address the run stores for the same file.
    expect(contents.get('Q98501')).toEqual({
      image: 'http://commons.wikimedia.org/wiki/Special:FilePath/Castrul%20roman%20%28Bologa%29%201.jpg',
      description: 'Roman fort in Cluj County, Romania',
      // The title as an article address, parentheses kept as MediaWiki writes them.
      article: 'https://en.wikipedia.org/wiki/Castra_of_Bologa_(Cluj)',
      // The first stated of the best-ranked ones, the World Heritage Centre's page being none and an ended address giving way.
      website: 'https://castra.example/ro',
      label: 'Castra of Bologa',
      point: { lon: 23.0, lat: 46.9 },
    });
    expect(contents.get('Q98502')).toEqual({ image: null, description: null, article: null, website: null, label: null, point: null });
    expect(contents.has('Q98503')).toBe(false);
    // Only the item with no English article asks the chooser.
    expect(vi.mocked(otherLanguageArticles)).toHaveBeenLastCalledWith(['Q98502']);
  });

  it("gives an item's English website where the first it states is in another language (#3754)", async () => {
    const website = (value: string, language: string) => ({
      rank: 'normal', mainsnak: { datavalue: { value } }, qualifiers: { P407: [{ datavalue: { value: { id: language } } }] },
    });
    vi.mocked(askWikipediaOnce).mockResolvedValue({
      entities: { Q10257: { claims: { P856: [
        website('https://www.eurotunnel.com/fr/', 'Q150'), website('https://www.leshuttle.com/uk-en', 'Q1860'),
      ] } } },
    } as never);

    expect((await contentsOf(['Q10257'], hooks())).get('Q10257')?.website).toBe('https://www.leshuttle.com/uk-en');
  });

  it('gives an item with no English article the one in another language the chooser keeps (#1964)', async () => {
    // Fujisan's 1418-006, the Fuji Sengen-jinja Shrine, links a Japanese article alone.
    const shrine = 'https://ja.wikipedia.org/wiki/%E6%9D%B1%E5%8F%A3%E6%9C%AC%E5%AE%AE%E5%86%A8%E5%A3%AB%E6%B5%85%E9%96%93%E7%A5%9E%E7%A4%BE';
    vi.mocked(askWikipediaOnce).mockResolvedValueOnce({ entities: { Q11526304: { claims: {} } } } as never);
    vi.mocked(otherLanguageArticles).mockResolvedValueOnce(new Map([['Q11526304', shrine]]));
    expect((await contentsOf(['Q11526304'], hooks())).get('Q11526304')?.article).toBe(shrine);
  });

  it('keeps what Wikidata answered when the articles in other languages cannot be chosen', async () => {
    vi.mocked(askWikipediaOnce).mockResolvedValueOnce({
      entities: { Q11526304: { claims: {}, descriptions: { en: { value: 'Shinto shrine in Japan' } } } },
    } as never);
    vi.mocked(otherLanguageArticles).mockRejectedValueOnce(new Error('the subset could not be read'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const shrine = (await contentsOf(['Q11526304'], hooks())).get('Q11526304');
    expect(shrine).toMatchObject({ article: null, description: 'Shinto shrine in Japan' });
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});

describe('labelsOf', () => {
  it('keeps every label for matching, the English one, else the multilingual one, to name the item by (#1358), and every name', async () => {
    vi.mocked(askWikipediaOnce).mockResolvedValueOnce({
      entities: {
        Q98511: { labels: { tr: { value: 'Bir türbe' }, en: { value: 'A shrine' } }, aliases: { tr: [{ value: 'Türbe' }, { value: 'A shrine' }], en: [{ value: 'The tomb' }] } },
        Q98512: { labels: { mul: { value: 'Kastell Fixture' }, de: { value: 'Kastell Fixture' }, ro: { value: 'Castrul Fixture' } } },
        Q98513: { labels: { fr: { value: 'Un phare' } } },
      },
    } as never);

    const labels = await labelsOf(['Q98511', 'Q98512', 'Q98513'], hooks());

    expect(labels.get('Q98511')).toEqual({ all: ['Bir türbe', 'A shrine'], everyName: ['The tomb', 'Bir türbe', 'A shrine', 'Türbe'], english: 'A shrine' });
    expect(labels.get('Q98512')).toEqual({ all: ['Kastell Fixture', 'Castrul Fixture'], everyName: ['Kastell Fixture', 'Castrul Fixture'], english: 'Kastell Fixture' });
    expect(labels.get('Q98513')).toEqual({ all: ['Un phare'], everyName: ['Un phare'], english: null });
  });
});
