/**
 * What each kind of a region offers to narrow by, and the choices that still hold
 * against it (#589, #3361).
 */

import { describe, expect, it } from 'vitest';
import { effectiveNarrowings, kindTypeIndex } from './kindTypeIndex';
import type { Narrowing } from './typeChoices';

/** Three of Lazio's places: two World Heritage sites, and the Capitoline Museums in two kinds. */
const places = [
  { kind_id: 1, kind_name: 'World Heritage Sites', type: 'cultural' },
  { kind_id: 1, kind_name: 'World Heritage Sites', type: 'natural' },
  {
    kind_id: 2, kind_name: 'Art Museums', type: null,
    kinds: [
      { kind_id: 2, kind_name: 'Art Museums', type: null },
      { kind_id: 5, kind_name: 'Archaeology', type: 'museum' },
    ],
  },
];

const NOTHING: ReadonlyMap<string, Narrowing> = new Map();

describe('kindTypeIndex', () => {
  it("counts a famous person's place under each thing that happened there, and once in the kind (ADR-0281)", () => {
    const famous = { kind_id: 11, kind_name: "Famous people's places", type: 'residence', marked_lives: [{ acts: ['lived', 'died'] }] };
    expect(kindTypeIndex([famous], NOTHING).get("Famous people's places")).toMatchObject({
      kindId: 11, size: 1, offer: { types: [{ type: 'place-of-death', count: 1 }, { type: 'residence', count: 1 }] },
    });
  });

  it("counts each place once under each of its kinds, as that kind's type", () => {
    const index = kindTypeIndex(places, NOTHING);
    expect(index.get('World Heritage Sites')).toMatchObject({
      kindId: 1, size: 2, offer: { types: [{ type: 'cultural', count: 1 }, { type: 'natural', count: 1 }], worldwide: null },
    });
    // One type only: no choice to offer.
    expect(index.get('Archaeology')).toMatchObject({ kindId: 5, size: 1, offer: { types: [] } });
  });

  it('keeps the whole kind\'s size while only people known worldwide are left (#3361)', () => {
    const name = "Famous people's places";
    const home = { kind_id: 11, kind_name: name, type: 'residence', marked_lives: [{ acts: ['lived'] }] };
    const index = kindTypeIndex([{ ...home, person_known_worldwide: true }, home], new Map([[name, { type: null, worldwide: true }]]));
    expect(index.get(name)).toMatchObject({ size: 2, offer: { size: 1, worldwide: 1 } });
    expect(effectiveNarrowings(index)).toEqual(new Map([[name, { type: null, worldwide: true }]]));
  });
});

describe('effectiveNarrowings', () => {
  const natural: ReadonlyMap<string, Narrowing> = new Map([['World Heritage Sites', { type: 'natural', worldwide: false }]]);

  it('keeps a choice the kind still offers, and leaves out the kinds narrowed by nothing', () => {
    expect(effectiveNarrowings(kindTypeIndex(places, natural))).toEqual(natural);
  });

  it('drops a choice the kind no longer offers, so nothing stays narrowed with no chip to undo it', () => {
    // The natural site was the region's only one, and hiding it left a single type.
    expect(effectiveNarrowings(kindTypeIndex(places.slice(0, 1), natural))).toEqual(new Map());
  });
});
