import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../db/recordAddressWriter.js', () => ({ writeRecordAddress: vi.fn() }));

import { writeRecordAddress, type AddressSaid } from '../../db/recordAddressWriter.js';
import { addressTally, noneAtSites, writeSaidAddress } from './recordAddresses.js';

const said = (text: string): AddressSaid => ({ text, textEn: null, readFrom: 'Q1', readAt: '2026-12-21' });

beforeEach(() => vi.mocked(writeRecordAddress).mockClear());

describe('what a run says of the addresses of its places (#1193)', () => {
  it('is counted by what it changes, and a place it did not find out of is not counted', () => {
    const now = new Map([['Q1', said('A 1')], ['Q2', said('B 2')], ['Q3', null], ['Q4', said('D 4')], ['Q5', null]]);
    const held = new Map([['Q2', said('B 1')], ['Q3', said('C 3')], ['Q4', said('D 4')], ['Q6', said('F 6')]]);
    expect(addressTally(now, item => held.get(item))).toEqual({ gained: 1, changed: 1, lost: 1 });
  });

  it('is none at a World Heritage site, one it did not find out of too, and stands as said elsewhere', () => {
    const places = new Map([['Q1', { id: 1, heritage: true }], ['Q2', { id: 2, heritage: false }], ['Q3', { id: 3, heritage: true }], ['Q4', { id: 4, heritage: false }]]);
    expect(noneAtSites(new Map([['Q1', said('A 1')], ['Q2', said('B 2')]]), places)).toEqual(new Map([['Q1', null], ['Q2', said('B 2')], ['Q3', null]]));
  });

  it('writes an address, takes one away where there is none, and leaves what is held where that was not found out', async () => {
    const now = new Map([['Q1', said('A 1')], ['Q2', null]]);
    for (const item of ['Q1', 'Q2', 'Q3']) await writeSaidAddress(2, item, 'wikidata', now);
    expect(vi.mocked(writeRecordAddress).mock.calls.map(([, record, address]) => [record, address])).toEqual([
      [{ sourceId: 2, externalId: 'Q1', origin: 'wikidata' }, said('A 1')],
      [{ sourceId: 2, externalId: 'Q2', origin: 'wikidata' }, null],
    ]);
  });
});
