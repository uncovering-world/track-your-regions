import { describe, expect, it } from 'vitest';
import { nameSpots } from './nameSpot.js';

/** A land by its corners in longitude and latitude, as the read hands it over: GeoJSON in Web Mercator. */
const land = (...corners: [number, number][]) => JSON.stringify({ type: 'Polygon', coordinates: [[...corners, corners[0]].map(([lng, lat]) => [
  Math.round((lng / 180) * 20037508), Math.round((Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) * 20037508),
])] });

const spotOf = async (name: string, outline: string) => (await nameSpots([{ name, land: outline }]))[0]!;

const FRANCE = land([-1.8, 43.4], [3.2, 42.5], [7.5, 43.8], [8.2, 49], [2.5, 51], [-4.7, 48.4], [-1.2, 46]);
const SWEDEN = land([11.2, 59], [12.8, 55.4], [16.5, 56.5], [19, 60], [17.3, 61.7], [24.1, 65.8], [20.6, 69], [12.3, 64]);
// Along one shore, bent like a bow, as Croatia and Vietnam are.
const BOW = land([0, 0], [6, 1], [11, 4], [14, 9], [15, 15], [12, 15], [11.4, 10.5], [9, 6.6], [5, 4], [0, 3]);

/** The degrees an arc turns through from its first letters to its last, as it lies on the ground. */
function turnOf(arc: readonly (readonly number[])[]): number {
  const heading = ([a, b]: readonly (readonly number[])[]) => (Math.atan2((b[1] - a[1]) / Math.cos((a[1] * Math.PI) / 180), b[0] - a[0]) * 180) / Math.PI;
  return heading(arc.slice(-2)) - heading(arc.slice(0, 2));
}

describe('nameSpots', () => {
  it('spreads a name along the parallel of a land it fits in', async () => {
    const { rows, point: [lng, lat], size, spacing } = await spotOf('France', FRANCE);
    expect(rows.map(({ text }) => text)).toEqual(['France']);
    expect(new Set(rows[0].line.map(([, y]) => y))).toEqual(new Set([lat]));
    expect(lng).toBeCloseTo(2, -1);
    expect(lat).toBeCloseTo(47, -1);
    expect(size).toBeGreaterThan(100_000);
    expect(spacing).toBeGreaterThan(0.3);
    // Over most of the land's width there, and never out of it.
    const [west, east] = [rows[0].line[0][0], rows[0].line.at(-1)![0]];
    expect(east - west).toBeGreaterThan(6);
    expect(west).toBeGreaterThan(-4.7);
    expect(east).toBeLessThan(8.2);
  });

  it('says how far the name may move off a town and stay in its land', async () => {
    const wide = land([0, 0], [8, 0], [8, 6], [0, 6]);
    const { room: [up, down] } = await spotOf('Aragon', wide);
    const half = (6 / 360) * 40075017 / 2;
    // The middle of the letters stops a little before the edge on each side.
    expect(up + down).toBeGreaterThan(half);
    expect(up + down).toBeLessThan(2 * half);
    const { room: narrow } = await spotOf('Aragon', land([0, 0], [8, 0], [8, 1], [0, 1]));
    expect(Math.max(...narrow)).toBeLessThan(half / 4);
  });

  it('spreads a short name more than a long one', async () => {
    const [chad, long] = await Promise.all([spotOf('Chad', FRANCE), spotOf('Turkmenistan', FRANCE)]);
    expect(chad.spacing).toBeGreaterThan(long.spacing * 2);
  });

  it('runs a name along a land that lies aslant, reading upwards from its left', async () => {
    const [{ line }] = (await spotOf('Sweden', SWEDEN)).rows;
    const [first, last] = [line[0], line.at(-1)!];
    expect(first[0]).toBeLessThan(last[0]);
    expect(first[1]).toBeLessThan(last[1]);
    // One gentle arc: never straight, and never past what a reader's eye follows.
    expect(Math.abs(turnOf(line))).toBeGreaterThan(15);
    expect(Math.abs(turnOf(line))).toBeLessThan(60);
  });

  it('runs a name along a long land, and keeps it level in a round one that lies as much aslant', async () => {
    // Two boxes turned by 30 degrees: over twice as long as wide, and one and a third.
    const box = (long: number, wide: number) => land(...([[-long, -wide], [long, -wide], [long, wide], [-long, wide]] as const)
      .map(([x, y]): [number, number] => [x * 0.866 - y * 0.5, x * 0.5 + y * 0.866]));
    const rise = async (outline: string) => { const { line } = (await spotOf('Burgenland', outline)).rows[0]; return line.at(-1)![1] - line[0][1]; };
    expect(await rise(box(2.2, 1))).toBeGreaterThan(0.5);
    expect(await rise(box(2, 1.5))).toBe(0);
  });

  it('bends the way the land does', async () => {
    expect(turnOf((await spotOf('Along the bay', BOW)).rows[0].line)).toBeGreaterThan(15);
  });

  it('breaks a long name where its rows come out most even, the upper one first', async () => {
    const outline = land([16, 43], [19, 43], [19, 45], [16, 45]);
    const { rows } = await spotOf('Bosnia and Herzegovina', outline);
    expect(rows.map(({ text }) => text)).toEqual(['Bosnia and', 'Herzegovina']);
    expect(rows[0].line[0][1]).toBeGreaterThan(rows[1].line[0][1]);
    expect((await spotOf('Emilia-Romagna', outline)).rows.map(({ text }) => text)).toEqual(['Emilia-', 'Romagna']);
    const round = land([16, 0], [22, -5], [28, 0], [28, 5], [22, 9], [16, 5]);
    expect((await spotOf('Democratic Republic of the Congo', round)).rows.map(({ text }) => text)).toEqual(['Democratic', 'Republic of', 'the Congo']);
  });

  it('answers in the order asked, null for a region with no outline', async () => {
    const spots = await nameSpots([{ name: 'Kosovo', land: null }, { name: 'France', land: FRANCE }]);
    expect(spots.map(spot => spot === null)).toEqual([true, false]);
  });

  it('finds a name anew once its land is drawn anew', async () => {
    const before = await spotOf('Sweden', SWEDEN);
    expect(await spotOf('Sweden', SWEDEN)).toBe(before);
    expect(turnOf((await spotOf('Sweden', FRANCE)).rows[0].line)).toBeCloseTo(0);
  });
});
