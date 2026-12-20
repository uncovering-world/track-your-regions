/**
 * A site's other places on a curator's map (#1342, #3264), on the
 * Pleistocene Occupation Sites of South Africa: Pinnacle Point Site Complex
 * is the question, and Diepkloof Rock Shelter and Sibudu Cave stand 394 km
 * and 997 km off.
 */

import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';

vi.mock('react-map-gl/maplibre', () => ({
  Marker: ({ children, latitude, longitude }: { children?: ReactNode; latitude: number; longitude: number }) => (
    <span data-testid="the-marker" data-at={`${latitude},${longitude}`}>{children}</span>
  ),
}));

import { SitePlacePins, sitePlacePoints, sitePlacesDrawn, type SitePlace } from './SitePlacePins';

const site = (placeId: number, name: string | null, ref: string, latitude: number | null, longitude: number | null): SitePlace => ({
  placeId, name, ref, latitude, longitude,
});

const PINNACLE = site(602, 'Pinnacle Point Site Complex', '1723-002', -34.208, 22.09);
const DIEPKLOOF = site(601, 'Diepkloof Rock Shelter', '1723-001', -32.3868, 18.4527);
const SIBUDU = site(17607, 'Sibudu Cave', '1723-003', -29.5226, 31.0859);

describe("the site's other places (#3264)", () => {
  it('draws each place with a coordinate once, and none the map asks about', () => {
    const unplaced = site(9, 'A line with no point', '1723-004', null, null);
    expect(sitePlacesDrawn([PINNACLE, DIEPKLOOF, SIBUDU, DIEPKLOOF, unplaced], [602]).map(place => place.placeId))
      .toEqual([601, 17607]);
  });

  it('labels each grey pin by its name, or by its reference where the source names it none', () => {
    render(<SitePlacePins places={[DIEPKLOOF, { ...SIBUDU, name: null }]} />);
    expect(screen.getAllByTestId('the-marker').map(marker => [marker.getAttribute('data-at'), marker.textContent])).toEqual([
      ['-32.3868,18.4527', 'Diepkloof Rock Shelter'],
      ['-29.5226,31.0859', '1723-003'],
    ]);
  });

  it('draws the places on one point as one dot, named by each, so no label covers another', () => {
    // Two lines a source gives one coordinate, as several components of one town do.
    const twin = site(9, null, '1723-009', -32.3868, 18.4527);
    expect(sitePlacePoints([DIEPKLOOF, SIBUDU, twin])).toEqual([
      { key: 601, latitude: -32.3868, longitude: 18.4527, name: 'Diepkloof Rock Shelter, 1723-009' },
      { key: 17607, latitude: -29.5226, longitude: 31.0859, name: 'Sibudu Cave' },
    ]);
  });
});
