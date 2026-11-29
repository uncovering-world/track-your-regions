import { describe, expect, it, vi } from 'vitest';

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('../../db/index.js', () => ({ pool: { query } }));

import {
  criteriaOf, historyOfSite, listingEndsOf, readHeritageStatements, statedStay, type HeritageStatements,
} from './heritageStatements.js';

const date = (year: number, month: number | null = null, day: number | null = null) => ({
  year, month, day, span: null, circa: false, property: 'P580', statement: null,
});

describe('a stay as one statement dates it', () => {
  it('is open with no end, and ended on its end', () => {
    expect(statedStay(date(2012), null)).toEqual({ from: date(2012), ended: false, until: null });
    expect(statedStay(date(2004), date(2006))).toEqual({ from: date(2004), ended: true, until: date(2006) });
  });

  it('ends at a date not known where the end comes before the start', () => {
    expect(statedStay(date(2010), date(2006))).toEqual({ from: date(2010), ended: true, until: null });
  });

  it('ends at a date not known where the end is stated with no day (some value)', () => {
    expect(statedStay(date(2004), null, true)).toEqual({ from: date(2004), ended: true, until: null });
  });

  it('goes on where the end is still ahead', () => {
    expect(statedStay(date(2012), date(9999))).toEqual({ from: date(2012), ended: false, until: null });
  });
});

describe('what the statements say of one site', () => {
  // The Cultural Landscape and Archaeological Remains of the Bamiyan Valley
  // (208): the stay from 2003 is stated on the Buddhas' item, component 208-001,
  // and a component's designation ending ends that component, not the site.
  const statements: HeritageStatements = {
    itemsBySite: new Map([['208', { own: ['Q187985'], components: ['Q173527'] }]]),
    stays: new Map([['Q173527', [{ from: date(2003), ended: false, until: null }]]]),
    designations: new Map([['Q173527', [{ item: 'Q173527', from: date(2003), ended: true, until: date(2020) }]]]),
    partOfSite: new Set(),
    criteria: new Map([['Q187985', ['(i)', '(ii)', '(iii)', '(iv)', '(vi)']], ['Q173527', ['(i)']]]),
  };

  it('takes a stay stated on a component as the site\'s', () => {
    expect(historyOfSite(statements, '208').stays).toEqual([{ from: date(2003), ended: false, until: null }]);
  });

  it('reads a delisting only off the site\'s own items', () => {
    expect(historyOfSite(statements, '208').listingEnd).toBeNull();
  });

  it('says nothing of a site no item names', () => {
    expect(historyOfSite(statements, '999')).toEqual({ stays: [], listingEnd: null, criteria: null });
  });

  it('reads the criteria off the site\'s own items only, never a component\'s', () => {
    expect(historyOfSite(statements, '208').criteria).toEqual(['(i)', '(ii)', '(iii)', '(iv)', '(vi)']);
  });

  it('takes the criteria of two own items together: Auschwitz Birkenau on Q7341 and Q819729', () => {
    const auschwitz: HeritageStatements = {
      itemsBySite: new Map([['31', { own: ['Q7341', 'Q819729'], components: [] }]]),
      stays: new Map(), designations: new Map(), partOfSite: new Set(),
      criteria: new Map([['Q7341', ['(vi)']], ['Q819729', ['(vi)']]]),
    };
    expect(historyOfSite(auschwitz, '31').criteria).toEqual(['(vi)']);
  });
});

describe('the criteria an item states', () => {
  it('reads a statement with no rank key as normal, the shape the subset keeps, and never a deprecated one', () => {
    // The Hiroshima Peace Memorial's item, Q231140, as the subset keeps it.
    expect(criteriaOf([{ id: 'Q231140$1', value: 'Q23038980' }])).toEqual(['(vi)']);
    expect(criteriaOf([{ id: 'Q$1', value: 'Q23038976' }, { id: 'Q$2', value: 'Q23038980', rank: 'deprecated' }])).toEqual(['(ii)']);
    expect(criteriaOf([{ id: 'Q$1', value: 'Q23038976' }, { id: 'Q$2', value: 'Q23038980', rank: 'preferred' }])).toEqual(['(vi)']);
  });

  it('reads both of Wikidata\'s items for (x) as (x), and nothing else as a criterion', () => {
    expect(criteriaOf([{ id: 'Q$1', value: 'Q23038986' }, { id: 'Q$2', value: 'Q23038988' }, { id: 'Q$3', value: 'Q5' }])).toEqual(['(x)']);
  });
});

