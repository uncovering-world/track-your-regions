/** A part is read under its whole where the list holds both (#3268). */

import { describe, expect, it } from 'vitest';
import type { Experience } from '../api/experiences';
import { partsUnderWholes } from './partsUnderWholes';

const HERITAGE = 1;
const SKYSCRAPERS = 14;
const WORSHIP = 4;
const place = (id: number, ...kinds: number[]) =>
  ({ id, kind_id: kinds[0], kinds: kinds.map(kind_id => ({ kind_id })) }) as unknown as Experience;

const SISTERS = place(22069, SKYSCRAPERS);
const TOWER = place(22152, SKYSCRAPERS);
const MERCURY = place(22400, SKYSCRAPERS);
const SEVILLE = place(1175, HERITAGE);
const CATHEDRAL = place(13223, WORSHIP);
const PINS = {
  22069: [{ id: 22152 }, { id: 22878 }], 22152: [{ id: 22152 }], 22400: [{ id: 22400 }],
  1175: [{ id: 13223 }, { id: 9001 }], 13223: [{ id: 13223 }],
};

describe('partsUnderWholes', () => {
  it('puts a part under a whole of its kind, and nothing under itself', () => {
    expect([...partsUnderWholes([SISTERS, TOWER, MERCURY], PINS, SKYSCRAPERS)]).toEqual([22152]);
    expect([...partsUnderWholes([SISTERS, TOWER, MERCURY], PINS, null)]).toEqual([22152]);
  });

  it('leaves a part on the list where its whole is not on it', () => {
    expect(partsUnderWholes([TOWER, MERCURY], PINS, SKYSCRAPERS).size).toBe(0);
  });

  it('leaves a part that is a sight of another kind on the list of every kind', () => {
    expect(partsUnderWholes([SEVILLE, CATHEDRAL], PINS, null).size).toBe(0);
    const both = place(13223, HERITAGE, WORSHIP);
    expect(partsUnderWholes([SEVILLE, both], PINS, null).size).toBe(0);
    expect([...partsUnderWholes([SEVILLE, both], PINS, HERITAGE)]).toEqual([13223]);
  });
});
