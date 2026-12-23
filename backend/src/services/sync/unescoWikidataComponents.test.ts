import { describe, expect, it, vi } from 'vitest';
import {
  readSiteComponentLines, siteComponentLines, type SiteComponentItem,
} from './unescoWikidataComponents.js';
import { componentsFromOf, linesToWrite } from './unescoSyncService.js';
import { wikidataLinesResolution } from './unescoComponents.js';

/**
 * A World Heritage site the List gives no component list takes its
 * components from Wikidata (#3078): which items are components, under which
 * reference, named and placed how, and what a failed read leaves. The items
 * are the measured ones of the Routes of Santiago de Compostela in France
 * (868) and the First World War's memorial sites (1567), on 2026-12-16.
 */

const item = (over: Partial<SiteComponentItem> & { item: string }): SiteComponentItem => ({
  whcIds: [], codes: [], designated: false, partOf: false, coordinates: [], label: null, otherLabel: null, officialNames: [], ...over,
});

describe("868's components, by their World Heritage ids", () => {
  const perigueux = item({
    item: 'Q1736213', whcIds: ['868-001'], designated: true, coordinates: ['Point(0.7228 45.1836)'],
    label: 'Périgueux Cathedral', officialNames: ['Cathédrale Saint-Front'],
  });
  // Amiens Cathedral is World Heritage site 162 on its own as well.
  const amiens = item({
    item: 'Q106934', whcIds: ['162', '162bis', '868-062'], designated: true, coordinates: ['Point(2.3021 49.89457)'],
    label: 'Amiens Cathedral', officialNames: ['cathédrale Notre-Dame*'],
  });

  it("makes a line of each item carrying a component id of the site, under that id, and none of another site's", () => {
    const { lines } = siteComponentLines('868', [amiens, perigueux, item({ item: 'Q1', whcIds: ['8680-001'], coordinates: ['Point(1 1)'] })]);
    expect(lines).toEqual([
      { ref: '868-001', name: 'Périgueux Cathedral', lon: 0.7228, lat: 45.1836, item: 'Q1736213', items: ['Q1736213'] },
      { ref: '868-062', name: 'Amiens Cathedral', lon: 2.3021, lat: 49.89457, item: 'Q106934', items: ['Q106934'] },
    ]);
  });

  it('reads a component id under another inscription of the property', () => {
    const { lines } = siteComponentLines('868', [item({ item: 'Q2', whcIds: ['868bis-003'], coordinates: ['Point(1 2)'], label: 'Cadouin Abbey' })]);
    expect(lines.map(line => line.ref)).toEqual(['868bis-003']);
  });

  it('names an item by its official name, footnote marks dropped and capitalised, only where it has no label', () => {
    const { lines } = siteComponentLines('868', [{ ...amiens, label: null }]);
    expect(lines[0].name).toBe('Cathédrale Notre-Dame');
  });

  it('makes one line of a reference two items carry, named for both, with no item of its own', () => {
    // 868-034: the Abbey of Saint-Gilles and its abbey church.
    const { lines } = siteComponentLines('868', [
      item({ item: 'Q334406', whcIds: ['868-034'], coordinates: ['Point(4.4318 43.6781)'], label: 'Abbey of Saint-Gilles' }),
      item({ item: 'Q60336270', whcIds: ['868-034'], coordinates: ['Point(4.4320 43.6783)'], label: 'Saint Giles Abbey' }),
    ]);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ ref: '868-034', name: 'Abbey of Saint-Gilles and Saint Giles Abbey', item: null });
    expect(lines[0].items).toEqual(['Q334406', 'Q60336270']);
    expect(wikidataLinesResolution(lines)).toEqual({
      items: [{ ref: '868-034', item: null }], points: 1, resolved: 0,
      ambiguous: [{ ref: '868-034', items: ['Q334406', 'Q60336270'] }], notBelieved: [],
    });
  });

  it('keys an item a designation marks as the site\'s, with no reference or code, by its item, which the line carries', () => {
    // Vézelay Abbey, a component of the site and a World Heritage site of its own.
    const { lines, unlined } = siteComponentLines('868', [
      perigueux,
      item({ item: 'Q217452', designated: true, coordinates: ['Point(3.7483 47.4661)'], label: 'Vézelay Abbey' }),
    ]);
    expect(lines.map(line => [line.ref, line.name, line.item])).toEqual([
      ['868-001', 'Périgueux Cathedral', 'Q1736213'],
      ['868-Q217452', 'Vézelay Abbey', 'Q217452'],
    ]);
    expect(unlined).toEqual([]);
  });

  it('makes no line of an item only part of the site, or of the site\'s own item', () => {
    const { lines, unlined } = siteComponentLines('868', [
      perigueux,
      item({ item: 'Q1483227', partOf: true, coordinates: ['Point(1.4 43.6)'], label: 'Via Tolosana' }),
      item({ item: 'Q2962473', whcIds: ['868'], label: 'Routes of Santiago de Compostela in France' }),
    ]);
    expect(lines.map(line => line.ref)).toEqual(['868-001']);
    expect(unlined).toEqual([{ item: 'Q1483227', name: 'Via Tolosana', why: 'part-of-only' }]);
  });

  it('makes no line of a component none of whose items has a coordinate on the Earth', () => {
    const { lines, unlined } = siteComponentLines('868', [
      item({ item: 'Q3', whcIds: ['868-058'], coordinates: ['<http://www.wikidata.org/entity/Q405> Point(1 1)'], label: 'On the Moon' }),
    ]);
    expect(lines).toEqual([]);
    expect(unlined).toEqual([{ item: 'Q3', name: 'On the Moon', why: 'no-coordinate' }]);
  });
});

