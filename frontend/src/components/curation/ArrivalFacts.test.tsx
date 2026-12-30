/**
 * Where an arrival's card says it stands, and whose point that is: Wikidata's
 * coordinate while the place holds one, its own outline's pin, credited to
 * OpenStreetMap's contributors, once the outline took it (ADR-0235).
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { ReviewQueueItem } from '../../api/reviewQueue';

vi.mock('../shared/PointPreviewDialog', () => ({ PointPreviewDialog: () => null }));

import { PlaceFacts } from './ArrivalFacts';

/** Place Bellecour in Lyon, waiting for a curator in Squares & streets. */
const BELLECOUR = {
  id: 51591,
  name: 'Place Bellecour',
  external_id: 'Q614',
  kind_id: 9,
  kind_name: 'Squares & streets',
  kind_type: 'square',
  latitude: 45.7575,
  longitude: 4.8322,
  proposed: null,
} as unknown as ReviewQueueItem;

describe("an arrival's location row", () => {
  it("cites Wikidata's coordinates while the place holds them", () => {
    render(<PlaceFacts item={BELLECOUR} why={null} />);
    expect(screen.getByText('45.7575, 4.8322')).toBeInTheDocument();
    expect(screen.getByText('coordinates')).toBeInTheDocument();
    expect(screen.queryByText(/OpenStreetMap/)).not.toBeInTheDocument();
  });

  it("credits the outline's pin to OpenStreetMap's contributors, never to Wikidata", () => {
    render(<PlaceFacts item={{ ...BELLECOUR, longitude: 4.832, pin_from: 'outline' }} why={null} />);
    expect(screen.getByText('45.7575, 4.8320')).toBeInTheDocument();
    expect(screen.getByText('its outline · © OpenStreetMap contributors')).toBeInTheDocument();
    expect(screen.queryByText('coordinates')).not.toBeInTheDocument();
  });

  it("credits a line's pin the same way", () => {
    render(<PlaceFacts item={{ ...BELLECOUR, pin_from: 'line' }} why={null} />);
    expect(screen.getByText('its line · © OpenStreetMap contributors')).toBeInTheDocument();
  });

  it("credits the pin of an outline from Commons to its file, never to OpenStreetMap", () => {
    const item = { ...BELLECOUR, pin_from: 'outline' as const, pin_commons: { file: 'Data:Bellecour.map', licence: 'CC-BY-4.0' } };
    render(<PlaceFacts item={item} why={null} />);
    expect(screen.getByText(/^its outline/)).toHaveTextContent('its outline · Wikimedia Commons, Data:Bellecour.map, CC BY 4.0');
    expect(screen.queryByText(/OpenStreetMap/)).not.toBeInTheDocument();
  });
});
