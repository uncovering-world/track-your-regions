import { describe, expect, it } from 'vitest';
import { acceptedOnRun, type Reading, type RunReading } from './acceptedOnRun.js';

/**
 * Which readings of a held run are accepted (ADR-0287), field by field: the
 * cases the database spec (`acceptedReadings.db.test.ts`) does not reach. Cologne
 * Cathedral as Places of worship reads it, on a place readers see.
 */

const SEEN: Reading = {
  name: 'Cologne Cathedral', subtitle: 'Gothic cathedral in Cologne', imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Dom.jpg',
  imageCredit: { author: 'Thomas Wolf', license: 'CC BY-SA 3.0' }, wikipediaUrl: 'https://en.wikipedia.org/wiki/Cologne_Cathedral',
  lon: 6.9583, lat: 50.9413,
};
const NOTHING: Reading = { name: null, subtitle: null, imageUrl: null, imageCredit: null, wikipediaUrl: null, lon: null, lat: null };

const run = (overrides: Partial<RunReading> = {}): RunReading => ({
  held: true, reported: SEEN, accepted: SEEN, shown: SEEN, heldFields: [], passes: [], ...overrides,
});

describe('acceptedOnRun', () => {
  it('accepts nothing emptied by a held run, and leaves what was accepted', () => {
    expect(acceptedOnRun(run({ reported: NOTHING, shown: { ...SEEN, name: 'Dom' }, passes: ['location'] }))).toEqual([]);
  });

  it('leaves the accepted writing of a coordinate read again within ten metres', () => {
    expect(acceptedOnRun(run({ reported: { ...SEEN, lon: 6.95835 } }))).not.toContain('location');
  });

  it('accepts a coordinate where the place holds none', () => {
    expect(acceptedOnRun(run({ reported: { ...SEEN, lon: 7.1 }, shown: { ...SEEN, lon: null, lat: null } }))).toContain('location');
  });

  it('leaves out a value a curator refused, though its rewrite would pass the gate and nothing is held', () => {
    const dashed = { ...SEEN, name: 'Cologne  Cathedral', lon: 6.9591 };
    const brought = (refused?: RunReading['refused']) => acceptedOnRun(run({ reported: dashed, passes: ['name', 'location'], refused }));
    expect(brought()).toEqual(expect.arrayContaining(['name', 'location']));
    expect(brought({ name: 'Cologne  Cathedral' })).not.toContain('name');
    expect(brought({ location: { lat: 50.9413, lon: 6.9591 } })).not.toContain('location');
    expect(brought({ name: 'Kölner Dom' })).toContain('name');
  });

  it('accepts the picture shown only under a credit that is the same or a new reading of the same file', () => {
    const credited = (imageCredit: unknown) => acceptedOnRun(run({ accepted: NOTHING, reported: { ...SEEN, imageCredit } }));
    expect(credited(SEEN.imageCredit)).toContain('imageUrl');
    expect(credited({ author: 'Thomas Wolf, www.foto-tw.de', license: 'CC BY-SA 3.0' })).toContain('imageUrl');
    expect(credited({ author: 'Thomas Wolf', license: 'CC BY-NC 2.0' })).not.toContain('imageUrl');
  });
});
