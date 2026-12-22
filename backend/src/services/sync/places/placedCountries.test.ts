/**
 * The countries a place stands in, by its placement (#2977). Arabat Fortress
 * (Q4068363) stands in Ukraine (Q212), and the Fourth Thai–Lao Friendship
 * Bridge (Q581198) in Thailand (Q869) and Laos (Q819), read off the development
 * catalogue on 2026-12-14.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../db/index.js', () => ({ pool: { query: vi.fn() } }));

import { pool } from '../../../db/index.js';
import { kindRecordSql } from '../../../db/membership.js';
import { neutralPovSql } from '../../../db/placeRegionNames.js';
import { placedCountriesOf } from './placedCountries.js';

describe('the countries a place stands in', () => {
  beforeEach(() => vi.mocked(pool.query).mockReset());

  it('reads the placement under the neutral point of view, by the item a kind\'s record knows the place by', async () => {
    vi.mocked(pool.query).mockResolvedValue({ rows: [
      { qid: 'Q581198', item: 'Q869' }, { qid: 'Q4068363', item: 'Q212' }, { qid: 'Q581198', item: 'Q819' },
    ] } as never);
    const placed = await placedCountriesOf(['Q4068363', 'Q581198', 'Q4068363', 'Q940137']);
    // Countries in item order, whatever order the rows come in; a place in no country has no entry.
    expect(placed).toEqual(new Map([['Q581198', ['Q819', 'Q869']], ['Q4068363', ['Q212']]]));
    const [sql, params] = vi.mocked(pool.query).mock.calls[0] as unknown as [string, unknown[]];
    expect(sql).toContain(kindRecordSql('m'));
    expect(sql).toContain(`place_countries(ARRAY(SELECT experience_id FROM places), ${neutralPovSql})`);
    expect(sql).not.toContain('P17');
    expect(params).toEqual([['Q4068363', 'Q581198', 'Q940137']]);
  });

  it('reads an item placed nowhere by its own point, and a placed one by its placement alone', async () => {
    // St Anastasia's monastery in Zhytomyr, as it arrives: no place holds its item yet.
    vi.mocked(pool.query)
      .mockResolvedValueOnce({ rows: [{ qid: 'Q4068363', item: 'Q212' }] } as never)
      .mockResolvedValueOnce({ rows: [{ n: 0, item: 'Q212' }] } as never);
    const placed = await placedCountriesOf(['Q4068363', 'Q4180734', 'Q940137'], new Map([
      ['Q4068363', { lat: 45.29, lon: 35.48 }], ['Q4180734', { lat: 50.2661, lon: 28.6181 }],
    ]));
    expect(placed).toEqual(new Map([['Q4068363', ['Q212']], ['Q4180734', ['Q212']]]));
    const [sql, params] = vi.mocked(pool.query).mock.calls[1] as unknown as [string, unknown[]];
    expect(sql).toContain('point_regions(');
    expect(params).toEqual([[0], [28.6181], [50.2661]]);
  });

  it('asks nothing for no place', async () => {
    expect((await placedCountriesOf([])).size).toBe(0);
    expect(pool.query).not.toHaveBeenCalled();
  });
});
