import { describe, expect, it } from 'vitest';
import type { Subregions } from '../../api/client.generated';
import type { Middle } from './middle';
import { regionNames, straightened } from './RegionNames';

type Spot = NonNullable<Subregions[number]['nameSpot']>;
const region = (id: number, name: string, nameSpot: Partial<Spot> | null, closed = false) => ({
  id, name, closed, nameSpot: nameSpot && { spacing: 0.38, room: [0, 0], rows: [{ text: name, line: along(nameSpot.point!, 4.2) }], ...nameSpot },
}) as unknown as Subregions[number];
/** Thirteen points of a parallel, `half` a line's length to each side. */
const along = ([lng, lat]: readonly number[], half: number) => Array.from({ length: 13 }, (_, i): [number, number] => [lng + half * (i / 6 - 1), lat]);

// Off the catalogue's own outlines: where each name stands, and how tall its letters may be there.
const FRANCE = region(1, 'France', { point: [2.2, 48.1], size: 145_000 });
const SWEDEN = region(2, 'Sweden', { point: [17.6, 64.8], size: 359_000, rows: [{ text: 'Sweden', line: [[13.7, 61.7], [15.4, 63.4], [17.6, 64.8], [19.8, 66.1], [22.2, 67.3]] }] });
const JAPAN = region(3, 'Japan', { point: [138.4, 36.3], size: 120_000 });
const MIDDLE_OF_EUROPE: Middle = [10, 50];

const namesOf = (regions: Subregions, middle = MIDDLE_OF_EUROPE, visits?: Parameters<typeof regionNames>[2]) =>
  regionNames(regions, middle, visits).features;
const lineOf = (feature: GeoJSON.Feature) => (feature.geometry as GeoJSON.LineString).coordinates;
/** The first line each region is given: the one it comes in on. */
const firsts = (features: GeoJSON.Feature[]) => features.filter(({ properties }, i) => properties!.name !== features[i - 1]?.properties!.name);

describe('regionNames', () => {
  it('letters a region in capitals along its parallel, the largest first in the way', () => {
    const [france, sweden] = firsts(namesOf([FRANCE, SWEDEN]));
    expect(france.properties).toMatchObject({ name: 'FRANCE' });
    expect(new Set(lineOf(france).map(([, lat]) => lat))).toEqual(new Set([48.1]));
    expect(sweden.properties!.order).toBeLessThan(france.properties!.order as number);
  });

  it('gives a name a line for each whole zoom, each half as long as the one before, about the same middle', () => {
    const lines = namesOf([SWEDEN]);
    const zooms = lines.map(({ properties }) => properties!.zoom as number);
    expect(zooms).toEqual(zooms.map((_, i) => zooms[0] + i));
    expect(zooms.at(-1)).toBe(14);
    const [from5, from6] = [5, 6].map(zoom => lineOf(lines[zooms.indexOf(zoom)]));
    const across = (line: number[][]) => line.at(-1)![0] - line[0][0];
    expect(across(from6) / across(from5)).toBeCloseTo(0.5, 1);
    for (const line of [from5, from6]) expect(line[Math.floor(line.length / 2)][0]).toBeCloseTo(17.6, 1);
  });

  it('gives a name set larger than its land from afar a line that runs on past both ends', () => {
    const line = lineOf(namesOf([SWEDEN])[0]);
    expect(line[0][0]).toBeLessThan(13.7);
    expect(line.at(-1)![0]).toBeGreaterThan(22.2);
  });

  it('closes the letters up from afar, and spreads them over the land once they are large enough', () => {
    const gaps = namesOf([FRANCE]).map(({ properties }) => properties!.spacing as number);
    expect(gaps[0]).toBeLessThan(0.3);
    // The letters stop growing before the land does, and stand further apart instead, up to a limit.
    expect(gaps).toEqual([...gaps].sort((a, b) => a - b));
    expect(gaps).toContain(0.38);
    expect(gaps.at(-1)).toBeCloseTo(1.1);
  });

  it('brings a name in whole where it all but fits, and out of nothing where it fits only nearer', () => {
    const dawnAt = (size: number) => namesOf([region(1, 'France', { point: [2.2, 50], size })])[0].properties!;
    // The same land a little larger each time, over one whole zoom.
    const dawns = Array.from({ length: 20 }, (_, i) => dawnAt(145_000 * 2 ** (i / 20)));
    expect(new Set(dawns.map(({ dawn }) => dawn))).toEqual(new Set([0, 1]));
    const faint = dawns.filter(({ dawn }) => dawn === 0).length;
    expect(faint).toBeGreaterThan(5);
    expect(faint).toBeLessThan(13);
  });

  it('sets a name of two rows on two lines, both spread alike', () => {
    const bosnia = region(6, 'Bosnia and Herzegovina', { point: [18, 44], size: 40_000, spacing: 0.2, rows: [
      { text: 'Bosnia and', line: along([18, 44.3], 1.5) }, { text: 'Herzegovina', line: along([18, 43.7], 1.5) },
    ] });
    const upper = namesOf([bosnia]).filter(({ properties }) => properties!.name === 'BOSNIA AND');
    const lower = namesOf([bosnia]).filter(({ properties }) => properties!.name === 'HERZEGOVINA');
    expect(upper.map(({ properties }) => [properties!.zoom, properties!.spacing])).toEqual(lower.map(({ properties }) => [properties!.zoom, properties!.spacing]));
    expect(lineOf(upper[0])[0][1]).toBeGreaterThan(lineOf(lower[0])[0][1]);
  });

  it('letters a land smaller than Web Mercator has it where the globe is turned to the south of it', () => {
    const sizeAt = (middle: Middle) => namesOf([SWEDEN], middle)[0].properties!.size as number;
    expect(sizeAt([15, 20])).toBeLessThan(sizeAt([15, 65]) * 0.5);
  });

  it('names no land seen from the side, or on the far side of the globe', () => {
    expect(firsts(namesOf([FRANCE, JAPAN])).map(({ properties }) => properties!.name)).toEqual(['FRANCE']);
    expect(firsts(namesOf([FRANCE, JAPAN], [135, 35])).map(({ properties }) => properties!.name)).toEqual(['JAPAN']);
  });

  it('marks the ones the traveller has been to', () => {
    const [france, sweden] = firsts(namesOf([FRANCE, SWEDEN], MIDDLE_OF_EUROPE, new Map([[1, 'somewhere' as const]])));
    expect([france.properties!.been, sweden.properties!.been]).toEqual([true, false]);
  });

  it('leaves out a region with no outline, and one that no longer exists', () => {
    expect(namesOf([region(4, 'Nowhere', null), region(5, 'Yugoslavia', { point: [20, 44], size: 200_000 }, true)])).toEqual([]);
  });
});

describe('straightened', () => {
  it('leaves two points of a straight line and every one that bends it', () => {
    const straight = Array.from({ length: 13 }, (_, i) => [i, i / 2]);
    expect(straightened(straight, 0.01)).toEqual([[0, 0], [12, 6]]);
    expect(straightened([[0, 0], [1, 0], [2, 1], [3, 0], [4, 0]], 0.01)).toEqual([[0, 0], [1, 0], [2, 1], [3, 0], [4, 0]]);
    expect(straightened([[0, 0], [1, 0.005], [2, 0]], 0.01)).toEqual([[0, 0], [2, 0]]);
  });
});
