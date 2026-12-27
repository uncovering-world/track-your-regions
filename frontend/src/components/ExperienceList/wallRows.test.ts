/** The rows of a region's list (ADR-0314): what comes first, what stands by its photograph, and what is folded. */

import { describe, expect, it } from 'vitest';
import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import type { Experience, ExperienceLocation } from '../../api/experiences';
import { PORTRAIT_SIZE } from '../shared/PersonPortrait';
import { drawnShape, PHOTO_GAP } from '../shared/photoRows';
import { bestFirst, listRows, PARTS_INITIAL, placesOf, rowHeight, type Fold, type ListRow } from './wallRows';

const HERITAGE = 1;
const MUSEUMS = 2;
const WORSHIP = 4;
const SQUARES = 9;

let nextId = 1;
const place = (name: string, kindId: number, over: Record<string, unknown> = {}): Experience => {
  const { fame = null, ...row } = over;
  return {
    id: nextId++, name, kind_id: kindId, kind_name: `Kind ${kindId}`, kind_priority: kindId, type: null,
    image_url: `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(name)}.jpg`,
    kinds: [{ kind_id: kindId, kind_name: `Kind ${kindId}`, kind_priority: kindId, type: null, fame }],
    ...row,
  } as unknown as Experience;
};

// Vienna.
const SCHONBRUNN = place('Palace and Gardens of Schönbrunn', HERITAGE);
const LIMES = place('Frontiers of the Roman Empire', HERITAGE, { has_parts: true });
const BELVEDERE = place('Belvedere', MUSEUMS, { treasure_count: 3 });
const KUNSTHISTORISCHES = place('Kunsthistorisches Museum', MUSEUMS, { treasure_count: 42 });
const STEPHEN = place("St. Stephen's Cathedral", WORSHIP, { fame: 0.98 });
const KARLSKIRCHE = place('Karlskirche', WORSHIP, { fame: 0.9 });
const JUDENPLATZ = place('Judenplatz', SQUARES, { fame: 0.5, image_url: null });
const FREUD = place('Sigmund Freud: lived here', FAMOUS_PEOPLES_PLACES_KIND_ID);

const names = (places: readonly { name: string }[]) => places.map(each => each.name);
const rowsOf = (over: Partial<Parameters<typeof listRows>[0]>) =>
  listRows({ places: [], kindId: null, width: 520, folds: [], foldedPeople: new Set(), wholes: { partsOf: () => [], open: new Set(), all: new Set() }, ...over });
const shape = (rows: ListRow[]) => rows.map((row) => {
  if (row.kind === 'heading') return `# ${row.text}`;
  if (row.kind === 'person') return `P ${row.person.name}`;
  if (row.kind === 'fold') return `F ${row.fold.label}`;
  return `${row.kind === 'tiles' ? row.places.length : '-'} ${names(placesOf(row)).join(' | ')}`;
});

