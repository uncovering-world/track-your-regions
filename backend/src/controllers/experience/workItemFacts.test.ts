/** What a work's Wikidata item says of it, on items as `wbgetentities` answers them (#3741). */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { askWikidata } from './commemorationSearch.js';
import { readNatures, readWorkFacts } from './workItemFacts.js';

vi.mock('./commemorationSearch.js', () => ({ askWikidata: vi.fn() }));

const item = (property: string, id: string, rank = 'normal') => ({
  id: `${property}-${id}`, rank, mainsnak: { snaktype: 'value', property, datavalue: { type: 'wikibase-entityid', value: { id } } },
});
const year = (property: string, time: string, precision: number) => ({
  id: `${property}-${time}`, rank: 'normal',
  mainsnak: { snaktype: 'value', property, datavalue: { type: 'time', value: { time, precision, calendarmodel: 'http://www.wikidata.org/entity/Q1985727' } } },
});
const picture = (file: string) => ({
  id: `P18-${file}`, rank: 'normal', mainsnak: { snaktype: 'value', property: 'P18', datavalue: { type: 'string', value: file } },
});
const named = (id: string, value: string) => ({ [id]: { id, labels: { en: { value } } } });
const answers = (...entities: object[]) => {
  vi.mocked(askWikidata).mockReset();
  for (const read of entities) vi.mocked(askWikidata).mockResolvedValueOnce({ entities: read } as never);
};

describe("a work's facts on Wikidata", () => {
  beforeEach(() => { vi.mocked(askWikidata).mockReset(); });

  it('reads its name, type, makers, date, picture and Wikipedias', async () => {
    answers({
      Q12418: {
        id: 'Q12418', labels: { de: { value: 'Mona Lisa (de)' }, en: { value: 'Mona Lisa' } },
        claims: {
          P31: [item('P31', 'Q3305213')], P170: [item('P170', 'Q762')], P571: [year('P571', '+1503-00-00T00:00:00Z', 9)],
          P18: [picture('Mona Lisa.jpg')],
        },
        sitelinks: { enwiki: { title: 'Mona Lisa' }, frwiki: { title: 'La Joconde' }, commonswiki: { title: 'Mona Lisa' }, enwikiquote: { title: 'Mona Lisa' } },
      },
    }, { ...named('Q3305213', 'painting'), ...named('Q762', 'Leonardo da Vinci') });
    expect(await readWorkFacts('Q12418')).toEqual({
      item: 'Q12418', name: 'Mona Lisa', type: 'painting', notWork: null, makers: ['Leonardo da Vinci'], attributedMakers: [],
      made: { year: 1503, month: null, day: null, span: null, circa: false },
      imageUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/Mona%20Lisa.jpg',
      sitelinks: 2, wikipediaUrl: 'https://en.wikipedia.org/wiki/Mona_Lisa',
    });
  });

  it('is an artwork with nothing more where the item says nothing more, its empty maps written as lists', async () => {
    answers({ Q1: { id: 'Q1', labels: { ar: { value: 'تمثال' } }, claims: [], sitelinks: [] } });
    expect(await readWorkFacts('Q1')).toEqual({
      item: 'Q1', name: 'تمثال', type: 'artwork', notWork: null, makers: [], attributedMakers: [], made: null, imageUrl: null, sitelinks: 0, wikipediaUrl: null,
    });
    expect(askWikidata).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['is missing', { Q2: { id: 'Q2', missing: '' } }],
    ['has no name', { Q2: { id: 'Q2', labels: [], claims: {} } }],
  ])('is nothing where the item %s', async (_why, read) => {
    answers(read);
    expect(await readWorkFacts('Q2')).toBeNull();
  });
});

describe('what tells a work from a person or an animal', () => {
  const RAHOTEP = { item: 'Q746710', description: 'prince of Ancient Egypt' };
  const nature = async (claims: object, description: string | null = 'x') => {
    answers({ Q9: { id: 'Q9', claims } }, named('Q3305213', 'painting'));
    return (await readNatures([{ item: 'Q9', description }])).get('Q9');
  };

  it('is a human, or whatever has a sex, as a show jumping horse and a goddess do', async () => {
    expect(await nature({ P31: [item('P31', 'Q5')] })).toEqual({ notWork: 'living', type: null });
    expect(await nature({ P31: [item('P31', 'Q726')], P21: [item('P21', 'Q44148')] })).toEqual({ notWork: 'living', type: null });
    expect(await nature({ P31: [item('P31', 'Q3305213')] })).toEqual({ notWork: null, type: null });
  });

  it('is on show itself where a collection or a place holds it, as Lindow Man is', async () => {
    expect((await nature({ P31: [item('P31', 'Q5')], P195: [item('P195', 'Q6373')] }))?.notWork).toBeNull();
    expect((await nature({ P31: [item('P31', 'Q5')], P276: [item('P276', 'Q6373')] }))?.notWork).toBeNull();
  });

  it('says what an item with no description is, and asks no names where each has one', async () => {
    expect(await nature({ P31: [item('P31', 'Q3305213')] }, null)).toEqual({ notWork: null, type: 'painting' });
    answers({ Q746710: { id: 'Q746710', claims: { P31: [item('P31', 'Q5')] } } });
    await readNatures([RAHOTEP]);
    expect(askWikidata).toHaveBeenCalledTimes(1);
  });

  it.each(['Q4167410', 'Q22808320'])('tells a page that only lists namesakes: %s', async (cls) => {
    expect((await nature({ P31: [item('P31', cls)] }))?.notWork).toBe('namesakes');
  });

  it('asks nothing where nothing was found', async () => {
    answers();
    expect((await readNatures([])).size).toBe(0);
    expect(askWikidata).not.toHaveBeenCalled();
  });
});
