import { describe, expect, it } from 'vitest';
import {
  inNameOrder, kindToOpenIn, mayBeFindOrigin, nameHolds, nameInKind, placeHasExtent, placeKindNames, shownInKind,
} from './placeKinds';

/** The Capitoline Museums once merged: one place, offered in Art Museums and Archaeology. */
const CAPITOLINE = {
  id: 6214,
  name: 'Capitoline Museums',
  kind_id: 2,
  kind_name: 'Art Museums',
  kind_priority: 2,
  type: null,
  kinds: [
    { kind_id: 2, kind_name: 'Art Museums', kind_priority: 2, type: null },
    { kind_id: 5, kind_name: 'Archaeology', kind_priority: 5, type: 'museum' },
  ],
};

describe('a place in one of its kinds', () => {
  it('shows the place in a kind other than the one its first source brought', () => {
    const shown = shownInKind(CAPITOLINE, 5);

    expect(shown).toMatchObject({ id: 6214, kind_id: 5, kind_name: 'Archaeology', kind_priority: 5, type: 'museum' });
    // Every kind is still carried: showing it in one does not drop the others.
    expect(shown?.kinds).toHaveLength(2);
  });

  it('answers null for a kind the place is not offered in', () => {
    expect(shownInKind(CAPITOLINE, 4)).toBeNull();
  });
});

describe('the kind a card opens under when the address names none', () => {
  it('is the row\'s own kind where the place is offered in it', () => {
    expect(kindToOpenIn(CAPITOLINE)).toBe(2);
  });

  it('is another kind the place is offered in where its own is not', () => {
    // Art Museums refused it; Archaeology still offers it.
    expect(kindToOpenIn({ ...CAPITOLINE, kinds: CAPITOLINE.kinds.slice(1) })).toBe(5);
  });

  it('is none where the place is offered in no kind', () => {
    expect(kindToOpenIn({ ...CAPITOLINE, kinds: [] })).toBeNull();
  });
});

describe('the names a hover card gives a place (#1262)', () => {
  it('names every kind it is offered in, in display order', () => {
    expect(placeKindNames(CAPITOLINE)).toBe('Art Museums · Archaeology');
  });

  it('names its own kind where it carries no kinds', () => {
    expect(placeKindNames({ kind_name: 'Art Museums', kinds: [] })).toBe('Art Museums');
    expect(placeKindNames({ kind_name: 'Art Museums' })).toBe('Art Museums');
  });

  it('names nothing where there is no name at all', () => {
    expect(placeKindNames({ kind_name: '', kinds: [] })).toBeNull();
  });
});

describe("whether a place's card reads a site's finds (#1262)", () => {
  // The Pantheon once merged: a church first, and a site in Archaeology.
  const PANTHEON = {
    kind_id: 4, type: 'church',
    kinds: [
      { kind_id: 4, kind_name: 'Places of worship', kind_priority: 4, type: 'church' },
      { kind_id: 5, kind_name: 'Archaeology', kind_priority: 5, type: 'site' },
    ],
  };

  it('reads them on the page of a place, which stands over every kind', () => {
    expect(placeHasExtent(PANTHEON, true)).toBe(true);
  });

  it("reads only the row's own kind in a kind's row", () => {
    expect(placeHasExtent(PANTHEON, false)).toBe(false);
    expect(placeHasExtent({ ...PANTHEON, kind_id: 5, type: 'site' }, false)).toBe(true);
  });
});

describe('whether a place may be where a find came from (#2242)', () => {
  it('is a World Heritage place or an Archaeology site, through any kind it is offered in', () => {
    expect(mayBeFindOrigin({ kind_id: 1, type: 'cultural' })).toBe(true);
    expect(mayBeFindOrigin({ kind_id: 5, type: 'site' })).toBe(true);
    expect(mayBeFindOrigin({ kind_id: 4, type: 'temple', kinds: [
      { kind_id: 4, type: 'temple' }, { kind_id: 5, type: 'site' },
    ] } as never)).toBe(true);
  });

  it('is never a museum, where finds are shown: the Louvre is an Archaeology museum', () => {
    expect(mayBeFindOrigin({ kind_id: 2, type: null, kinds: [
      { kind_id: 2, type: null }, { kind_id: 5, type: 'museum' },
    ] } as never)).toBe(false);
  });
});

describe("what a kind calls a place (ADR-0281)", () => {
  const place = (id: number, name: string, kindId: number, inFamous?: string) => ({
    id, name, kind_id: kindId,
    kinds: [{ kind_id: 6 }, { kind_id: 11, ...(inFamous ? { place_name: inFamous } : {}) }],
  });
  const NEWTON = 'Isaac Newton: born here';

  it("is the kind's own name for it under that kind, and the place's own name under another", () => {
    expect(nameInKind(place(1, 'Where Isaac Newton was born', 11, NEWTON))).toBe(NEWTON);
    expect(nameInKind(place(1, 'Where Isaac Newton was born', 6, NEWTON))).toBe('Where Isaac Newton was born');
    expect(nameInKind(place(2, 'Karl Marx: lived here', 11))).toBe('Karl Marx: lived here');
    expect(nameInKind({ name: 'Woolsthorpe Manor', kind_id: 11 })).toBe('Woolsthorpe Manor');
  });

  it("is the place's own name where the surface stands over every kind", () => {
    expect(nameInKind(place(1, 'Where Isaac Newton was born', 11, NEWTON), true)).toBe('Where Isaac Newton was born');
  });

  it('is found by what happened there and by its own name', () => {
    const lives = { marked_lives: [{ label: 'Michelangelo', acts: ['lived' as const], near: false }] };
    const row = { ...place(1, 'Casa Buonarroti', 11), ...lives };
    expect(['michelangelo L', 'michelangelo: l', 'buonarroti', ''].map(typed => nameHolds(row, typed))).toEqual([true, true, true, true]);
    expect(nameHolds({ ...place(1, 'Casa Buonarroti', 6), ...lives }, 'michelangelo')).toBe(false);
  });

  it('orders the rows, and leaves rows no kind renames as the answer listed them', () => {
    const listed = [place(2, 'Karl Marx: lived here', 11), place(1, 'Where Isaac Newton was born', 11, NEWTON)];
    expect(inNameOrder(listed).map(row => row.id)).toEqual([1, 2]);
    const own = [place(3, 'Zwinger', 6), place(4, 'Acropolis', 6, 'A: lived here')];
    expect(inNameOrder(own)).toBe(own);
  });
});
