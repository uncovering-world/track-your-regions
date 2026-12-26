import { describe, expect, it } from 'vitest';
import type { Reading } from '../../db/shownReading.js';
import { acceptedOnRun, type RunReading } from './acceptedOnRun.js';

/**
 * Which readings of a run are accepted (ADR-0287), field by field: the cases
 * the database specs (`acceptedReadings.db.test.ts`, `shownValues.db.test.ts`) do
 * not reach. Cologne Cathedral as Places of worship reads it, on a place readers see.
 */

const SEEN: Reading = {
  name: 'Cologne Cathedral', subtitle: 'Gothic cathedral in Cologne', imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Dom.jpg',
  imageCredit: { author: 'Thomas Wolf', license: 'CC BY-SA 3.0' }, wikipediaUrl: 'https://en.wikipedia.org/wiki/Cologne_Cathedral', website: 'https://www.koelner-dom.de/',
  makers: [{ item: 'Q9450201', label: 'Master Gerhard', role: 'architect' }],
  lon: 6.9583, lat: 50.9413,
};
const ALL = ['name', 'subtitle', 'imageUrl', 'location', 'wikipediaUrl', 'website', 'makers'];

const run = (overrides: Partial<RunReading> = {}): RunReading => ({
  held: true, reported: SEEN, accepted: SEEN, holds: SEEN, would: SEEN, heldFields: [], ...overrides,
});
const heldField = (field: string) => ({ field, old: null, new: null, significance: 'minor' as const, curatedConflict: false, held: true });

describe('acceptedOnRun', () => {
  it('accepts every reading that changes nothing the place shows, another value and an empty one included', () => {
    expect(acceptedOnRun(run({ reported: { ...SEEN, name: 'Kölner Dom', subtitle: null, lon: 6.96 } }))).toEqual(ALL);
  });

  it('leaves what the gate holds, and a picture with the credit that waits', () => {
    expect(acceptedOnRun(run({ heldFields: [heldField('name'), heldField('metadata.imageCredit')] })))
      .toEqual(['subtitle', 'location', 'wikipediaUrl', 'website', 'makers']);
    expect(acceptedOnRun(run({ heldFields: [heldField('makers')] }))).toEqual(ALL.filter(field => field !== 'makers'));
  });

  it('accepts no coordinate a source does not report, held or not (#3068)', () => {
    const unplaced = { ...SEEN, lon: null, lat: null };
    expect(acceptedOnRun(run({ reported: unplaced }))).not.toContain('location');
    expect(acceptedOnRun(run({ reported: unplaced, held: false }))).not.toContain('location');
  });

  it('accepts no makers a source does not read, held or not, and an empty list of one that does (#3549)', () => {
    for (const held of [true, false]) {
      expect(acceptedOnRun(run({ reported: { ...SEEN, makers: null }, held }))).not.toContain('makers');
      expect(acceptedOnRun(run({ reported: { ...SEEN, makers: [] }, held }))).toContain('makers');
    }
  });

  it('leaves the accepted writing of a coordinate read again within ten metres', () => {
    expect(acceptedOnRun(run({ reported: { ...SEEN, lon: 6.95835 } }))).not.toContain('location');
  });

  it('leaves out a value a curator refused, of the source or of the place emptied by it', () => {
    const refusing = (overrides: Partial<RunReading>) => acceptedOnRun(run(overrides));
    expect(refusing({ reported: { ...SEEN, name: 'Dom' }, refused: { name: 'Dom' } })).not.toContain('name');
    expect(refusing({ reported: { ...SEEN, lon: 6.9591 }, refused: { location: { lat: 50.9413, lon: 6.9591 } } })).not.toContain('location');
    expect(refusing({ refused: { name: 'Kölner Dom' } })).toContain('name');
    expect(refusing({ refused: { 'metadata.website': SEEN.website } })).not.toContain('website');
    const marked = SEEN.makers!.map(maker => ({ ...maker, attributed: true }));
    expect(refusing({ refused: { makers: marked } })).not.toContain('makers');
    expect(refusing({ refused: { makers: null } })).toContain('makers');
    // The source gives no subtitle any more, and the one that would take its place was refused.
    expect(refusing({ reported: { ...SEEN, subtitle: null }, would: { ...SEEN, subtitle: 'cathedral' }, refused: { subtitle: 'cathedral' } }))
      .not.toContain('subtitle');
  });

  it("leaves out another value than a curator's own", () => {
    expect(acceptedOnRun(run({ holds: { ...SEEN, name: 'The Dom' }, claims: ['name', 'subtitle'] })))
      .toEqual(['subtitle', 'imageUrl', 'location', 'wikipediaUrl', 'website', 'makers']);
    expect(acceptedOnRun(run({ holds: { ...SEEN, website: 'https://curator.example/' }, claims: ['metadata.website'] }))).not.toContain('website');
  });
});
