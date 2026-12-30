import { describe, expect, it } from 'vitest';
import { clearOf, spreadRound, townsBeside, type GreatTown, withTowns } from './greatTowns';

const PARIS: GreatTown = { name: 'Paris', at: [2.35, 48.86], enters: 0.7, order: 70 };
/** Two rows of a name a little apart round Paris, as Île-de-France's are at zoom 6. */
const row = (lat: number) => Array.from({ length: 13 }, (_, i) => [2.4 + 0.5 * (i / 6 - 1), lat]);
const ROWS = [row(49.0), row(48.75)];
const at = (room: [number, number]) => ({ zoom: 6, shown: 1, letters: 9, room });
/** How many pixels of zoom 6 each row stands over the town. */
const over = (rows: number[][][]) => rows.map(line => (line[6][1] - PARIS.at[1]) / Math.cos(48.86 * Math.PI / 180) * (512 * 2 ** 6) / 360);

describe("a region's name and a great town", () => {
  it('stays where it is with no great town under it', () => {
    expect(clearOf([], ROWS, at([40, 40]))).toBe(ROWS);
    expect(clearOf([{ ...PARIS, enters: 7 }], ROWS, at([40, 40]))).toBe(ROWS);
    expect(clearOf([{ ...PARIS, at: [5, 48.86] }], ROWS, at([40, 40]))).toBe(ROWS);
  });

  it('moves off the town whole, by as little as clears it', () => {
    const moved = clearOf([PARIS], ROWS, at([40, 40]))!;
    const [first, second] = over(moved);
    expect(first - second).toBeCloseTo(over(ROWS)[0] - over(ROWS)[1], 0);
    expect(Math.min(Math.abs(first), Math.abs(second))).toBeCloseTo(9.6 + 0.6 * 9, 0);
  });

  it('waits for a nearer zoom where the land has no room beside the town', () => {
    const wide = Array.from({ length: 19 }, (_, i): GreatTown => ({ ...PARIS, name: `T${i}`, at: [2.35, 48.4 + i * 0.05] }));
    expect(clearOf(wide, ROWS, at([5, 5]))).toBeNull();
  });

  it('stays in its land: with no room below, it moves up past the town', () => {
    const [one] = [ROWS.slice(0, 1).map(line => line.map(([lng]) => [lng, PARIS.at[1]]))];
    expect(over(clearOf([PARIS], one, at([0, 60]))!)[0]).toBeCloseTo(-15, 0);
    expect(over(clearOf([PARIS], one, at([60, 0]))!)[0]).toBeCloseTo(15, 0);
  });

  it('leaves a smaller town under it where it cannot clear that one too', () => {
    const others = Array.from({ length: 19 }, (_, i): GreatTown => ({ ...PARIS, name: `T${i}`, enters: 5, order: 500, at: [2.35, 48.4 + i * 0.05] }));
    const moved = over(clearOf([PARIS, ...others], ROWS, at([40, 40]))!);
    expect(Math.min(...moved.map(Math.abs))).toBeGreaterThan(15);
  });

  it('moves a slanting name across its own line', () => {
    const slant = [Array.from({ length: 13 }, (_, i) => [2.35 + 0.4 * (i / 6 - 1), 48.86 + 0.26 * (i / 6 - 1)])];
    const [line] = clearOf([PARIS], slant, at([40, 40]))!;
    const [dx, dy] = [line[6][0] - slant[0][6][0], line[6][1] - slant[0][6][1]];
    expect(Math.abs(dx)).toBeGreaterThan(0.05);
    expect(Math.sign(dx)).toBe(-Math.sign(dy));
  });
});

