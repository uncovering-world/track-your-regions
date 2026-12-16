/**
 * Skyscrapers' world tier (ADR-0175, #1857): the rule, then the three bars
 * read off the kind's own pool, at the shared levels.
 */

import { why } from '@tyr/shared/admission';
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../dumps/readership/workReadership.js', () => ({ readershipYear: vi.fn(), readWorks: vi.fn() }));
vi.mock('../../dumps/wikivoyage/usageTables.js', () => ({ latestUsage: vi.fn(), usedByAGuide: vi.fn() }));

import type { PoolEntity } from '../publicArt/queries.js';
import type { KindShare } from '../places/gather.js';
import type { SparqlFn } from '../wikidataQueries.js';
import { emptyContainment } from '../places/containment.js';
import { classifySkyscrapers, type SkyscraperTrees } from './kind.js';

describe('classifySkyscrapers', () => {
  const SKYSCRAPER = 'Q11303';
  const TV_TOWER = 'Q11166728';
  const none = new Set<string>();
  const trees: SkyscraperTrees = {
    place: new Set([SKYSCRAPER]),
    types: {},
    kills: { proposed: none, underConstruction: none },
    others: { observationTower: none, televisionTower: new Set([TV_TOWER]), worship: none },
    noClass: {}, shared: {}, named: {},
  };
  const entity = (qid: string, label: string, sitelinks: number): PoolEntity => ({
    qid, label, description: null, lat: 41, lon: 12, onEarth: true, imageUrl: null, itemPictures: [],
    sitelinks, articleUrl: null, website: null,
  });
  // 51 skyscrapers the rule passes: the bars are the second highest editions and readers, the sixth highest readers.
  const BURJ = entity('Q12495', 'Burj Khalifa', 98);
  const WIDE = entity('Q9000003', 'An unguided skyscraper read widely', 19);
  const GUIDED = entity('Q9000004', 'A skyscraper a guide names', 15);
  const LITTLE = entity('Q9000005', 'An unguided skyscraper read little', 20);
  const TAIL = Array.from({ length: 47 }, (_, i) => entity(`Q9100${100 + i}`, "A skyscraper in the pool's tail", 3));
  const PEARL = entity('Q223207', 'Oriental Pearl Tower', 40);
  const rows: [PoolEntity, string[]][] = [
    [BURJ, [SKYSCRAPER]], [WIDE, [SKYSCRAPER]], [GUIDED, [SKYSCRAPER]], [LITTLE, [SKYSCRAPER]], [PEARL, [SKYSCRAPER, TV_TOWER]],
    ...TAIL.map((e): [PoolEntity, string[]] => [e, [SKYSCRAPER]]),
  ];
  const share: KindShare<SkyscraperTrees> = {
    trees,
    pool: new Map(rows.map(([e]) => [e.qid, e])),
    byId: new Set(),
    facts: new Map(rows.map(([e, classes]) => [e.qid, { classes }])) as never,
    containers: emptyContainment(),
    subjects: new Map(),
    entered: new Set(),
    enteredOnly: new Set(),
    enteredBy: new Map(),
    admissionPool: new Set(rows.map(([e]) => e.qid)),
  };
  const sparql: SparqlFn = () => Promise.reject(new Error('no question reaches Wikidata here'));

  it('admits on editions, on readers or on a guide\'s mark, and leaves a TV tower to Towers', async () => {
    const result = await classifySkyscrapers(share, new Set(), sparql, {
      readers: new Map([
        ['Q12495', 4_120_000], ['Q9000003', 36_088], ['Q9000004', 7_423], ['Q9000005', 2_000], ['Q223207', 90_000],
        ...TAIL.map((e): [string, number] => [e.qid, 1_000]),
      ]),
      guided: new Set(['Q12495', 'Q9000004']),
      atlas: new Set(),
    });
    // Bars: 20 editions (the second highest), 36,088 readers, 1,000 for a marked skyscraper.
    expect(result.items.map((item) => [item.qid, item.type])).toEqual([
      ['Q12495', 'skyscraper'], ['Q9000005', 'skyscraper'], ['Q9000003', 'skyscraper'], ['Q9000004', 'skyscraper'],
    ]);
    expect(result.filtered).toEqual([
      { externalId: 'Q223207', name: 'Oriental Pearl Tower', why: why('not-this-kind', { class: 'Q11166728', label: 'television tower' }) },
    ]);
  });
});
