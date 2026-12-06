import { beforeEach, describe, expect, it, vi } from 'vitest';

const { query, entities } = vi.hoisted(() => ({ query: vi.fn(), entities: vi.fn() }));
vi.mock('../../db/index.js', () => ({ pool: { query } }));
vi.mock('./subset/entities.js', () => ({ entitiesOf: entities }));

import type { CompactStatement } from '../dumps/wikidata/compactEntity.js';
import type { Designation, HeritageStatements } from './heritageStatements.js';
import { areaOf, delistedSites } from './delistedSites.js';

const date = (year: number, month: number | null = null, day: number | null = null) => ({
  year, month, day, span: null, circa: false, property: 'P582', statement: 'Q2021552$1',
});

/**
 * What the subset states, read on 2026-11-29: Liverpool – Maritime Mercantile
 * City (Q2021552, site 1150), on the List 2004 to 21 July 2021 and on the
 * Danger List from 2012 with no end; Cologne Cathedral (Q4176, site 292), still
 * listed; and the Dresden Elbe Valley (Q663836, site 1156), 2004 to 2009.
 */
const statements = (): HeritageStatements => ({
  itemsBySite: new Map([
    ['1150', { own: ['Q2021552'], components: [] }],
    ['292', { own: ['Q4176'], components: [] }],
    ['1156', { own: ['Q663836'], components: [] }],
  ]),
  stays: new Map([['Q2021552', [{ from: { ...date(2012), property: 'P580' }, ended: false, until: null }]]]),
  designations: new Map([
    ['Q2021552', [{ item: 'Q2021552', from: { ...date(2004), property: 'P580' }, ended: true, until: date(2021, 7, 21) }]],
    ['Q4176', [{ item: 'Q4176', from: date(1996), ended: false, until: null }]],
    ['Q663836', [{ item: 'Q663836', from: date(2004), ended: true, until: date(2009) }]],
  ]),
  partOfSite: new Set(),
  criteria: new Map(),
});

const statement = (value: CompactStatement['value'], qualifiers?: CompactStatement['qualifiers']): CompactStatement => ({ id: 'Q$1', value, qualifiers });

/** Liverpool's item as the subset keeps it: its point, its criteria and its two areas. */
const liverpool = {
  id: 'Q2021552',
  labels: { en: 'Liverpool – Maritime Mercantile City' },
  claims: {
    P625: [statement({ latitude: 53.4, longitude: -2.99 })],
    P2614: [statement('Q23038978'), statement('Q23038976'), statement('Q23038977')],
    P2046: [
      statement({ amount: '+750.5', unit: 'http://www.wikidata.org/entity/Q35852' }, { P518: ['Q64364418'] }),
      statement({ amount: '+136', unit: 'http://www.wikidata.org/entity/Q35852' }, { P518: ['Q9259'] }),
    ],
  },
};

