/**
 * The curate dialog's outline field (#2471): what it says in each state of a
 * place, that a named object is looked at before it is kept, and that a refusal
 * is said where it was asked.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const api = vi.hoisted(() => ({
  previewOutline: vi.fn(), replaceOutline: vi.fn(), removeOutline: vi.fn(), handOutlineBack: vi.fn(),
}));
vi.mock('../../api/outline', () => api);
vi.mock('./GuardedMap', () => ({ GuardedMap: ({ children }: { children?: React.ReactNode }) => <div data-testid="map">{children}</div> }));
vi.mock('react-map-gl/maplibre', () => ({
  Marker: ({ latitude, longitude }: { latitude: number; longitude: number }) => <span data-testid="pin">{`${latitude}, ${longitude}`}</span>,
  Source: ({ children }: { children?: React.ReactNode }) => <span data-testid="outline">{children}</span>,
  Layer: () => null,
}));

import { OutlineField, whoseOutline } from './OutlineField';

type Detail = NonNullable<Parameters<typeof OutlineField>[0]['detail']>;
const SQUARE: NonNullable<Detail['boundary_geojson']> = {
  type: 'MultiPolygon', coordinates: [[[[44.4, 31.9], [44.5, 31.9], [44.5, 32], [44.4, 31.9]]]],
};
/** Al-Hirah as the catalogue held it on 2026-12-30: an outline 9,983 m from its pin. */
const HIRAH: Detail = {
  id: 16914, kind_id: 5, type: 'site', shape: 'point', pin: [44.39, 31.98], boundary_geojson: SQUARE, area_km2: 0.708,
  outline: { origin: 'osm', objects: ['way/1155256213'], licence: null, by_curator: false }, outline_claimed: false,
};
const NONE: Detail = { ...HIRAH, boundary_geojson: null, area_km2: null, outline: null };
const SEEN = {
  origin: 'osm', object: 'relation/94710001', name: 'Al-Hirah', licence: null, areaKm2: 12.4, distanceKm: 9.983,
  pin: [44.39, 31.98], geometry: SQUARE,
};

const onAnswered = vi.fn();
const field = (detail: Detail | undefined) => render(
  <QueryClientProvider client={new QueryClient()}>
    <OutlineField experienceId={16914} detail={detail} busy={false} onAnswered={onAnswered} />
  </QueryClientProvider>,
);
const button = (name: string) => screen.getByRole('button', { name });
const buttons = () => screen.queryAllByRole('button').map(one => one.textContent);
const name = (object: string) => {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: object } });
  fireEvent.click(button('Show it'));
};

beforeEach(() => {
  vi.clearAllMocks();
  api.previewOutline.mockResolvedValue(SEEN);
  api.replaceOutline.mockResolvedValue({ placeId: 16914, drawn: true });
  api.removeOutline.mockResolvedValue({ placeId: 16914, drawn: false });
  api.handOutlineBack.mockResolvedValue({ placeId: 16914, drawn: true });
});

describe('what the field says and offers', () => {
  const curators = { ...HIRAH, outline_claimed: true, outline: { ...HIRAH.outline!, by_curator: true } };
  it.each<[string, Detail, string | null, string[]]>([
    ["a source's outline", HIRAH, null, ['Show it on the map', 'Replace the outline', 'Remove the outline']],
    ['no outline', NONE, 'No source draws one.', ['Add an outline']],
    ['an outline a curator removed', { ...NONE, outline_claimed: true }, 'A curator removed it, so no run draws one here.',
      ['Add an outline', 'Use the sources’ outline']],
    ['an outline a curator chose', curators, 'A curator chose it, so no run changes it.',
      ['Show it on the map', 'Replace the outline', 'Remove the outline', 'Use the sources’ outline']],
    ['a place shown by its parts', { ...NONE, shape: 'none', pin: null }, 'Its parts are drawn instead. To correct a part’s outline, open that part and press Curate.', []],
  ])('of %s', (_what, detail, said, offered) => {
    field(detail);
    expect(whoseOutline(detail)).toBe(said);
    if (said) expect(screen.getByText(said)).toBeInTheDocument();
    expect(buttons()).toEqual(offered);
  });

  it('says nothing before the place is read', () => {
    expect(field(undefined).container).toBeEmptyDOMElement();
  });

  it("links what the outline was read from, with its area and credit, and draws it beside the pin once asked", () => {
    field(HIRAH);
    expect(screen.getByRole('link', { name: 'way/1155256213' })).toHaveAttribute('href', 'https://www.openstreetmap.org/way/1155256213');
    expect(screen.getByText(/^Extent 71 ha/)).toHaveTextContent('© OpenStreetMap contributors');
    expect(screen.queryByTestId('map')).toBeNull();
    fireEvent.click(button('Show it on the map'));
    expect(screen.getByTestId('outline')).toBeInTheDocument();
    expect(screen.getByTestId('pin')).toHaveTextContent('31.98, 44.39');
    fireEvent.click(button('Hide the map'));
    expect(screen.queryByTestId('map')).toBeNull();
  });
});

