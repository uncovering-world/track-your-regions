/**
 * The credit in the map's corner: OpenStreetMap's while any ground of its is in
 * view, and a Commons file's for an outline a curator took from one (ADR-0354).
 */

import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import type * as maplibregl from 'maplibre-gl';
import { GroundCredit } from './GroundCredit';

const OSM = { shape: 'area', experienceId: 1 };
const FILE = { shape: 'area', experienceId: 2, commonsFile: 'Data:Al-Hirah.map', commonsLicence: 'CC-BY-SA-4.0' };

/** A map drawing the features of `view`, which rests when `idle` is called. */
function mapDrawing(view: { features: object[] }) {
  let idle = () => {};
  const map = {
    getLayer: () => ({}),
    queryRenderedFeatures: () => view.features.map(properties => ({ properties })),
    addControl: (control: maplibregl.IControl) => { document.body.append(control.onAdd(map as unknown as maplibregl.Map)); },
    removeControl: vi.fn(),
    on: (_event: string, look: () => void) => { idle = look; },
    off: vi.fn(),
  };
  return { map: map as unknown as maplibregl.Map, rest: () => act(() => idle()) };
}
const osmCredit = () => screen.queryByRole('link', { name: '© OpenStreetMap contributors' });
const file = () => screen.queryByRole('link', { name: 'Data:Al-Hirah.map' });

describe('the credit of the outlines in view', () => {
  it("is OpenStreetMap's alone, the file's alone, or both, as the map draws them", () => {
    const view = { features: [OSM] as object[] };
    const { map, rest } = mapDrawing(view);
    render(<GroundCredit map={map} />);
    expect(osmCredit()).toBeInTheDocument();
    expect(file()).toBeNull();

    view.features = [FILE, FILE];
    rest();
    expect(osmCredit()).toBeNull();
    expect(file()).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'CC BY-SA 4.0' })).toBeInTheDocument();
    expect(screen.getByText(/^Outline /)).toHaveTextContent('Outline Wikimedia Commons, Data:Al-Hirah.map, CC BY-SA 4.0');

    view.features = [OSM, FILE];
    rest();
    expect(screen.getByText(/^Outlines /)).toHaveTextContent('© OpenStreetMap contributors · Wikimedia Commons, Data:Al-Hirah.map');

    view.features = [];
    rest();
    expect(screen.queryByText(/^Outline/)).toBeNull();
  });
});
