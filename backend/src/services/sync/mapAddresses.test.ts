import { describe, expect, it, vi } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn() } }));

import { agreedAddress, type TaggedAddress } from './mapAddresses.js';

const drawn = (ref: string, street: string, number: string | null = null): TaggedAddress => ({ item: 'Q1', ref, street, streetEn: null, number });

describe('the address the objects at a place agree on (#1193)', () => {
  it('is the one street and number, however they are spelt and whichever object leaves the number out', () => {
    expect(agreedAddress([drawn('node/1', 'Kościelna'), drawn('way/2', 'Kościelna', '2'), drawn('way/3', 'KOŚCIELNA ', '2')], false)?.ref).toBe('way/2');
  });

  it('is none where they give two, though one of the streets has no number', () => {
    expect(agreedAddress([drawn('way/1', 'Piazza Duomo'), drawn('way/2', 'Via Roma', '3')], true)).toBeNull();
    expect(agreedAddress([drawn('way/1', 'Via Roma', '1'), drawn('way/2', 'Via Roma', '3')], true)).toBeNull();
    expect(agreedAddress([drawn('way/1', 'Piazza Duomo', '1'), drawn('way/2', 'Via Roma', '3')], true)).toBeNull();
    expect(agreedAddress([], true)).toBeNull();
  });

  it('is a street alone only where that is an answer', () => {
    expect(agreedAddress([drawn('way/1', 'Piazza di Trevi')], true)?.ref).toBe('way/1');
    expect(agreedAddress([drawn('way/1', 'Piazza di Trevi')], false)).toBeNull();
    expect(agreedAddress([drawn('way/1', 'Piazza di Trevi'), drawn('way/2', 'Via Poli')], true)).toBeNull();
  });
});