describe("1567's components, by their inventory codes", () => {
  const tyneCot = [
    item({ item: 'Q2369533', codes: ['FL08'], designated: true, partOf: true, coordinates: ['Point(2.9997 50.8873)'], label: 'Tyne Cot Cemetery' }),
    item({ item: 'Q15991782', codes: ['FL08'], designated: true, partOf: true, coordinates: ['Point(3.0000 50.8870)'], label: 'Tyne Cot Memorial' }),
  ];

  it("makes a line of each code under the site's id, one line of the items a code names, standing at one of their points", () => {
    const { lines } = siteComponentLines('1567', [
      ...tyneCot,
      item({ item: 'Q472573', codes: ['FL06'], designated: true, partOf: true, coordinates: ['Point(2.9178 50.9214)'], label: 'Langemark German war cemetery' }),
    ]);
    expect(lines.map(line => [line.ref, line.name, line.item])).toEqual([
      ['1567-FL06', 'Langemark German war cemetery', 'Q472573'],
      ['1567-FL08', 'Tyne Cot Cemetery and Tyne Cot Memorial', null],
    ]);
    const fl08 = lines[1];
    expect([[2.9997, 50.8873], [3.0, 50.887]]).toContainEqual([fl08.lon, fl08.lat]);
  });

  it('lists three names of one code as a person lists them, in item order', () => {
    const { lines } = siteComponentLines('1567', [
      item({ item: 'Q2782982', codes: ['PC11'], designated: true, coordinates: ['Point(2.76 50.29)'], label: 'Arras Memorial' }),
      item({ item: 'Q2353463', codes: ['PC11'], designated: true, coordinates: ['Point(2.76 50.29)'], label: "Faubourg d'Amiens Cemetery" }),
      item({ item: 'Q2674251', codes: ['PC11'], designated: true, coordinates: ['Point(2.76 50.29)'], label: 'Arras Flying Services Memorial' }),
    ]);
    expect(lines[0].name).toBe("Faubourg d'Amiens Cemetery, Arras Flying Services Memorial and Arras Memorial");
  });

  it('leaves an item that names the site by P361 alone to a curator', () => {
    const { lines, unlined } = siteComponentLines('1567', [
      item({ item: 'Q21663422', partOf: true, coordinates: ['Point(4.4 49.1)'], label: 'Russian Orthodox Chapel of Saint-Hilaire-le-Grand' }),
    ]);
    expect(lines).toEqual([]);
    expect(unlined[0].why).toBe('part-of-only');
  });
});

