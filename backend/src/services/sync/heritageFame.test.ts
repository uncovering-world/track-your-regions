import { describe, expect, it, vi } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn() } }));

import { titlesIn } from './heritageFame.js';

describe("the titles a World Heritage Site's name may hold", () => {
  it('reads every run of words from a capital on', () => {
    expect(titlesIn('Mont-Saint-Michel and its Bay')).toEqual([
      'Mont-Saint-Michel', 'Mont-Saint-Michel and', 'Mont-Saint-Michel and its', 'Mont-Saint-Michel and its Bay', 'Bay',
    ]);
  });

  it('reads across no comma, slash or bracket', () => {
    expect(titlesIn('Mosi-oa-Tunya / Victoria Falls')).toEqual(['Mosi-oa-Tunya', 'Victoria', 'Victoria Falls', 'Falls']);
    expect(titlesIn('Alhambra, Generalife')).toEqual(['Alhambra', 'Generalife']);
  });
});