describe('the delisted sites a run takes in', () => {
  beforeEach(() => {
    query.mockReset().mockResolvedValue({ rows: [] });
    entities.mockReset().mockResolvedValue(new Map([['Q2021552', { entity: liverpool }]]));
  });

  it('takes in a site whose designation ended, delisted on the day Wikidata gives, with its stay closed then', async () => {
    const [site, ...rest] = await delistedSites(statements(), new Set(['292']));
    expect(rest).toEqual([]);
    expect(site).toMatchObject({ site: '1150', item: 'Q2021552', name: 'Liverpool – Maritime Mercantile City' });
    expect(site.reading).toMatchObject({
      criteria: ['(ii)', '(iii)', '(iv)'], areaHa: 136,
      listing: { ended: true, until: { year: 2021, month: 7, day: 21 }, ending: 'delisted' },
    });
    // Wikidata leaves the stay open; the run's `staysOf` closes it with the delisting.
    expect(site.reading.stated).toEqual([expect.objectContaining({ ended: false, from: expect.objectContaining({ year: 2012 }) })]);
  });

  it('reads a statement with no rank key as normal, as the subset stores one, and never a deprecated one', async () => {
    // The subset keeps a normal statement without a rank key (`{"id": "Q141298543$…", "value": "Q23038980"}`),
    // the shape nearly every criterion statement it holds has (ADR-0105's compact form).
    const asStored = (value: string, rank?: 'deprecated'): CompactStatement => (rank ? { id: 'Q$2', value, rank } : { id: 'Q$1', value });
    const claims = {
      ...liverpool.claims,
      P2614: [asStored('Q23038978'), asStored('Q23038976'), asStored('Q23038977'), asStored('Q23038980', 'deprecated')],
      P2046: [{ id: 'Q$3', value: { amount: '+136', unit: 'http://www.wikidata.org/entity/Q35852' }, qualifiers: { P518: ['Q9259'] } }],
    };
    entities.mockResolvedValue(new Map([['Q2021552', { entity: { ...liverpool, claims } }]]));
    const [site] = await delistedSites(statements(), new Set(['292']));
    expect(site.reading).toMatchObject({ criteria: ['(ii)', '(iii)', '(iv)'], areaHa: 136 });
  });

  it('takes the delisting day off the designation that dates it, where another ended one states no day', async () => {
    const twice = statements();
    twice.designations.set('Q2021552', [
      { item: 'Q2021552', from: date(2004), ended: true, until: null },
      { item: 'Q2021552', from: date(2004), ended: true, until: date(2021, 7, 21) },
    ]);
    const [site] = await delistedSites(twice, new Set(['292']));
    expect(site.reading.listing).toMatchObject({ ended: true, until: { year: 2021, month: 7, day: 21 } });
  });

  it('asks the entities of every site struck off, and none the dataset still lists', async () => {
    await delistedSites(statements(), new Set(['292']));
    expect(entities).toHaveBeenCalledWith(['Q2021552', 'Q663836']);
  });

  const heldLiverpool = (former: boolean, written: boolean) => ({ external_id: '1150', id: 41, experience_id: 7, former, written });

  it('leaves a site the catalogue holds as listed to its missing card, and a former one whose history is written as it is', async () => {
    query.mockResolvedValue({ rows: [heldLiverpool(false, false)] });
    expect(await delistedSites(statements(), new Set(['292']))).toEqual([]);
    query.mockResolvedValue({ rows: [heldLiverpool(true, true)] });
    expect(await delistedSites(statements(), new Set(['292']))).toEqual([]);
  });

  it('hands a site held as former with no history its history alone, never taking it in again', async () => {
    // Liverpool, held as former with no dates after migration 269 emptied the tables.
    query.mockResolvedValue({ rows: [heldLiverpool(true, false)] });
    const [liverpool] = await delistedSites(statements(), new Set(['292']));
    expect(liverpool).toMatchObject({ site: '1150', held: { recordId: 41, experienceId: 7 } });
    expect(liverpool).not.toHaveProperty('lat');
    expect(liverpool.reading.listing).toMatchObject({ ended: true, until: { year: 2021, month: 7, day: 21 }, ending: 'delisted' });
    expect(liverpool.reading.stated).toEqual([expect.objectContaining({ from: expect.objectContaining({ year: 2012 }) })]);
  });

  it('hands a held former site its history even where its item states no point', async () => {
    query.mockResolvedValue({ rows: [heldLiverpool(true, false)] });
    entities.mockResolvedValue(new Map([['Q2021552', { entity: { ...liverpool, claims: { ...liverpool.claims, P625: [] } } }]]));
    expect((await delistedSites(statements(), new Set(['292']))).map((s) => s.site)).toEqual(['1150']);
  });

  it('skips an item the subset does not keep, or one with no point', async () => {
    entities.mockResolvedValue(new Map([['Q2021552', { entity: { ...liverpool, claims: { ...liverpool.claims, P625: [] } } }]]));
    expect(await delistedSites(statements(), new Set())).toEqual([]);
  });
});

