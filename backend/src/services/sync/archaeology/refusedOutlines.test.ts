import { describe, expect, it, vi } from 'vitest';
import { why } from '@tyr/shared/admission';
import type { OsmObject } from '../osm/types.js';
import type { FilteredEntity } from '../syncContract.js';
import { refusedOutlinesOf, writeRefusedOutlines } from './refusedOutlines.js';
import type { JudgedSite } from './sites.js';

/**
 * Which refused sites carry an outline to their record (ADR-0236): every one
 * the site door judged, with the area `siteExtent` chooses among its objects
 * and the door and time that area was read through. Shaped on the Temple of
 * Peace in Rome (relation 1841167), refused below the world bars, and the
 * Minar of Firuzabad, refused by the surroundings tier as part of a whole.
 */

const RUN_READ_AT = '2026-12-03T09:00:00.000Z';
const LAYER_AT = '2026-12-01T00:00:00.000Z';

const area = (ref: string, tags: Record<string, string>, wkt: string, source?: OsmObject['source']): OsmObject => ({
  ref, kind: ref.startsWith('way/') ? 'way' : 'relation', tags, geometryType: 'POLYGON', wkt, ...(source ? { source } : {}),
});

const TEMPLE_AREA = 'POLYGON((12.4868 41.892, 12.4876 41.892, 12.4876 41.8928, 12.4868 41.8928, 12.4868 41.892))';
const MINAR_AREA = 'POLYGON((52.53 28.86, 52.531 28.86, 52.531 28.861, 52.53 28.861, 52.53 28.86))';

const judged = (objects: OsmObject[], at: JudgedSite['at'] = null): JudgedSite => ({
  verdict: { pass: false, out: true }, objects, at, judge: () => ({ pass: false, out: true }),
});
const refusal = (externalId: string): FilteredEntity => ({ externalId, name: externalId, why: why('below-world-bars', {}) });

describe('refusedOutlinesOf (ADR-0236)', () => {
  const world = new Map<string, JudgedSite>([
    ['Q1', judged([area('relation/1841167', { historic: 'archaeological_site' }, TEMPLE_AREA, { door: 'local', asOf: LAYER_AT })])],
    ['Q3', judged([{ ref: 'node/7', kind: 'node', tags: { historic: 'ruins' }, geometryType: 'POINT', wkt: 'POINT(1 1)' }])],
  ]);
  const surroundings = new Map<string, JudgedSite>([
    ['Q2', judged([area('way/1370292258', { historic: 'ruins' }, MINAR_AREA)])],
  ]);

  it('names the area each judged refusal was read with, through either door, and none where the map draws none', () => {
    expect(refusedOutlinesOf([refusal('Q1'), refusal('Q2'), refusal('Q3')], [world, surroundings], RUN_READ_AT)).toEqual([
      // The layer's object names its own door and time.
      { qid: 'Q1', extent: { ref: 'relation/1841167', wkt: TEMPLE_AREA, tags: { historic: 'archaeological_site' } }, door: 'local', readAt: LAYER_AT },
      // An object that names none was read at the run's time, through the run's door.
      { qid: 'Q2', extent: { ref: 'way/1370292258', wkt: MINAR_AREA, tags: { historic: 'ruins' } }, readAt: RUN_READ_AT },
      // A ruin mapped as a point draws no area.
      { qid: 'Q3', extent: null, readAt: RUN_READ_AT },
    ]);
  });

  it('takes the ruin at the point of the site before a larger one far away, as an admitted site does (ADR-0352)', () => {
    const far = 'POLYGON((12.6 41.8,12.7 41.8,12.7 41.9,12.6 41.9,12.6 41.8))';
    const world = new Map([['Q1', judged(
      [area('way/2', { historic: 'ruins' }, far), area('relation/1841167', { historic: 'ruins' }, TEMPLE_AREA)], { lat: 41.8925, lon: 12.487 },
    )]]);
    expect(refusedOutlinesOf([refusal('Q1')], [world], RUN_READ_AT)[0].extent?.ref).toBe('relation/1841167');
  });

  it('names no refusal the site door never judged, and each refusal once', () => {
    // A museum the museum door refused, never put to the site rule; a site refused twice, by the world and by the cut.
    expect(refusedOutlinesOf([refusal('Q9'), refusal('Q1'), refusal('Q1')], [world, undefined], RUN_READ_AT).map((o) => o.qid))
      .toEqual(['Q1']);
  });
});

describe('writeRefusedOutlines (ADR-0236)', () => {
  it('hands on a place as soon as the statement that changed its outline commits, though a later one throws', async () => {
    // The temple's area is written in one statement, which commits; taking the
    // other outlines away then fails, as a dropped connection would.
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [{ place: 13762, changed: true, held: true }] })
      .mockRejectedValueOnce(new Error('connection terminated'));
    const placed: number[] = [];
    const temple = {
      qid: 'Q1', extent: { ref: 'relation/1841167', wkt: TEMPLE_AREA, tags: {} }, readAt: LAYER_AT, door: 'local' as const,
    };

    await expect(writeRefusedOutlines({ query } as never, [temple], {
      door: 'local', admitted: [], onChanged: (place) => placed.push(place),
    })).rejects.toThrow('connection terminated');
    expect(query).toHaveBeenCalledTimes(2);
    expect(placed).toEqual([13762]);
  });
});
