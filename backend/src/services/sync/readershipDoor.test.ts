import { describe, expect, it, vi } from 'vitest';

/** Dalí's *Christ of Saint John of the Cross* at Kelvingrove, under the line and read 188,706 times a year (#3050), under a fixture id. */
const { CHRIST_OF_ST_JOHN } = vi.hoisted(() => ({ CHRIST_OF_ST_JOHN: 'Q9305001' }));

// The source's gate is off, as a build from an empty database runs every
// source; a statement asking it would be answered so.
const query = vi.hoisted(() => vi.fn(async (sql: string) => (
  sql.includes('requires_curation') ? { rows: [{ requires_curation: false }] } : { rows: [] }
)));
vi.mock('../../db/index.js', () => ({ pool: { query } }));
vi.mock('../dumps/readership/workReadership.js', () => ({
  readershipYear: vi.fn(async () => ({ dumpDate: '2026-11-01' })),
  readWorks: vi.fn(async () => ({
    views: new Map<string, number>([['Q1', 400_000], ['Q2', 300_000], ['Q3', 200_000], ['Q4', 100_000], [CHRIST_OF_ST_JOHN, 188_706]]),
    counted: new Map(),
  })),
  burstsAmong: vi.fn(async () => new Set<string>()),
  readAtLeast: vi.fn(),
}));
const { shownAt } = vi.hoisted(() => ({ shownAt: new Map<string, Array<{ name: string; items: string[] }>>() }));
vi.mock('./shownElsewhere.js', () => ({ worksShownAt: vi.fn(async () => shownAt) }));

import {
  doorArrival, doorOf, doorWhy, openedAt, percentile, readershipDoorFor, shownAlready,
} from './readershipDoor.js';
import { ART_MUSEUM_DOOR } from './museum/tier1.js';

/**
 * ADR-0056's door, on the world tier drawn small: four works at the line of
 * 22 read 100, 200, 300 and 400 thousand times a year, so the bar (the median)
 * is 250,000 and the exit (the 35th percentile) 205,000.
 */
const tier = [
  { qid: 'Q1', sitelinks: 40 },
  { qid: 'Q2', sitelinks: 30 },
  { qid: 'Q3', sitelinks: 25 },
  { qid: 'Q4', sitelinks: 22 },
];
const tierViews: Array<[string, number]> = [['Q1', 400_000], ['Q2', 300_000], ['Q3', 200_000], ['Q4', 100_000]];
const VEILED_CHRIST = 'Q3697674';

