import { describe, expect, it } from 'vitest';
import type { ExperienceLocation } from '../../api/experiences';
import { heatFeatures } from './heatFeatures';

const point = (longitude: number, latitude: number, in_region = true) => ({ longitude, latitude, in_region }) as ExperienceLocation;
const pin = (experienceId: number, longitude: number, latitude: number) => ({ experienceId, locationId: null, longitude, latitude });

const COLOGNE = 1;
const LIMES = 2;
const CHAPEL = 3;
const markers = [pin(COLOGNE, 6.96, 50.94), pin(LIMES, 7.5, 50.3), pin(LIMES, 7.6, 50.2)];
const points = {
  [COLOGNE]: [point(6.96, 50.94)],
  [LIMES]: [point(7.5, 50.3), point(7.6, 50.2)],
  [CHAPEL]: [point(8.1, 49.9), point(30, 31, false)],
};
const hasRow = (id: number) => id !== CHAPEL;
const read = (restCounts: boolean) => heatFeatures({ markers, points, hasRow, restCounts }).features
  .map(({ geometry, properties }) => [(geometry as GeoJSON.Point).coordinates[0], properties!.w]);

describe('what a region\'s heat counts', () => {
  it('counts a place of many pins once, and a place the cut list has no row for, where it is in the region', () => {
    expect(read(true)).toEqual([[6.96, 1], [7.5, 0.5], [7.6, 0.5], [8.1, 1]]);
  });

  it('counts a part of a listed site as itself where it is a place of its own past the cut, and once', () => {
    const [seville, cathedral, alcazar] = [10, 11, 12];
    const parts = [{ ...pin(seville, -5.99, 37.38), locationId: cathedral }, { ...pin(seville, -5.98, 37.37), locationId: alcazar }];
    const { features } = heatFeatures({
      markers: parts, points: { [seville]: [], [cathedral]: [point(-5.99, 37.38)] }, hasRow: id => id === seville, restCounts: true,
    });
    expect(features.map(({ geometry, properties }) => [(geometry as GeoJSON.Point).coordinates[0], properties!.w])).toEqual([[-5.98, 1], [-5.99, 1]]);
  });

  it('counts only what the map draws while the reader has narrowed it, or while the list is whole', () => {
    expect(read(false)).toEqual([[6.96, 1], [7.5, 0.5], [7.6, 0.5]]);
  });
});
