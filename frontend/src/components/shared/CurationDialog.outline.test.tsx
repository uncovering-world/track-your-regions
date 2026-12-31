/** A write of the outline holds the whole dialog, as every other write of it does (#2471). */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import type { Experience } from '../../api/experiences';
import { CurationDialog } from './CurationDialog';

const place = {
  id: 1, name: 'Al-Hirah', subtitle: null, type: 'site', kind_id: 5, image_url: null, in_danger: false,
  longitude: 44.39, latitude: 31.98, kind_name: 'Archaeology', kind_priority: 5,
} as Experience;
const api = vi.hoisted(() => ({ previewOutline: vi.fn(), replaceOutline: vi.fn(), removeOutline: vi.fn(), handOutlineBack: vi.fn(), lookAtOutline: vi.fn(), foretellRemoval: vi.fn() }));
vi.mock('../../api/outline', () => api);
const reads = vi.hoisted(() => ({ detail: vi.fn(), locations: vi.fn() }));
const NO_OUTLINE = {
  ...place, shape: 'point', shape_by: 'kinds', holds_line: false, boundary_geojson: null, replaced_by: [], replaces: [], metadata: {}, outline_claimed: true,
};
const OUTLINED = {
  ...NO_OUTLINE, boundary_geojson: { type: 'Polygon', coordinates: [[[44, 31], [45, 31], [45, 32], [44, 31]]] },
  area_km2: 1, pin: [44.39, 31.98], outline: { objects: ['way/7'], curator: false }, outline_claimed: false,
};
vi.mock('../../api/experiences', () => ({
  fetchExperience: reads.detail,
  fetchExperienceLocations: reads.locations,
}));
vi.mock('../../api/parts', () => ({
  fetchPlaceParts: vi.fn(async () => ({ experienceId: 1, name: '', in_kind: true, merged_onto: false, parts: [], wholes: [], series: false, offered: [] })),
}));
vi.mock('./PointPreviewDialog', () => ({
  PointPreviewDialog: ({ correction }: { correction?: { onShowOutline?: () => void } }) => (
    <div>the small map{correction?.onShowOutline && <button onClick={correction.onShowOutline}>Go to the outline</button>}</div>
  ),
}));

const NOWHERE = { experienceId: 1, experienceName: '', totalLocations: 0, regionId: null, locations: [] };
const open = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <CurationDialog experience={place} regionId={5} curatesRegion onClose={vi.fn()} />
  </QueryClientProvider>,
);
afterEach(() => { vi.unstubAllGlobals(); });

it('keeps the dialog open until the act is answered, and shows why it was refused', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
  let refuse: (why: Error) => void = () => {};
  api.handOutlineBack.mockReturnValue(new Promise((_, reject) => { refuse = reject; }));
  reads.detail.mockResolvedValue(NO_OUTLINE);
  reads.locations.mockResolvedValue(NOWHERE);
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Use the sources’ outline' }));
  const close = () => screen.getByRole('button', { name: 'Close' });
  await waitFor(() => expect(close()).toBeDisabled());
  refuse(new Error('Reload the card to see where it stands.'));
  expect(await screen.findByText('Reload the card to see where it stands.')).toBeInTheDocument();
  await waitFor(() => expect(close()).toBeEnabled());
});

it('leads from the Location map to the outline while that holds the marker, and no longer once it is removed (#3883)', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
  reads.detail.mockResolvedValue(OUTLINED);
  reads.locations.mockResolvedValue({
    ...NOWHERE, totalLocations: 1,
    locations: [{ id: 1, name: null, longitude: 44.39, latitude: 31.98, ordinal: 1, in_region: true, removed_at: null }],
  });
  api.lookAtOutline.mockResolvedValue({ objects: [{ object: 'way/7', called: 'Ruins' }], holdsMarker: true });
  api.foretellRemoval.mockResolvedValue({ movesMetres: 0, refusal: null });
  api.removeOutline.mockImplementation(async () => {
    reads.detail.mockResolvedValue(NO_OUTLINE);
    return { placeId: 1, movedMetres: 0, drawn: false };
  });
  open();
  await screen.findByText('The marker stands where it does because of this outline.');
  fireEvent.click(await screen.findByDisplayValue(/31\.98/));
  fireEvent.click(await screen.findByRole('button', { name: 'Go to the outline' }));
  await waitFor(() => expect(screen.getByText('Outline')).toHaveFocus());

  fireEvent.click(screen.getByRole('button', { name: 'Remove the outline' }));
  await screen.findByText('The outline is removed.');
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove the outline' })).not.toBeInTheDocument());
  fireEvent.click(await screen.findByDisplayValue(/31\.98/));
  expect(await screen.findByText('the small map')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Go to the outline' })).not.toBeInTheDocument();
});
