import { describe, expect, it } from 'vitest';
import type { MarkerAddress } from '../../sync/lifeMarkers/address.js';
import { areaNear } from './layerArea.js';
import { addressesSaid, type ExportedFeature, markerReach, partOf } from './layerMarkers.js';
import { STREET_CELL, streetReach } from './layerStreets.js';

const POINT = { type: 'Point', coordinates: [0, 0] } as const;
const LINE: ExportedFeature['geometry'] = { type: 'LineString', coordinates: [[0, 0], [1, 1]] };
const AREA: ExportedFeature['geometry'] = { type: 'MultiPolygon', coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 0]]]] };
const part = (geometry: ExportedFeature['geometry'], properties: Record<string, string>) => partOf({ id: 'n1', properties, geometry });

describe('what stands around a marker (#3462, ADR-0309)', () => {
  it('reads a building as its area alone, though a closed way is written as a line too', () => {
    expect(part(AREA, { building: 'yes', 'addr:housenumber': '53' })).toBe('buildings');
    expect(part(LINE, { building: 'yes', 'addr:housenumber': '53' })).toBeNull();
    expect(part(AREA, { building: 'no' })).toBeNull();
  });

  it('reads a named street as a line or a pedestrian area, and no stop named after it', () => {
    expect(part(LINE, { highway: 'residential', name: 'Hebragasse' })).toBe('streets');
    expect(part(AREA, { highway: 'pedestrian', name: 'Judenplatz' })).toBe('streets');
    expect(part(POINT, { highway: 'bus_stop', name: 'Hebragasse' })).toBeNull();
    expect(part(LINE, { highway: 'platform', name: 'Hebragasse' })).toBeNull();
    expect(part(LINE, { highway: 'residential' })).toBeNull();
  });

  it('reads a point as an address where it holds a number', () => {
    expect(part(POINT, { 'addr:housenumber': '25' })).toBe('addressPoints');
    expect(part(POINT, { 'addr:street': 'Quai Voltaire' })).toBeNull();
  });
});

describe('the polygon of the streets and the markers together', () => {
  /** The rings of a polygon that hold a point: osmium reads two as outside. */
  const ringsAround = (area: object | null, lon: number, lat: number) => (
    (area as { geometry: { coordinates: number[][][][] } }).geometry.coordinates
      .filter(([[[west, south], , [east, north]]]) => lon > west && lon < east && lat > south && lat < north).length
  );

  it('covers a marker once, in the ground of a street item or outside it', () => {
    const street = { qid: 'Q1', lat: 52.4892, lon: 13.3939, names: [] };
    const markers = [{ ref: 'node/1', lat: 52.4893, lon: 13.3941 }, { ref: 'node/2', lat: 52.605, lon: 13.505 }];
    const both = areaNear([...streetReach([street]), ...markerReach(markers)], STREET_CELL);
    for (const { lon, lat } of markers) expect(ringsAround(both, lon, lat)).toBe(1);
  });

  it('is none where there is nothing to cut around', () => {
    expect(areaNear([], STREET_CELL)).toBeNull();
  });
});

describe('what the build says of the addresses', () => {
  it('counts each marker once, by the most its address holds', () => {
    const address = (over: Partial<MarkerAddress>): MarkerAddress => (
      { street: null, streetEn: null, houseNumber: null, houseName: null, houseNameEn: null, readFrom: 'way/1', ...over }
    );
    expect(addressesSaid([
      address({ street: 'Herrengasse', houseNumber: '5', houseName: 'Palais Wilczek' }), address({ street: 'Quai Voltaire', houseNumber: '25' }),
      address({ street: 'Place Vendôme', houseName: 'Hôtel' }), address({ street: 'Lynn Road' }), address({ readFrom: null }),
    ])).toBe('. 2 of the 5 markers of famous people have a street and a house number. 1 more have the name of their house. 1 have a street alone, and 1 have no address');
  });
});
