/** A write of the outline holds the whole dialog, as every other write of it does (#2471). */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import type { Experience } from '../../api/experiences';
import { CurationDialog } from './CurationDialog';

const place = {
  id: 1, name: 'Al-Hirah', subtitle: null, type: 'site', kind_id: 5, image_url: null, in_danger: false,
  longitude: 44.39, latitude: 31.98, kind_name: 'Archaeology', kind_priority: 5,
} as Experience;
const api = vi.hoisted(() => ({ previewOutline: vi.fn(), replaceOutline: vi.fn(), removeOutline: vi.fn(), handOutlineBack: vi.fn() }));
vi.mock('../../api/outline', () => api);
vi.mock('../../api/experiences', () => ({
  fetchExperience: vi.fn(async () => ({
    ...place, shape: 'point', shape_by: 'kinds', holds_line: false, boundary_geojson: null, replaced_by: [], replaces: [], metadata: {}, outline_claimed: true,
  })),
  fetchExperienceLocations: vi.fn(async () => ({ experienceId: 1, experienceName: '', totalLocations: 0, regionId: null, locations: [] })),
}));
vi.mock('../../api/parts', () => ({
  fetchPlaceParts: vi.fn(async () => ({ experienceId: 1, name: '', in_kind: true, merged_onto: false, parts: [], wholes: [], series: false, offered: [] })),
}));
vi.mock('./PointPreviewDialog', () => ({ PointPreviewDialog: () => null }));

it('keeps the dialog open until the act is answered, and shows why it was refused', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
  let refuse: (why: Error) => void = () => {};
  api.handOutlineBack.mockReturnValue(new Promise((_, reject) => { refuse = reject; }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CurationDialog experience={place} regionId={5} curatesRegion onClose={vi.fn()} />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Use the sources’ outline' }));
  const close = () => screen.getByRole('button', { name: 'Close' });
  await waitFor(() => expect(close()).toBeDisabled());
  refuse(new Error('Reload the card to see where it stands.'));
  expect(await screen.findByText('Reload the card to see where it stands.')).toBeInTheDocument();
  await waitFor(() => expect(close()).toBeEnabled());
  vi.unstubAllGlobals();
});