describe('reading the statements', () => {
  it('files a renumbered reference under its site, and reads its own items\' criteria from their entities', async () => {
    // The Bamiyan Valley's item names 208rev, the property as revised.
    const bamiyan = ['Q23038972', 'Q23038976', 'Q23038977', 'Q23038978', 'Q23038980'].map((value) => ({ id: 'Q50810144$c', value }));
    query.mockReset()
      .mockResolvedValueOnce({ rows: [{ subject: 'Q50810144', property: 'P757', statement_id: 'Q50810144$1', value: '208rev', qualifiers: null }] })
      .mockResolvedValueOnce({ rows: [{ id: 'Q50810144', p2614: bamiyan }] });
    const statements = await readHeritageStatements();
    expect(query.mock.calls[1][1]).toEqual([['Q50810144']]);
    expect(statements!.criteria.get('Q50810144')).toEqual(['(i)', '(ii)', '(iii)', '(iv)', '(vi)']);
    expect(historyOfSite(statements!, '208').criteria).toEqual(['(i)', '(ii)', '(iii)', '(iv)', '(vi)']);
  });

  it('leaves a designation whose stated end is still ahead open, and one ended on a day not known ended', async () => {
    const time = (year: number) => ({ time: `+${year}-01-01T00:00:00Z`, precision: 11 });
    query.mockReset()
      .mockResolvedValueOnce({ rows: [
        { subject: 'Q1', property: 'P1435', statement_id: 'Q1$1', value: null, qualifiers: { P580: [time(2004)], P582: [time(2999)] } },
        { subject: 'Q2', property: 'P1435', statement_id: 'Q2$1', value: null, qualifiers: { P580: [time(2004)], P582: [{ somevalue: true }] } },
      ] })
      .mockResolvedValueOnce({ rows: [] });
    const statements = await readHeritageStatements();
    expect(statements!.designations.get('Q1')).toEqual([expect.objectContaining({ ended: false, until: null })]);
    expect(statements!.designations.get('Q2')).toEqual([expect.objectContaining({ ended: true, until: null })]);
  });

  it('reads an open designation as part of a World Heritage Site apart from the World Heritage designations', async () => {
    // The Burgess Shale (Q852085), on the List 1980 to 1984, then part of the Canadian Rocky Mountain Parks;
    // Q2 a part whose designation as one ended.
    const year = (y: number) => ({ time: `+${y}-00-00T00:00:00Z`, precision: 9 });
    query.mockReset()
      .mockResolvedValueOnce({ rows: [
        { subject: 'Q852085', property: 'P1435', statement_id: 'Q852085$1', value: null, value_item: 'Q9259', qualifiers: { P580: [year(1980)], P582: [year(1984)] } },
        { subject: 'Q852085', property: 'P1435', statement_id: 'Q852085$2', value: null, value_item: 'Q43113623', qualifiers: { P580: [year(1984)] } },
        { subject: 'Q2', property: 'P1435', statement_id: 'Q2$1', value: null, value_item: 'Q43113623', qualifiers: { P580: [year(1984)], P582: [year(2001)] } },
      ] })
      .mockResolvedValueOnce({ rows: [] });
    const statements = await readHeritageStatements();
    expect(query.mock.calls[0][1]).toEqual(['Q222384', 'Q9259', 'Q43113623']);
    expect(statements!.designations.get('Q852085')).toEqual([expect.objectContaining({ ended: true, until: expect.objectContaining({ year: 1984 }) })]);
    expect([...statements!.partOfSite]).toEqual(['Q852085']);
  });

  it('files the listing ends under the site\'s number, as the reference is read in SQL', async () => {
    query.mockReset().mockResolvedValueOnce({ rows: [] });
    await listingEndsOf(['208']);
    // The pattern as Postgres receives it: a JavaScript template literal turns an unknown escape into its letter.
    const pattern = /FROM '([^']+)'\) AS site/.exec(String(query.mock.calls[0][0]))?.[1];
    expect(pattern).toBeDefined();
    const site = (reference: string) => new RegExp(pattern!).exec(reference)?.[1] ?? null;
    expect(site('208rev')).toBe('208');
    expect(site('1150')).toBe('1150');
    expect(site('292bis')).toBe('292');
    expect(site('292-001')).toBeNull();
  });
});
