import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ExtentLine } from './ExtentLine';
import { commonsOf } from './OutlineCredit';
import { PlaceMapCredit } from './PlaceMapCredit';

const MAP = { origin: 'commons', objects: ['Data:Al-Hirah.map'], licence: 'CC-BY-SA-4.0', by_curator: true } as const;
const OSM = { origin: 'osm', objects: ['way/1155256213'], licence: null, by_curator: false } as const;
const osmCredit = () => screen.queryByRole('link', { name: '© OpenStreetMap contributors' });

describe('the credit of an outline from Wikimedia Commons (ADR-0354)', () => {
  it('names the file and its licence, each linked, and never OpenStreetMap', () => {
    const { container } = render(<ExtentLine areaKm2={0.7} commons={commonsOf({ ...MAP, objects: [...MAP.objects] })} />);
    expect(container).toHaveTextContent('Extent 70 ha · Wikimedia Commons, Data:Al-Hirah.map, CC BY-SA 4.0');
    expect(screen.getByRole('link', { name: 'Data:Al-Hirah.map' })).toHaveAttribute('href', 'https://commons.wikimedia.org/wiki/Data:Al-Hirah.map');
    expect(screen.getByRole('link', { name: 'CC BY-SA 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-sa/4.0/');
    expect(osmCredit()).toBeNull();
  });

  it('is no file for an outline of OpenStreetMap, nor for none', () => {
    expect(commonsOf({ ...OSM, objects: [...OSM.objects] })).toBeNull();
    expect(commonsOf(null)).toBeNull();
    expect(commonsOf(undefined)).toBeNull();
  });

  it("stands on a card alone, or beside OpenStreetMap's where the address is the map's", () => {
    const place = {
      external_id: 'Q1', area_km2: 0.7, metadata: null, kinds: [], outline: { ...MAP, objects: [...MAP.objects] },
    };
    const card = render(<PlaceMapCredit details={place} />);
    expect(card.container).toHaveTextContent('Data:Al-Hirah.map');
    expect(osmCredit()).toBeNull();
    card.unmount();
    const address = { from_map: true } as NonNullable<Parameters<typeof PlaceMapCredit>[0]['details']>['address'];
    const { container } = render(<PlaceMapCredit details={{ ...place, address }} />);
    expect(container).toHaveTextContent('Data:Al-Hirah.map');
    expect(osmCredit()).toBeInTheDocument();
  });
});
