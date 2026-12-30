import { describe, expect, it } from 'vitest';
import type { MarkerData } from './buildMarkers';
import { type Town, townMarks } from './townMarks';

const pin = (id: number, longitude: number, latitude: number, experienceId = id) =>
  ({ id: `${id}`, experienceId, experienceIds: [experienceId], locationId: experienceId === id ? null : id, longitude, latitude }) as unknown as MarkerData;
const around = (first: number, { at }: Town, count: number) => Array.from({ length: count }, (_, i) => pin(first + i, at[0] + i * 0.001, at[1]));

const ROME: Town = { name: 'Rome', at: [12.483, 41.893], order: 330 };
const VATICAN: Town = { name: 'Vatican City', at: [12.453, 41.903], order: 100 };
const COLOGNE: Town = { name: 'Cologne', at: [6.95, 50.93], order: 400 };
const BONN: Town = { name: 'Bonn', at: [7.08, 50.72], order: 500 };
const NURAGHE = pin(900, 8.991, 39.706);

const nobody = () => false;
const at = (zoom: number, { marks }: ReturnType<typeof townMarks>) => marks.filter(mark => mark.zoom === zoom).map(({ name, places }) => [name, places]);

describe('townMarks', () => {
  it('gathers the places of a town in one circle, and leaves one far from every town to itself', () => {
    const got = townMarks([...around(1, ROME, 20), NURAGHE], [ROME], nobody);
    expect(at(5, got)).toEqual([['Rome', 20]]);
    expect(got.inside.has(NURAGHE.id)).toBe(false);
  });

  it('gives two towns side by side one circle, with the name of the one the places are of', () => {
    const got = townMarks([...around(1, ROME, 20), ...around(50, VATICAN, 3)], [VATICAN, ROME], nobody);
    expect(at(5, got)).toEqual([['Rome', 23]]);
  });

  it('says which towns lie under a circle, until the map is near enough to part them', () => {
    const { marks } = townMarks(around(1, ROME, 60), [VATICAN, ROME], nobody);
    const under = (zoom: number) => marks.find(mark => mark.name === 'Rome' && mark.zoom === zoom)?.covers;
    expect([under(5), under(10)]).toEqual([['Vatican City'], []]);
  });

  it('gives it to the greater town where the other has hardly more places', () => {
    const got = townMarks([...around(1, COLOGNE, 9), ...around(50, BONN, 10)], [BONN, COLOGNE], nobody);
    expect(at(4, got)).toEqual([['Cologne', 19]]);
    expect(at(8, got).map(([name]) => name).sort()).toEqual(['Bonn', 'Cologne']);
  });

  it('has every place in a circle or as a dot of its own at each zoom, never in two', () => {
    const pins = [...around(1, COLOGNE, 9), ...around(50, BONN, 10), NURAGHE];
    const got = townMarks(pins, [BONN, COLOGNE], nobody);
    for (let zoom = 4; zoom < 11; zoom++) {
      const inCircles = got.marks.filter(mark => mark.zoom === zoom).reduce((sum, { places }) => sum + places, 0);
      expect(inCircles).toBe(pins.filter(({ id }) => got.inside.get(id)?.includes(zoom)).length);
    }
  });

  it('draws no circle for one place, however many parts of it lie in the town', () => {
    const parts = [pin(11, 12.48, 41.89, 7), pin(12, 12.49, 41.89, 7)];
    expect(townMarks(parts, [ROME], nobody).marks).toEqual([]);
  });

  it('draws no circle by a town\'s own zoom', () => {
    expect(at(11, townMarks(around(1, ROME, 20), [ROME], nobody))).toEqual([]);
  });

  it('counts the places the traveller has been to', () => {
    const [mark] = townMarks(around(1, ROME, 20), [ROME], id => id <= 5).marks;
    expect([mark.places, mark.been]).toEqual([20, 5]);
  });
});