describe('bestFirst', () => {
  it('gives a place of several kinds as the same object each time, which its memoised tile rests on', () => {
    const both = place('Stephansdom Museum', HERITAGE);
    both.kinds = [...both.kinds, { ...both.kinds[0], kind_id: MUSEUMS, kind_name: 'Kind 2', kind_priority: MUSEUMS }];
    const [asMuseum] = bestFirst([both], MUSEUMS);
    expect(asMuseum.kind_name).toBe('Kind 2');
    expect(bestFirst([both], MUSEUMS)[0]).toBe(asMuseum);
    expect(bestFirst([both], HERITAGE)[0]).toBe(both);
  });

  it('puts a site of two places before one spread over seventy-seven, though both are kept as their parts', () => {
    const [limes, schonbrunn] = [{ ...LIMES, location_count: 77 }, { ...SCHONBRUNN, has_parts: true, location_count: 2 }];
    expect(names(bestFirst([limes, schonbrunn], HERITAGE))).toEqual([SCHONBRUNN.name, LIMES.name]);
  });

  it('takes the first of every kind before the second of any, and famous people after them all', () => {
    expect(names(bestFirst([FREUD, LIMES, BELVEDERE, KARLSKIRCHE, JUDENPLATZ, STEPHEN, KUNSTHISTORISCHES, SCHONBRUNN], null))).toEqual([
      SCHONBRUNN.name, KUNSTHISTORISCHES.name, STEPHEN.name, JUDENPLATZ.name,
      LIMES.name, BELVEDERE.name, KARLSKIRCHE.name, FREUD.name,
    ]);
  });

  it('lists a place of two kinds once, at the better of its two standings', () => {
    const cathedral = place('Cathedral of Seville', HERITAGE, {
      kinds: [
        { kind_id: HERITAGE, kind_name: 'Kind 1', kind_priority: 1, type: null, fame: null },
        { kind_id: WORSHIP, kind_name: 'Kind 4', kind_priority: 4, type: null, fame: 0.99 },
      ],
    });
    const alhambra = place('Alhambra', HERITAGE);
    expect(names(bestFirst([alhambra, cathedral, STEPHEN], null))).toEqual(['Alhambra', 'Cathedral of Seville', STEPHEN.name]);
  });

  it('orders one kind by fame, and a kind without it by what stands here whole and by its works', () => {
    expect(names(bestFirst([KARLSKIRCHE, STEPHEN], WORSHIP))).toEqual([STEPHEN.name, KARLSKIRCHE.name]);
    expect(names(bestFirst([LIMES, SCHONBRUNN], HERITAGE))).toEqual([SCHONBRUNN.name, LIMES.name]);
    expect(names(bestFirst([BELVEDERE, KUNSTHISTORISCHES], MUSEUMS))).toEqual([KUNSTHISTORISCHES.name, BELVEDERE.name]);
  });
});