describe('what a line is made of', () => {
  const at = ['Point(1.5 43.5)'];

  it('keeps only the references the schema takes, and leaves an item whose references it takes none of to a curator', () => {
    const { lines, unlined } = siteComponentLines('1567', [
      item({ item: 'Q10', whcIds: ['1567 017'], coordinates: at, label: 'A blank for the dash' }),
      item({ item: 'Q11', whcIds: ['1567-001-a'], coordinates: at, label: 'A dash too many' }),
      item({ item: 'Q12', codes: ['FL 08'], designated: true, coordinates: at, label: 'A blank in the code' }),
      item({ item: 'Q13', codes: ['1567-FL09'], designated: true, coordinates: at, label: 'The site number in the code' }),
      item({ item: 'Q14', codes: ['SO09-1'], designated: true, coordinates: at, label: 'A dash in the code' }),
      item({ item: 'Q15', codes: ['FL06'], designated: true, coordinates: at, label: 'Langemark' }),
    ]);
    // A blank for the dash is the List's grammar too: the line is read, not taken for one dropped.
    expect(lines.map(line => [line.ref, line.item])).toEqual([['1567-017', 'Q10'], ['1567-FL06', 'Q15'], ['1567-FL09', 'Q13']]);
    expect(unlined.map(one => [one.item, one.why])).toEqual([
      ['Q11', 'unfit-reference'], ['Q12', 'unfit-reference'], ['Q14', 'unfit-reference'],
    ]);
  });

  it('reads one item carrying a reference twice in another case as one item, not an ambiguous line', () => {
    const { lines } = siteComponentLines('868', [item({ item: 'Q20', whcIds: ['868-001a', '868-001A'], coordinates: at, label: 'Twice' })]);
    expect(lines.map(line => [line.ref, line.item, line.items])).toEqual([['868-001a', 'Q20', ['Q20']]]);
  });

  it("makes one line of an item stating its id under two inscriptions, under the site's own number", () => {
    const { lines } = siteComponentLines('868', [item({ item: 'Q21', whcIds: ['868bis-017', '868-017'], coordinates: at, label: 'Twice inscribed' })]);
    expect(lines.map(line => [line.ref, line.item])).toEqual([['868-017', 'Q21']]);
    const { lines: renumbered } = siteComponentLines('868', [item({ item: 'Q22', whcIds: ['868ter-020', '868bis-017'], coordinates: at })]);
    expect(renumbered.map(line => line.ref)).toEqual(['868bis-017']);
  });

  it('names an item by its English label, else its official name, else a label in another language', () => {
    const named = (over: Partial<SiteComponentItem>) =>
      siteComponentLines('868', [item({ item: 'Q30', whcIds: ['868-005'], coordinates: at, ...over })]).lines[0].name;
    expect(named({ label: 'Basilica of St. Severinus', officialNames: ['Basilique Saint-Seurin'], otherLabel: 'Basilika St. Severin' }))
      .toBe('Basilica of St. Severinus');
    expect(named({ officialNames: ['Basilique Saint-Seurin'], otherLabel: 'Basilika St. Severin' })).toBe('Basilique Saint-Seurin');
    expect(named({ otherLabel: 'Basilika St. Severin' })).toBe('Basilika St. Severin');
  });

  it('stands a line on a point on the globe only, never Null Island or a point out of range', () => {
    const { lines, unlined } = siteComponentLines('868', [
      item({ item: 'Q40', whcIds: ['868-010'], coordinates: ['Point(0 0)', 'Point(-0.5792 44.8378)'], label: 'Bordeaux' }),
      item({ item: 'Q41', whcIds: ['868-011'], coordinates: ['Point(0 0)', 'Point(200 95)'], label: 'Nowhere' }),
    ]);
    expect(lines.map(line => [line.ref, line.lon, line.lat])).toEqual([['868-010', -0.5792, 44.8378]]);
    expect(unlined).toEqual([{ item: 'Q41', name: 'Nowhere', why: 'no-coordinate' }]);
  });
});