describe('a site another property took in', () => {
  const ended = (item: string, from: number, until: number): Designation[] => [{ item, from: date(from), ended: true, until: date(until) }];

  /**
   * The five ended listings the subset states, read on 2026-11-29: the Arabian
   * Oryx Sanctuary (Q2015257, 654), the Dresden Elbe Valley (Q663836, 1156) and
   * Liverpool (Q2021552, 1150), struck off; the Burgess Shale (Q852085, 133) and
   * the Château de Chambord (Q205367, 161), each still designated part of a World
   * Heritage Site (Q43113623), Chambord's item filed under the Loire Valley's
   * reference (933, Q2789507) as well, the P757 live Wikidata states and the subset lacks.
   */
  const fiveSites = (): HeritageStatements => ({
    itemsBySite: new Map([
      ['654', { own: ['Q2015257'], components: [] }],
      ['1156', { own: ['Q663836'], components: [] }],
      ['1150', { own: ['Q2021552'], components: [] }],
      ['133', { own: ['Q852085'], components: [] }],
      ['161', { own: ['Q205367'], components: [] }],
      ['933', { own: ['Q2789507', 'Q205367'], components: [] }],
    ]),
    stays: new Map(),
    designations: new Map([
      ['Q2015257', ended('Q2015257', 1994, 2007)],
      ['Q663836', ended('Q663836', 2004, 2009)],
      ['Q2021552', ended('Q2021552', 2004, 2021)],
      ['Q852085', ended('Q852085', 1980, 1984)],
      ['Q205367', ended('Q205367', 1981, 2000)],
      ['Q2789507', [{ item: 'Q2789507', from: date(2000), ended: false, until: null }]],
    ]),
    partOfSite: new Set(['Q852085', 'Q205367']),
    criteria: new Map(),
  });

  /** The items of the sites the run would take in, as it asks the subset for them. */
  const struckOff = async (statements: HeritageStatements, listed: string[]) => {
    await delistedSites(statements, new Set(listed));
    return entities.mock.calls[0][0] as string[];
  };

  beforeEach(() => {
    query.mockReset().mockResolvedValue({ rows: [] });
    entities.mockReset().mockResolvedValue(new Map());
  });

  it('takes in the three sites the List struck off, and the Burgess Shale and Chambord with them', async () => {
    expect(await struckOff(fiveSites(), ['933'])).toEqual(['Q2015257', 'Q663836', 'Q2021552', 'Q852085', 'Q205367']);
  });

  it('ends the own listing of a site another property took in as dropped, and of one struck off as delisted', async () => {
    entities.mockResolvedValue(new Map([
      ['Q205367', { entity: { ...liverpool, labels: { en: 'Château de Chambord' } } }],
      ['Q2021552', { entity: liverpool }],
    ]));
    const sites = await delistedSites(fiveSites(), new Set(['933']));
    const ending = (name: string) => sites.find((site) => site.name === name)?.reading.listing.ending;
    // Chambord never left the List: it stopped being listed under its own
    // number when the Loire Valley took it in, and no part relation is made.
    expect(ending('Château de Chambord')).toBe('dropped');
    expect(ending(liverpool.labels.en)).toBe('delisted');
  });

  it('reads a site whose item states an ended designation and an open one as part of a site as taken in', async () => {
    const statements = fiveSites();
    statements.itemsBySite.set('9001', { own: ['Q9001'], components: [] });
    statements.designations.set('Q9001', ended('Q9001', 1985, 1999));
    statements.partOfSite.add('Q9001');
    entities.mockResolvedValue(new Map([['Q9001', { entity: { ...liverpool, labels: { en: 'Nine thousand one' } } }]]));
    const sites = await delistedSites(statements, new Set(['933']));
    expect(sites.find((site) => site.item === 'Q9001')?.reading.listing.ending).toBe('dropped');
  });

  it('reads a site whose item names a reference the dataset lists as taken in, and as struck off where the dataset does not', async () => {
    const statements = fiveSites();
    statements.itemsBySite.set('9002', { own: ['Q9002'], components: [] });
    statements.itemsBySite.set('944', { own: [], components: ['Q9002'] });
    statements.designations.set('Q9002', ended('Q9002', 1985, 1999));
    entities.mockResolvedValue(new Map([['Q9002', { entity: { ...liverpool, labels: { en: 'Nine thousand two' } } }]]));
    const ending = async (listed: string[]) =>
      (await delistedSites(statements, new Set(listed))).find((site) => site.item === 'Q9002')?.reading.listing.ending;
    expect(await ending(['933', '944'])).toBe('dropped');
    expect(await ending(['933'])).toBe('delisted');
  });
});

describe('the inscribed area of a delisted site', () => {
  it('reads the core zone and never the buffer zone', () => {
    expect(areaOf(liverpool.claims.P2046)).toBe(136);
  });

  it('reads an area in square kilometres as hectares', () => {
    // The Arabian Oryx Sanctuary, 27,500 km².
    expect(areaOf([statement({ amount: '+27500', unit: 'http://www.wikidata.org/entity/Q712226' }, { P518: ['Q9259'] })])).toBe(2_750_000);
  });

  it('answers none for an area with no part named', () => {
    expect(areaOf([statement({ amount: '+136', unit: 'http://www.wikidata.org/entity/Q35852' })])).toBeNull();
  });
});
