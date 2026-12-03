import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * A record a source sends at 0°, 0° (#2766): the upsert files it as one with
 * no coordinate before it reads or writes anything, in a run and in its
 * preview, and a record on the equator or the prime meridian alone goes on to
 * the database. The pool answers nothing, so reaching it is the signal.
 */

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn(), connect: vi.fn() },
  rollbackQuietly: vi.fn(async () => undefined),
}));

import { pool } from '../../db/index.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from './experienceUpsert.js';
import { UnplaceableRecord } from './itemOutcome.js';

const reached = new Error('reached the database');
const mockedQuery = vi.mocked(pool.query);
const mockedConnect = vi.mocked(pool.connect);

const RECORD: ExperienceUpsertParams = {
  sourceId: 5,
  externalId: 'Q9766001',
  name: 'A place read from nothing',
  nameLocal: {},
  subtitle: null,
  description: null,
  type: null,
  tags: [],
  lon: 0,
  lat: 0,
  countryCodes: [],
  countryNames: [],
  imageUrl: null,
  metadata: {},
};

beforeEach(() => {
  mockedQuery.mockReset().mockRejectedValue(reached);
  mockedConnect.mockReset().mockRejectedValue(reached);
});

describe('a record at 0°, 0° (#2766)', () => {
  it('is unplaceable, in a run and in its preview, and nothing is read or written', async () => {
    await expect(upsertExperienceRecord(RECORD)).rejects.toBeInstanceOf(UnplaceableRecord);
    await expect(upsertExperienceRecord(RECORD, { dryRun: true })).rejects.toBeInstanceOf(UnplaceableRecord);
    expect(mockedConnect).not.toHaveBeenCalled();
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it('is only the point itself: a record on the equator or the prime meridian goes on to the database', async () => {
    // São Tomé's Equator monument stands at 0° latitude, the Royal Observatory at Greenwich on 0° longitude.
    await expect(upsertExperienceRecord({ ...RECORD, lon: 6.52 })).rejects.toBe(reached);
    await expect(upsertExperienceRecord({ ...RECORD, lat: 51.4779 })).rejects.toBe(reached);
  });
});