describe('a read Wikidata does not answer', () => {
  it('answers null, and the site keeps the lines it holds: none is written, so none is withdrawn', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const door = vi.fn().mockRejectedValue(new Error('503 Service Unavailable'));
    const read = await readSiteComponentLines(door, [{ site: '868', items: ['Q2962473'] }], '[test]', () => false);
    expect(read).toBeNull();
    expect(linesToWrite({ from: 'wikidata', lines: read?.get('868') ?? null }, [])).toBeNull();
    // A site whose list is silent and read is a list of lines, the empty one included.
    expect(linesToWrite({ from: 'wikidata', lines: [] }, [])).toEqual([]);
    expect(linesToWrite({ from: 'list' }, [])).toEqual([]);
  });

  it('throws a cancelled run on, as the person asked', async () => {
    const door = vi.fn().mockRejectedValue(new Error('Sync cancelled'));
    await expect(readSiteComponentLines(door, [{ site: '868', items: ['Q2962473'] }], '[test]', () => true))
      .rejects.toThrow('Sync cancelled');
  });

  it('logs an item that makes no line by its name, or by its item where it has none', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const entity = (q: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${q}` });
    const flag = { type: 'literal', value: 'true' };
    const door = vi.fn().mockResolvedValue([
      { item: entity('Q1483227'), itemLabel: { type: 'literal', value: 'Via Tolosana' }, partOf: flag },
      { item: entity('Q56489317'), itemLabel: { type: 'literal', value: 'Q56489317' }, partOf: flag },
    ]);
    await readSiteComponentLines(door, [{ site: '868', items: ['Q2962473'] }], '[test]', () => false);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Via Tolosana (Q1483227, part-of-only), Q56489317 (part-of-only)'));
  });

  it('writes nothing of a site it gives fewer than two lines, which keeps the lines it holds', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const door = vi.fn().mockResolvedValue([{
      item: { type: 'uri', value: 'http://www.wikidata.org/entity/Q1736213' }, whc: { type: 'literal', value: '868-001' },
      coord: { type: 'literal', value: 'Point(0.7228 45.1836)' }, english: { type: 'literal', value: 'Périgueux Cathedral' },
    }]);
    const read = await readSiteComponentLines(door, [{ site: '868', items: ['Q2962473'] }], '[test]', () => false);
    expect(read?.has('868')).toBe(false);
    expect(linesToWrite({ from: 'wikidata', lines: read?.get('868') ?? null }, [])).toBeNull();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('single-line'));
  });

  it('asks nothing of a site with no item of its own, which keeps its lines', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const door = vi.fn();
    const read = await readSiteComponentLines(door, [{ site: '1567', items: [] }], '[test]', () => false);
    expect(door).not.toHaveBeenCalled();
    expect(read?.has('1567')).toBe(false);
  });
  it('asks nothing of a site whose id is not a List id, which never enters the question', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const door = vi.fn();
    const read = await readSiteComponentLines(door, [{ site: '868") } #', items: ['Q2962473'] }], '[test]', () => false);
    expect(door).not.toHaveBeenCalled();
    expect(read?.size).toBe(0);
  });
});

describe("what a site's mark says its lines are (#3078)", () => {
  it("says Wikidata's where the run read a silent site's components, and the List's where the List gives them", () => {
    expect(componentsFromOf(true, true, false)).toBe('wikidata');
    expect(componentsFromOf(false, false, true)).toBe('list');
  });

  it('says again what the stored mark says where the run read nothing of a silent site', () => {
    expect(componentsFromOf(true, false, true)).toBe('wikidata');
    expect(componentsFromOf(true, false, false)).toBe('list');
  });
});