describe('listRows', () => {
  it('puts the parts of an unfolded whole after the row it stands in, the first of them until all are asked for (#3268)', () => {
    const parts = Array.from({ length: PARTS_INITIAL + 5 }, (_, i) => ({ id: 900 + i, name: `Fort ${i}` }) as unknown as ExperienceLocation);
    const wholes = { partsOf: (whole: { id: number }) => (whole.id === LIMES.id ? parts : []), open: new Set([LIMES.id, SCHONBRUNN.id]), all: new Set<number>() };
    const kinds = (over: Partial<typeof wholes>) =>
      rowsOf({ places: [SCHONBRUNN, LIMES, BELVEDERE, STEPHEN], kindId: null, wholes: { ...wholes, ...over } }).map(row => row.kind);
    const some = kinds({});
    expect(some.filter(kind => kind === 'part')).toHaveLength(PARTS_INITIAL);
    expect(some.slice(0, 3)).toEqual(['tiles', 'tiles', 'parts']);
    expect(some.at(-1)).toBe('more-parts');
    expect(kinds({ all: new Set([LIMES.id]) }).filter(kind => kind === 'part')).toHaveLength(PARTS_INITIAL + 5);
    expect(kinds({ open: new Set() })).toEqual(['tiles', 'tiles']);
  });

  it('opens on larger photographs, and lists what has none by name', () => {
    expect(shape(rowsOf({ places: [SCHONBRUNN, KUNSTHISTORISCHES, STEPHEN, LIMES, BELVEDERE, JUDENPLATZ] }))).toEqual([
      `2 ${SCHONBRUNN.name} | ${KUNSTHISTORISCHES.name}`,
      `3 ${STEPHEN.name} | ${LIMES.name} | ${BELVEDERE.name}`,
      '# Without a photo',
      `- ${JUDENPLATZ.name}`,
    ]);
  });

  it('stands two abreast on a phone, and heads nothing where no place has a photograph', () => {
    expect(shape(rowsOf({ places: [SCHONBRUNN, KUNSTHISTORISCHES, STEPHEN], width: 358 })))
      .toEqual([`2 ${SCHONBRUNN.name} | ${KUNSTHISTORISCHES.name}`, `1 ${STEPHEN.name}`]);
    expect(shape(rowsOf({ places: [JUDENPLATZ] }))).toEqual([`- ${JUDENPLATZ.name}`]);
  });

  it("lists famous people's places under the person, until their head is folded", () => {
    const beethoven = { qid: 'Q255', label: 'Ludwig van Beethoven', who: null, acts: ['lived'] };
    const places = [
      place('Beethoven Pasqualatihaus', FAMOUS_PEOPLES_PLACES_KIND_ID, { marked_lives: [beethoven] }),
      place('Heiligenstadt Testament House', FAMOUS_PEOPLES_PLACES_KIND_ID, { marked_lives: [beethoven] }),
    ];
    const open = rowsOf({ places, kindId: FAMOUS_PEOPLES_PLACES_KIND_ID });
    const folded = rowsOf({ places, kindId: FAMOUS_PEOPLES_PLACES_KIND_ID, foldedPeople: new Set(['Q255']) });
    expect(open.map(row => row.kind)).toEqual(['person', 'place', 'place']);
    expect(folded.map(row => row.kind)).toEqual(['person']);
    // The portrait in the head, its padding and its border.
    expect(rowHeight(folded[0])).toBe(PORTRAIT_SIZE + 17);
  });

  it('credits the map once where it gave an address of theirs', () => {
    const schubert = { qid: 'Q7312', label: 'Franz Schubert', who: null, acts: ['lived'] };
    const at = (text: string, from_map: boolean) => place(text, FAMOUS_PEOPLES_PLACES_KIND_ID, { marked_lives: [schubert], address: { text, from_map } });
    const kinds = (...places: ReturnType<typeof at>[]) => rowsOf({ places, kindId: FAMOUS_PEOPLES_PLACES_KIND_ID }).map(row => row.kind);
    expect(kinds(at('Säulengasse 3', true), at('Nussdorfer Straße 54', true))).toEqual(['map-credit', 'person', 'place', 'place']);
    expect(kinds(at('Säulengasse 3', false))).toEqual(['person', 'place']);
  });

  it('ends with what is folded, its places drawn only while it is open', () => {
    const fold = (open: boolean, key = 'tail:4'): Fold => ({ key, label: `Fold ${key}`, open, onToggle: () => {}, places: [KARLSKIRCHE] });
    expect(shape(rowsOf({ places: [STEPHEN], folds: [fold(false), fold(true, 'gone:6')] })))
      .toEqual([`1 ${STEPHEN.name}`, 'F Fold tail:4', 'F Fold gone:6', `1 ${KARLSKIRCHE.name}`]);
  });

  it('keys every row apart, one place in the list and in a fold included', () => {
    const fold: Fold = { key: 'tail:9', label: 'Folded', open: true, onToggle: () => {}, places: [JUDENPLATZ, STEPHEN] };
    const keys = rowsOf({ places: [JUDENPLATZ, STEPHEN], folds: [fold] }).map(row => row.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  /** The width a row's photographs take together, at its height and in the shapes they are drawn in. */
  const widthOf = (row: Extract<ListRow, { kind: 'tiles' }>) =>
    row.places.reduce((sum, each) => sum + drawnShape(each) * row.height, PHOTO_GAP * (row.places.length - 1));
  const tilesOf = (rows: ListRow[]) => rows.filter(row => row.kind === 'tiles');

  it('stands photographs of every shape in rows that fill the width, each row one height (#3700)', () => {
    // Upright towers, a square, ordinary photographs and a panorama, as a city has them.
    const shapes = [0.67, 1.5, 1, 1.33, 4.1, 0.75, 0.56, 1.5, 1.78, 0.67, 0.8, 1.33, 1.5];
    const places = shapes.map((image_shape, i) => place(`Sight ${i}`, SQUARES, { image_shape }));
    for (const width of [358, 525, 700]) {
      const rows = tilesOf(rowsOf({ places, width }));
      expect(rows.flatMap(row => row.places)).toHaveLength(places.length);
      for (const row of rows.slice(0, -1)) {
        expect(widthOf(row)).toBeCloseTo(width, 3);
        expect(row.height).toBeGreaterThan(95);
        expect(row.height).toBeLessThan(290);
      }
    }
  });

  it('ends on a row no higher than the rest, though one photograph is all it holds', () => {
    const [row] = tilesOf(rowsOf({ places: [{ ...SCHONBRUNN, image_shape: 1.5 }], width: 358 }));
    expect(row.height).toBe(150);
    expect(rowHeight(row)).toBeGreaterThan(row.height);
  });

  it('draws a photograph in its own shape, trims the longest and the tallest, and takes 4 to 3 where nobody read it', () => {
    expect([0.75, 1.5, 4.1, 0.4, undefined].map(image_shape => drawnShape({ image_shape }))).toEqual([0.75, 1.5, 2, 0.66, 4 / 3]);
  });
});