describe('a name with no room beside a great town', () => {
  /** A land lying west to east through Paris, 180 pixels long at zoom 6. */
  const line = Array.from({ length: 25 }, (_, i) => [2.35 + 2 * (i / 24 - 0.5), 48.86]);
  const length = 2 * (512 * 2 ** 6) / 360;
  const spread = (towns: GreatTown[], own = length) => spreadRound(towns, line, { zoom: 6, shown: 1, sizes: [12, 9], length: own, count: 5 });
  /** How far each letter's middle stands from the town, in pixels. */
  const from = (letters: number[], town: number) => letters.map(along => Math.abs(along - town) * length);

  it('is spread evenly along its land, the town between two of its letters', () => {
    const { along: letters, letters: tall } = spread([PARIS])!;
    expect(tall).toBe(12);
    expect(letters).toHaveLength(5);
    expect(Math.min(...from(letters, 0.5))).toBeCloseTo(12.2, 0);
    expect(new Set(letters.slice(1).map((along, i) => (along - letters[i]).toFixed(6))).size).toBe(1);
    expect(letters[0]).toBeGreaterThan(0);
    expect(letters[4]).toBeLessThan(1);
  });

  it('keeps its letters off a town between two points of the line as well', () => {
    // A thirteenth of the way from one of 13 points to the next, and half way.
    const coarse = line.filter((_, i) => i % 2 === 0);
    for (const part of [1 / 13, 1 / 2]) {
      const town = 0.5 + part / 12;
      const { along } = spreadRound([{ ...PARIS, at: [2.35 + 2 * part / 12, 48.86] }], coarse, { zoom: 6, shown: 1, sizes: [12, 9], length, count: 5 })!;
      expect(Math.min(...from(along, town))).toBeGreaterThan(12.19);
    }
  });

  it('neither waits nor is spread for a small town that stands alone, however soon it comes in', () => {
    const lone = { ...PARIS, enters: 3, order: 620 };
    expect(spread([lone])).toBeNull();
    expect(clearOf([lone], ROWS, at([0, 0]))).toBe(ROWS);
  });

  it('takes smaller letters in a shorter land, and waits where even those have no room', () => {
    expect(spread([PARIS], 118)?.letters).toBe(9);
    expect(spread([PARIS], 60)).toBeNull();
  });

  it('keeps off every great town on its line, and waits where it cannot', () => {
    const crowd = Array.from({ length: 12 }, (_, i): GreatTown => ({ ...PARIS, name: `T${i}`, at: [1.4 + i * 0.16, 48.86] }));
    expect(spread([PARIS, ...crowd])).toBeNull();
  });

  it('is not spread for a town off its line', () => {
    expect(spread([{ ...PARIS, at: [2.35, 50] }])).toBeNull();
  });
});

describe('withTowns', () => {
  const valencia = { name: 'Valencia', enters: 3.4, order: 341, lng: -0.36, lat: 39.474 };
  const venezuelan = { name: 'Valencia', enters: 3.1, order: 309, lng: -67.982, lat: 10.23 };

  it('holds two towns of one name, the greater first, each where it stands', () => {
    const held = withTowns(withTowns([], [valencia]), [valencia, venezuelan]);
    expect(held.map(({ at }) => at)).toEqual([[-67.982, 10.23], [-0.36, 39.474]]);
  });

  it('gives back the same list where a tile brings no new town, so nothing is lettered again', () => {
    const held = withTowns([], [valencia, valencia]);
    expect(held).toHaveLength(1);
    expect(withTowns(held, [valencia])).toBe(held);
  });
});

describe('the towns a name is held against', () => {
  // A grid of towns over France and round it, great and small.
  const grid = Array.from({ length: 900 }, (_, i): GreatTown => ({
    name: `T${i}`, at: [-3 + (i % 30) * 0.37, 43 + Math.floor(i / 30) * 0.31], enters: i % 6, order: i,
  }));

  it('leaves out the ones too far off to move it', () => {
    const near = townsBeside(grid, ROWS, { zoom: 6, shown: 1, letters: 13, room: 40 });
    expect(near.length).toBeGreaterThan(0);
    expect(near.length).toBeLessThan(grid.length / 4);
  });

  it('gives each name the place it has beside all of them, at its zoom and nearer', () => {
    for (const [up, down] of [[40, 40], [0, 60], [5, 5]]) {
      const near = townsBeside(grid, ROWS, { zoom: 6, shown: 1, letters: 13, room: Math.max(up, down) });
      for (const zoom of [6, 7, 8]) {
        const where = { zoom, shown: 1, letters: 9, room: [up * 2 ** (zoom - 6), down * 2 ** (zoom - 6)] as [number, number] };
        expect(clearOf(near, ROWS, where)).toEqual(clearOf(grid, ROWS, where));
      }
    }
  });
});
