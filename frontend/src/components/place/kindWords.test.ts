/** The kinds a place's page names (#1915): each beside its type there, in the words of the kind's own menu. */

import { describe, expect, it } from 'vitest';
import type { Experience } from '../../api/experiences';
import { kindWordsOf } from './kindWords';

type Row = Pick<Experience, 'kind_id' | 'kind_name' | 'type' | 'kinds' | 'marked_lives'>;

const kind = (kind_id: number, kind_name: string, type: string | null) => ({ kind_id, kind_name, kind_priority: kind_id, type });

describe('kindWordsOf', () => {
  it('names every kind of the Serapeum of Alexandria beside its type there', () => {
    const serapeum = {
      kind_id: 4, type: 'temple', kinds: [kind(4, 'Places of worship', 'temple'), kind(5, 'Archaeology', 'site')],
    } as unknown as Row;
    expect(kindWordsOf(serapeum)).toBe('Places of worship (temple), Archaeology (site)');
  });

  it('names a kind that has no types alone', () => {
    const heritageMuseum = {
      kind_id: 1, type: 'cultural', kinds: [kind(1, 'World Heritage Sites', 'cultural'), kind(2, 'Art Museums', null)],
    } as unknown as Row;
    expect(kindWordsOf(heritageMuseum)).toBe('World Heritage Sites (cultural), Art Museums');
  });

  it("names each thing that happened at a famous person's place (ADR-0281)", () => {
    const row = {
      kind_id: 11, type: 'residence', marked_lives: [{ acts: ['lived', 'died'] }], kinds: [kind(11, "Famous people's places", 'residence')],
    } as unknown as Row;
    expect(kindWordsOf(row)).toBe("Famous people's places (residence, place of death)");
  });

  it("falls back on the row's own kind where it lists none", () => {
    expect(kindWordsOf({ kind_id: 7, kind_name: 'Towers', type: null, kinds: [] } as unknown as Row)).toBe('Towers');
  });
});
