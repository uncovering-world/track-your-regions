/**
 * A sight that stands in several places against the gold (#3908), on a bronze cast for four cities and a catalogue
 * written by hand: which casts are paired, and what is told of the ones that are not.
 */
import { describe, expect, it } from 'vitest';
import { readShown } from '../../../scripts/goldStandardWhole.js';
import type { PublicGet } from '../publicReads.js';
import type { GoldSubject } from '../validate.js';
import { compareWhole, goldPartsOf, renderWhole, type HeldPart } from './whole.js';

type Statements = Record<string, unknown>;
const subject = (key: string, sort: 'place' | 'work', statements: Statements, wikidata?: string): [string, GoldSubject] => {
  const [city, slug] = key.split('/') as [string, string];
  return [key, { key, city, slug, file: `${key}.yaml`, data: { subject: sort, expectation: null, ids: wikidata ? { wikidata } : {}, statements } } as unknown as GoldSubject];
};
const copyOf = { value: 'bronze', role: 'copy' };

const SUBJECTS = new Map<string, GoldSubject>([
  subject('world/bronze', 'place', { name: 'The Bronze', shape: 'none' }, 'Q1'),
  subject('world/bronze-calais', 'place', { name: 'The Bronze (Calais)', part_of: copyOf, location: { lat: 50.952, lon: 1.853 }, stood: { from: '1895' } }, 'Q2'),
  subject('world/bronze-london', 'place', { name: 'The Bronze (London)', part_of: copyOf, location: { lat: 51.497, lon: -0.125 } }),
  subject('world/bronze-sold', 'place', { name: 'The Bronze (sold)', part_of: copyOf, stood: { from: '1920', until: '1950' } }),
  subject('world/museum', 'place', { name: 'The Museum', location: { lat: 48.855, lon: 2.316 } }, 'Q3'),
  subject('world/bronze-museum', 'work', { name: 'The Bronze', copy_of: 'bronze', held_at: 'museum' }),
  // the city's own file names the whole by its folder
  subject('kyoto/bronze-kyoto', 'place', { name: 'The Bronze (Kyoto)', part_of: { value: 'world/bronze', role: 'copy' }, location: { lat: 34.99, lon: 135.773 } }),
  subject('world/other', 'place', { name: 'Another sight', location: { lat: 51.497, lon: -0.125 } }),
]);
const WHOLE = SUBJECTS.get('world/bronze')!;
const held = (placeId: number, over: Partial<HeldPart>): HeldPart => ({ placeId, workId: null, name: `Place ${placeId}`, items: [], point: null, ...over });
const compared = (parts: HeldPart[]) => compareWhole(WHOLE, goldPartsOf(WHOLE, SUBJECTS), parts, { id: 1, name: 'The Bronze', waiting: false });
const keys = (parts: { gold: GoldSubject }[]): string[] => parts.map((part) => part.gold.key);

describe('the places of a whole in the gold', () => {
  it('are its parts and the museums\' casts of it, in every folder, and nothing else', () => {
    expect(keys(goldPartsOf(WHOLE, SUBJECTS))).toEqual([
      'world/bronze-calais', 'world/bronze-london', 'world/bronze-sold', 'world/bronze-museum', 'kyoto/bronze-kyoto']);
  });

  it('take a museum\'s point and item for the cast it holds', () => {
    expect(goldPartsOf(WHOLE, SUBJECTS).find((part) => part.gold.key === 'world/bronze-museum'))
      .toMatchObject({ items: ['Q3'], point: { lat: 48.855, lon: 2.316 }, gone: false });
  });

  it('take the museum that shows a lent cast today, not the one it left, whichever is written first', () => {
    const lent = subject('world/bronze-lent', 'work', { name: 'The Bronze', copy_of: 'bronze', held_at: [{ value: 'owner', until: '2023' }, { value: 'museum', from: '2023-11-03' }] });
    const owner = subject('world/owner', 'place', { name: 'The Owner', location: { lat: 35.137, lon: 136.934 } }, 'Q4');
    expect(goldPartsOf(WHOLE, new Map([...SUBJECTS, owner, lent])).find((part) => part.gold.key === 'world/bronze-lent'))
      .toMatchObject({ items: ['Q3'], point: { lat: 48.855, lon: 2.316 } });
  });

  it('have a cast gone once it has left every museum it was at', () => {
    const left = subject('world/bronze-left', 'work', { name: 'The Bronze', copy_of: 'bronze', held_at: { value: 'museum', until: '2023' } });
    expect(goldPartsOf(WHOLE, new Map([...SUBJECTS, left])).find((part) => part.gold.key === 'world/bronze-left'))
      .toMatchObject({ items: ['Q3'], gone: true });
  });

  it('leave out a cast whose tie to the sight is withdrawn', () => {
    const other = subject('world/bronze-other', 'work', { name: 'A bronze', copy_of: { ...copyOf, withdrawn: true }, held_at: 'museum' });
    expect(keys(goldPartsOf(WHOLE, new Map([...SUBJECTS, other])))).not.toContain('world/bronze-other');
  });
});

