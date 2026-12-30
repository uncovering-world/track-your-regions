import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ExperienceDetail } from '../../api/experiences';
import { PlaceMapCredit } from './PlaceMapCredit';

const MONUMENTS = {
  kind_id: 6, kind_name: 'Monuments & memorials', kind_priority: 6, type: 'memorial', source_membership: 'present',
} as const;
const place = (firstId: string, ...others: { source_id: number; external_id: string }[]) => ({
  external_id: firstId, area_km2: null, outline: null, metadata: null, kinds: others.map(other => ({ ...MONUMENTS, ...other })) as ExperienceDetail['kinds'],
});

describe('PlaceMapCredit', () => {
  it('credits a place that a second source knows by an OpenStreetMap object', () => {
    render(<PlaceMapCredit details={place('Q1', { source_id: 6, external_id: 'Q1' }, { source_id: 14, external_id: 'node/12853567920' })} />);
    expect(screen.getAllByRole('link', { name: '© OpenStreetMap contributors' })).toHaveLength(1);
  });

  it('credits a place the map named a ruin, and not one it called a living town', () => {
    const named = (verdict: string, tag: string) => ({
      ...place('Q1', { source_id: 5, external_id: 'Q1' }), metadata: { osm: { object: 'node/1137767736', tag, verdict, extentFrom: null } },
    });
    const ruin = render(<PlaceMapCredit details={named('ruin', 'historic=archaeological_site')} />);
    expect(ruin.getAllByRole('link', { name: '© OpenStreetMap contributors' })).toHaveLength(1);
    expect(render(<PlaceMapCredit details={named('living', 'place=city')} />).container).toBeEmptyDOMElement();
  });

  it('credits a place whose address is the map\'s once, beside its extent or alone, and not one whose address is not (ADR-0312)', () => {
    const at = (address: ExperienceDetail['address'], area_km2: number | null = null) =>
      ({ ...place('Q1', { source_id: 6, external_id: 'Q1' }), address, area_km2 });
    const fromMap = { text: 'Säulengasse 3', from_map: true as const };
    for (const details of [at(fromMap), at(fromMap, 0.02)]) {
      const card = render(<PlaceMapCredit details={details} />);
      expect(card.getAllByRole('link', { name: '© OpenStreetMap contributors' })).toHaveLength(1);
      card.unmount();
    }
    expect(render(<PlaceMapCredit details={at({ text: 'Säulengasse 3' })} />).container).toBeEmptyDOMElement();
  });

  it("credits nothing for what the map was asked about a Wikidata item's place, nor before the place is read", () => {
    // Archaeology keeps in metadata.osm what the map answered of an item, or that it held nothing.
    const asked = { ...place('Q22647', { source_id: 5, external_id: 'Q22647' }), metadata: { osm: { object: null, verdict: 'none', extentFrom: null } } };
    expect(render(<PlaceMapCredit details={asked} />).container).toBeEmptyDOMElement();
    expect(render(<PlaceMapCredit details={undefined} />).container).toBeEmptyDOMElement();
  });
});