describe('replacing an outline', () => {
  it('draws the named object beside the pin with its name, area and distance, and keeps it on the second press', async () => {
    field(HIRAH);
    fireEvent.click(button('Replace the outline'));
    expect(buttons()).toEqual(['Show it', 'Cancel']);
    name(' relation/94710001 ');
    expect(await screen.findByText('Al-Hirah')).toBeInTheDocument();
    expect(screen.getByText('Al-Hirah').parentElement).toHaveTextContent('Al-Hirah covers 12 km². It is 10 km from the place’s pin.');
    expect(screen.getByTestId('outline')).toBeInTheDocument();
    expect(screen.getByTestId('pin')).toBeInTheDocument();
    expect(api.previewOutline).toHaveBeenCalledWith(16914, 'relation/94710001');
    expect(api.replaceOutline).not.toHaveBeenCalled();

    fireEvent.click(button('Use this outline'));
    expect(await screen.findByText('The new outline is saved.')).toBeInTheDocument();
    expect(api.replaceOutline).toHaveBeenCalledWith(16914, 'relation/94710001');
    expect(onAnswered).toHaveBeenCalled();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it("credits a Commons file by itself, and says where the outline holds the pin", async () => {
    api.previewOutline.mockResolvedValue({ ...SEEN, origin: 'commons', object: 'Data:Al-Hirah.map', name: null, licence: 'CC0-1.0', distanceKm: 0 });
    field(NONE);
    fireEvent.click(button('Add an outline'));
    name('Data:Al-Hirah.map');
    expect(await screen.findByText(/It holds the place’s pin\.$/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'CC0' })).toBeInTheDocument();
    expect(screen.queryByText(/OpenStreetMap contributors/)).toBeNull();
  });

  it('says why an object was refused, offers no save, and forgets what was looked at when another is typed', async () => {
    api.previewOutline.mockRejectedValueOnce(new Error('way/7 is a line or a point. Name one that encloses an area.'));
    field(HIRAH);
    fireEvent.click(button('Replace the outline'));
    name('way/7');
    expect(await screen.findByText(/is a line or a point/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Use this outline' })).toBeNull();
    name('relation/94710001');
    expect(await screen.findByRole('button', { name: 'Use this outline' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'relation/8' } });
    expect(screen.queryByRole('button', { name: 'Use this outline' })).toBeNull();
    expect(screen.queryByTestId('map')).toBeNull();
  });

  it('leaves the field open with the reason where the save is refused', async () => {
    api.replaceOutline.mockRejectedValue(new Error('This place has been merged into another.'));
    field(HIRAH);
    fireEvent.click(button('Replace the outline'));
    name('relation/94710001');
    fireEvent.click(await screen.findByRole('button', { name: 'Use this outline' }));
    expect(await screen.findByText('This place has been merged into another.')).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toBeInTheDocument();
    expect(onAnswered).toHaveBeenCalled();
  });
});

describe('removing it and handing it back', () => {
  it('removes it at once and says so', async () => {
    field(HIRAH);
    fireEvent.click(button('Remove the outline'));
    expect(await screen.findByText('The outline is removed.')).toBeInTheDocument();
    expect(api.removeOutline).toHaveBeenCalledWith(16914);
    await waitFor(() => expect(screen.getByText('Outline')).toHaveFocus());
  });

  it.each([
    [true, 'The sources’ outline is back.'],
    [false, 'The sources decide again, and none draws an outline now.'],
  ])('hands it back, and says what the place shows then (%s)', async (drawn, said) => {
    api.handOutlineBack.mockResolvedValue({ placeId: 16914, drawn });
    field({ ...NONE, outline_claimed: true });
    fireEvent.click(button('Use the sources’ outline'));
    expect(await screen.findByText(said)).toBeInTheDocument();
  });

  it('says why it could not', async () => {
    api.removeOutline.mockRejectedValue(new Error('This outline is all that puts the place on the map.'));
    field(HIRAH);
    fireEvent.click(button('Remove the outline'));
    expect(await screen.findByText(/all that puts the place on the map/)).toBeInTheDocument();
    expect(screen.queryByText('The outline is removed.')).toBeNull();
  });
});