describe('a sight against the gold', () => {
  it('pairs a cast by its item, by the ground where it has none, and a museum\'s work by the museum', () => {
    const report = compared([
      held(10, { items: ['Q2'], point: { lat: 50.952, lon: 1.853 } }),
      held(11, { point: { lat: 51.4971, lon: -0.125 } }),
      held(12, { workId: 7, items: ['Q3'] }),
    ]);
    expect(report.placed.map((entry) => [entry.gold.gold.key, entry.held.placeId]))
      .toEqual([['world/bronze-calais', 10], ['world/bronze-museum', 12], ['world/bronze-london', 11]]);
    expect(keys(report.lacking)).toEqual(['world/bronze-sold', 'kyoto/bronze-kyoto']);
    expect(report.beyond).toEqual([]);
  });

  it('does not pair by an item two casts carry: the ground decides', () => {
    const report = compared([held(10, { items: ['Q2'] }), held(11, { items: ['Q2'], point: { lat: 50.952, lon: 1.853 } })]);
    expect(report.placed.map((entry) => entry.held.placeId)).toEqual([11]);
    expect(report.beyond.map((entry) => entry.held.placeId)).toEqual([10]);
  });

  it('tells a cast drawn off its spot, one beyond the gold with the nearest lacking, and one that is gone', () => {
    const calais = held(10, { items: ['Q2'], point: { lat: 50.96, lon: 1.853 } });
    const stray = held(11, { point: { lat: 51.51, lon: -0.125 } });
    const text = renderWhole(compared([calais, stray]), new Map([[calais, { name: 'Calais', belongsTo: ['The Bronze'] }], [stray, { name: 'London', belongsTo: [] }]]));
    expect(text).toContain('## Shown off its spot: 1');
    expect(text).toContain('| world/bronze-calais | 890 m | Calais | The Bronze |');
    expect(text).toContain('| 11 | London | no sight named | world/bronze-london, 1.4 km |');
    expect(text).toContain('## Lacking: 3');
    expect(text).toMatch(/## Not shown, and no longer there: 1\n[^#]*world\/bronze-sold/);
  });

  it('counts a cast with no point on one side apart from those that stand where they should', () => {
    const text = renderWhole(compared([held(10, { items: ['Q2'] })]), new Map());
    expect(text).toContain('## Shown where it stands: 0');
    expect(text).toMatch(/## Shown, and its spot not checked: one side has no point: 1\n[^#]*world\/bronze-calais/);
  });

  it('counts a cast the site still shows and the gold has gone apart from those that stand where they should', () => {
    const gone = subject('world/bronze-moved', 'place', { name: 'The Bronze (moved)', part_of: copyOf, location: { lat: 10, lon: 10 }, stood: { from: '1920', until: '1950' } }, 'Q5');
    const report = compareWhole(WHOLE, goldPartsOf(WHOLE, new Map([...SUBJECTS, gone])), [held(10, { items: ['Q5'], point: { lat: 10, lon: 10 } })], null);
    const text = renderWhole(report, new Map());
    expect(text).toContain('## Shown where it stands: 0');
    expect(text).toMatch(/## Shown, and no longer there: 1\n[^#]*world\/bronze-moved/);
  });
});

describe('a cast that is gone', () => {
  const left = subject('world/bronze-left', 'work', { name: 'The Bronze', copy_of: 'bronze', held_at: { value: 'old-museum', until: '2023' } });
  const old = subject('world/old-museum', 'place', { name: 'The Old Museum', location: { lat: 48.9, lon: 2.4 } }, 'Q6');
  const before = subject('world/bronze-before', 'place', { name: 'The Bronze (before)', part_of: copyOf, location: { lat: 50.952, lon: 1.853 }, stood: { from: '1920', until: '1950' } });
  const against = (parts: HeldPart[], ...more: [string, GoldSubject][]) => compareWhole(WHOLE, goldPartsOf(WHOLE, new Map([...more, ...SUBJECTS])), parts, null);

  it('is told by the museum it left where the site still shows it there', () => {
    const text = renderWhole(against([held(14, { workId: 7, items: ['Q6'] })], left, old), new Map());
    expect(text).toMatch(/## Shown, and no longer there: 1\n[^#]*world\/bronze-left/);
    expect(text).toContain('## Shown, and in no gold file: 0');
  });

  it('takes no place from one that stands beside it, and is not offered as the nearest the site lacks', () => {
    const near = against([held(10, { point: { lat: 50.952, lon: 1.853 } })], before);
    expect(keys(near.placed.map((entry) => entry.gold))).toEqual(['world/bronze-calais']);
    const calais = held(10, { items: ['Q2'], point: { lat: 50.952, lon: 1.853 } });
    const far = against([calais, held(11, { point: { lat: 50.96, lon: 1.853 } })], before);
    expect(far.beyond[0]?.nearest?.gold.gold.key).not.toBe('world/bronze-before');
  });
});

describe('how the map names a dot of the sight', () => {
  const told = (casts: boolean): string => renderWhole(compared([]), new Map(), casts);

  it('leads with the work for a cast, and with the place for a part', () => {
    expect(told(true)).toContain('a dot says the work\'s name');
    expect(told(false)).toContain('a dot says the place\'s own name');
  });
});

describe('a sight that waits for a curator', () => {
  it('is told to be held and not shown, its places with no card', () => {
    const calais = held(10, { items: ['Q2'], point: { lat: 50.952, lon: 1.853 } });
    const text = renderWhole(compareWhole(WHOLE, goldPartsOf(WHOLE, SUBJECTS), [calais], { id: 1, name: 'The Bronze', waiting: true }), new Map());
    expect(text).toContain('waits for a curator: no visitor is shown it');
    expect(text).not.toContain('On the map');
    expect(text).toContain('## Held where it stands: 1');
    expect(text).toContain('| world/bronze-calais | 0 m | no card |');
  });
});

describe('what a visitor is shown', () => {
  it('is the card\'s name and its whole, and on a museum\'s card the work\'s row; a place with no card is left out', async () => {
    const answers: Record<string, unknown> = {
      '/experiences/10': { name: 'Calais', part_of: { name: 'The Bronze' } },
      '/experiences/12': { name: 'The Museum', part_of: null },
      '/experiences/12/treasures': { treasures: [{ id: 8, name: 'A vase' }, { id: 7, name: 'The Bronze', other_casts: { work: { name: 'The Bronze' } } }] },
    };
    const get = (async (path: string) => answers[path] ?? null) as PublicGet;
    const parts = [held(10, {}), held(12, { workId: 7 }), held(13, {})];
    expect([...(await readShown(get, parts)).values()])
      .toEqual([{ name: 'Calais', belongsTo: ['The Bronze'] }, { name: 'The Bronze, at The Museum', belongsTo: ['The Bronze'] }]);
  });
});
