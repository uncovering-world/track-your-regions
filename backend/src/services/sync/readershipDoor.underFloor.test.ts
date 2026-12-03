import { beforeEach, describe, expect, it, vi } from 'vitest';

const readership = vi.hoisted(() => ({
  readershipYear: vi.fn(),
  readWorks: vi.fn(),
  readAtLeast: vi.fn(),
  burstsAmong: vi.fn(),
}));
vi.mock('../dumps/readership/workReadership.js', () => readership);
// The works the catalogue marks Iconic now, as `iconicNow` asks them of the treasures.
const iconic = vi.hoisted(() => new Set<string>());
const db = vi.hoisted(() => ({
  pool: {
    query: vi.fn((_sql: string, [items]: [string[]]) => Promise.resolve({
      rows: items.filter((item) => iconic.has(item)).map((external_id) => ({ external_id })),
    })),
  },
}));
vi.mock('../../db/index.js', () => db);

import { readUnderFloor } from './readershipDoor.js';

/**
 * The read under the floor (ADR-0165), on a door's tier drawn small: three
 * items at the line of 22 read 100, 200 and 300 thousand times a year, so the
 * bar (the median) is 200,000 and the exit (the 35th percentile) 170,000; an
 * item below the line does not move them.
 */
const year = { months: ['2025-10-01'], editions: ['enwiki'] };
const held = [
  { qid: 'Q22647', sitelinks: 121 },
  { qid: 'Q43332', sitelinks: 122 },
  { qid: 'Q184427', sitelinks: 83 },
  { qid: 'Q56072866', sitelinks: 12 },
];

beforeEach(() => {
  vi.clearAllMocks();
  iconic.clear();
  readership.readershipYear.mockResolvedValue(year);
  readership.readWorks.mockResolvedValue({
    views: new Map([['Q22647', 300_000], ['Q43332', 200_000], ['Q184427', 100_000], ['Q56072866', 900_000]]),
    counted: new Map(),
  });
  readership.readAtLeast.mockResolvedValue(new Map([['Q21705206', 250_000]]));
});

describe('the items under the floor the readership names (ADR-0165)', () => {
  it('asks the year for the items read at the exit of the held tier, under the floor, and names those at the bar', async () => {
    expect(await readUnderFloor(held, 22, 15)).toEqual(['Q21705206']);
    expect(readership.readWorks).toHaveBeenCalledWith(year, ['Q22647', 'Q43332', 'Q184427', 'Q56072866']);
    expect(readership.readAtLeast).toHaveBeenCalledWith(year, 170_000, 15);
  });

  it('reads at the door\'s own percentiles: the finds door\'s 12th and 8th (ADR-0164)', async () => {
    await readUnderFloor(held, 22, 15, { enter: 0.12, stay: 0.08 });
    expect(readership.readAtLeast).toHaveBeenCalledWith(year, 116_000, 15);
  });

  describe('between the exit and the bar (ADR-0056 decision 2, #2760)', () => {
    // The Golden Hat of Schifferstadt, on 8 Wikipedias, read between the two:
    // the stay the door gives an Iconic work above the floor, it gets here.
    const HAT = 'Q326362';
    beforeEach(() => {
      readership.readAtLeast.mockResolvedValue(new Map([['Q21705206', 250_000], [HAT, 180_000]]));
    });

    it('names an Iconic find under the floor, which the door then holds at its museum', async () => {
      iconic.add(HAT);
      expect(await readUnderFloor(held, 22, 15)).toEqual(['Q21705206', HAT]);
      // Only what reads under the bar is asked whether it is Iconic.
      expect(db.pool.query).toHaveBeenCalledWith(expect.stringContaining('is_iconic'), [[HAT]]);
    });

    it('lets no other find in under the bar, as the door lets none in above the floor', async () => {
      expect(await readUnderFloor(held, 22, 15)).toEqual(['Q21705206']);
    });

    it('asks nothing of the treasures when every item reads at the bar', async () => {
      readership.readAtLeast.mockResolvedValue(new Map([['Q21705206', 250_000]]));
      await readUnderFloor(held, 22, 15);
      expect(db.pool.query).not.toHaveBeenCalled();
    });
  });

  it('names nothing while the year cannot be read', async () => {
    readership.readershipYear.mockResolvedValue(null);
    expect(await readUnderFloor(held, 22, 15)).toEqual([]);
    expect(readership.readAtLeast).not.toHaveBeenCalled();
  });

  it('names nothing when no item at the line was read, since the door then opens for nothing', async () => {
    readership.readWorks.mockResolvedValue({ views: new Map(), counted: new Map() });
    expect(await readUnderFloor(held, 22, 15)).toEqual([]);
    expect(readership.readAtLeast).not.toHaveBeenCalled();
  });
});