describe('percentile', () => {
  it('interpolates between ranks, and has nothing to say of an empty tier', () => {
    expect(percentile([100, 200, 300, 400], 0.5)).toBe(250);
    expect(percentile([100, 200, 300, 400], 0.35)).toBeCloseTo(205);
    expect(percentile([], 0.5)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('the readership door (ADR-0056)', () => {
  it('opens for a work below the line read at the tier median or over, and not for one under it', () => {
    const views = new Map([...tierViews, [VEILED_CHRIST, 276_677], ['Q5', 240_000]]);
    const works = [...tier, { qid: VEILED_CHRIST, sitelinks: 18 }, { qid: 'Q5', sitelinks: 15 }];
    const door = doorOf(works, views, 22, new Set(), new Set());
    expect(door.bar).toBe(250_000);
    expect([...door.opened]).toEqual([[VEILED_CHRIST, 276_677]]);
  });

  it("reads a source's own percentiles: Art Museums' 12th and 8th open what the median does not (ADR-0162)", () => {
    const views = new Map([...tierViews, ['Q5', 140_000], ['Q6', 130_000], ['Q7', 130_000]]);
    const works = [...tier, { qid: 'Q5', sitelinks: 15 }, { qid: 'Q6', sitelinks: 15 }, { qid: 'Q7', sitelinks: 15 }];
    expect(doorOf(works, views, 22, new Set(), new Set()).opened.size).toBe(0);
    const door = doorOf(works, views, 22, new Set(['Q6']), new Set(), ART_MUSEUM_DOOR);
    expect(door.bar).toBe(136_000);
    expect(door.exit).toBe(124_000);
    // Q5 clears the bar; Q6 is Iconic now and holds at the exit; Q7 is new and under the bar.
    expect([...door.opened.keys()]).toEqual(['Q5', 'Q6']);
  });

  it('keeps a work Iconic now down to the exit, and lets it go below', () => {
    const works = [...tier, { qid: 'Q5', sitelinks: 15 }, { qid: 'Q6', sitelinks: 15 }];
    const views = new Map([...tierViews, ['Q5', 210_000], ['Q6', 200_000]]);
    const door = doorOf(works, views, 22, new Set(['Q5', 'Q6']), new Set());
    expect([...door.opened.keys()]).toEqual(['Q5']);
  });

  it('says a work Iconic now and shown elsewhere was read enough, though it opens nothing (#3887)', () => {
    const views = new Map([...tierViews, ['Q5', 210_000], ['Q6', 210_000]]);
    const door = doorOf([...tier, { qid: 'Q5', sitelinks: 15 }, { qid: 'Q6', sitelinks: 15 }], views, 22, new Set(['Q5']), new Set(['Q5', 'Q6']));
    expect(door.opened.size).toBe(0);
    expect([...door.readEnough]).toEqual(['Q5']);
  });

  it('opens nothing for a work another kind already shows a reader', () => {
    const views = new Map([...tierViews, [VEILED_CHRIST, 276_677]]);
    const door = doorOf([...tier, { qid: VEILED_CHRIST, sitelinks: 18 }], views, 22, new Set(), new Set([VEILED_CHRIST]));
    expect(door.opened.size).toBe(0);
  });

  it('reads the bar over the tier works that were read, so an unread one does not lower it', () => {
    const views = new Map([...tierViews, ['Q5', 240_000]]);
    const door = doorOf([...tier, { qid: 'Q0', sitelinks: 50 }, { qid: 'Q5', sitelinks: 15 }], views, 22, new Set(), new Set());
    expect(door.bar).toBe(250_000);
    expect(door.opened.size).toBe(0);
  });

  it('names the work and its year, and the burst where there is one', () => {
    const veiled = { qid: 'Q100001', label: 'Veiled Christ' };
    expect(doorWhy(veiled, { views: 276_677, burst: false }))
      .toEqual({ code: 'held-work', evidence: { item: 'Q100001', label: 'Veiled Christ', views: 276_677, burst: false } });
    expect(doorWhy(veiled, { views: 276_677, burst: true }).evidence.burst).toBe(true);
  });

  it("holds no bar in the evidence: a source's own bar is the run's, never the tier's median (ADR-0162)", () => {
    const why = doorWhy({ qid: 'Q100002', label: 'Young Hare' }, { views: 127_000, burst: false });
    expect(Object.keys(why.evidence).sort()).toEqual(['burst', 'item', 'label', 'views']);
  });
});

describe('a work another kind shows already (ADR-0056 decision 2, #3887)', () => {
  const [VERSAILLES, UFFIZI, PITTI] = ['Q2946', 'Q51252', 'Q29286'];
  const versailles = { name: 'Palace of Versailles', items: [VERSAILLES, 'node/77'] };
  const uffizi = { name: 'Uffizi Gallery', items: [UFFIZI] };

  it('stays open at the place that shows it: Versailles offered as a famous person\'s place', async () => {
    shownAt.set(CHRIST_OF_ST_JOHN, [versailles]);
    const open = readershipDoorFor(2, 22, '[Museum Sync]', ART_MUSEUM_DOOR);
    const door = await open([...tier, { qid: CHRIST_OF_ST_JOHN, sitelinks: 20, venues: [VERSAILLES, PITTI] }]);
    shownAt.clear();
    expect(openedAt(door, CHRIST_OF_ST_JOHN, VERSAILLES)).toBe(true);
    // The place that shows it, and no second one.
    expect(openedAt(door, CHRIST_OF_ST_JOHN, PITTI)).toBe(false);
  });

  it('is shut where any place that shows it is none of its venues: the Uffizi\'s works bring in no other museum', () => {
    const places = new Map([['Q1', [uffizi]], ['Q2', [uffizi, versailles]], ['Q3', [uffizi, versailles]]]);
    const { shut, onlyAt } = shownAlready([
      { qid: 'Q1', sitelinks: 20, venues: [PITTI] },
      { qid: 'Q2', sitelinks: 20, venues: [VERSAILLES] },
      { qid: 'Q3', sitelinks: 20, venues: [VERSAILLES, UFFIZI] },
      { qid: 'Q4', sitelinks: 20, venues: [PITTI] },
    ], places);
    expect([...shut]).toEqual(['Q1', 'Q2']);
    expect([...onlyAt]).toEqual([['Q3', new Set([UFFIZI, VERSAILLES])]]);
  });

  it('is shut for a run that names no venues, as Archaeology\'s (ADR-0103)', async () => {
    shownAt.set(CHRIST_OF_ST_JOHN, [versailles]);
    const open = readershipDoorFor(5, 22, '[Archaeology Sync]', ART_MUSEUM_DOOR);
    const door = await open([...tier, { qid: CHRIST_OF_ST_JOHN, sitelinks: 20 }]);
    shownAt.clear();
    expect(door!.opened.size).toBe(0);
  });
});

describe('the door a run passes its pipeline (ADR-0258)', () => {
  it("reads the year whatever the source's gate says, and never asks the gate", async () => {
    const open = readershipDoorFor(2, 22, '[Museum Sync]', ART_MUSEUM_DOOR);
    expect(typeof open).toBe('function');
    const door = await open([...tier, { qid: CHRIST_OF_ST_JOHN, sitelinks: 20 }]);
    expect([...door!.opened]).toEqual([[CHRIST_OF_ST_JOHN, { views: 188_706, burst: false }]]);
    expect(query).not.toHaveBeenCalledWith(expect.stringContaining('requires_curation'), expect.anything());
  });

  it('holds what it alone admits for a person, with the work and its reading', () => {
    expect(doorArrival({ qid: CHRIST_OF_ST_JOHN, label: 'Christ of Saint John of the Cross' }, { views: 188_706, burst: false }))
      .toEqual({
        admissionWhy: { code: 'held-work', evidence: { item: CHRIST_OF_ST_JOHN, label: 'Christ of Saint John of the Cross', views: 188_706, burst: false } },
        arrivesHeld: true,
      });
  });
});
