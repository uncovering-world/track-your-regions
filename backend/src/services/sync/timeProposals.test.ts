import { describe, expect, it, vi } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn(), connect: vi.fn() }, rollbackQuietly: vi.fn() }));

import { proposalsOf, type HoursRow } from './timeProposals.js';
import { timeProposalsSentence } from './runLog.js';

const TODAY = { year: 2026, month: 11, day: 30 };
const LAYER = '2026-11-28T00:00:00.000Z';

const pergamon: HoursRow = {
  experience_id: 14539, osm_type: 'W', osm_id: '313659704', opening_hours: 'off "Wegen Sanierung geschlossen"',
  name: 'Pergamonmuseum', description: null,
};

describe('proposalsOf (#2649)', () => {
  it("proposes the Pergamon Museum's closure with no end, with the object, its value and the layer's date", () => {
    expect(proposalsOf([pergamon], TODAY, LAYER)).toEqual([{
      experienceId: 14539, what: 'closure', from: null, until: null, seasonFromMonth: null, seasonUntilMonth: null,
      osmRef: 'way/313659704', openingHours: 'off "Wegen Sanierung geschlossen"', osmName: 'Pergamonmuseum',
      osmDescription: 'Wegen Sanierung geschlossen', layerAsOf: LAYER,
      fingerprint: 'way/313659704:off "Wegen Sanierung geschlossen"',
    }]);
  });

  it('proposes Verla\'s season, and keeps the object\'s own description over the comment', () => {
    const verla: HoursRow = {
      experience_id: 1, osm_type: 'R', osm_id: '42', opening_hours: 'May 01-Sep 30: Tu-Su 10:00-17:00; Oct-Apr: off',
      name: null, description: 'Mill museum',
    };
    const [season] = proposalsOf([verla], TODAY, LAYER);
    expect(season).toMatchObject({ what: 'season', seasonFromMonth: 5, seasonUntilMonth: 9, osmRef: 'relation/42', osmDescription: 'Mill museum' });
  });

  it('proposes nothing from a timetable', () => {
    expect(proposalsOf([{ ...pergamon, opening_hours: 'Tu-Su 10:00-18:00' }], TODAY, LAYER)).toEqual([]);
  });
});

describe('timeProposalsSentence (#2649)', () => {
  it('says on the run\'s row what it proposed and took back, so a queue count traces to a run', () => {
    expect(timeProposalsSentence({ objects: 12, proposed: 5, withdrawn: 1 }))
      .toBe('. Closures and seasons: 5 proposed to a curator, 1 taken back, from 12 OpenStreetMap objects with opening hours');
    expect(timeProposalsSentence({ objects: 12, proposed: 5, withdrawn: 0 }, true)).toContain('5 read');
    expect(timeProposalsSentence(undefined)).toBe('');
    expect(timeProposalsSentence({ objects: 0, proposed: 0, withdrawn: 0, failed: true })).toContain('not proposed');
  });
});
