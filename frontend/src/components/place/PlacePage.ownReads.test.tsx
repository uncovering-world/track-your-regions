/**
 * What an open card reads from the place's own reads rather than the region's
 * (#657): the region's list and its batch of pins carry what a row and a pin
 * draw, and the card writes its paragraph, with its credit, and the region path
 * under a place outside the region from the reads it waited for. Prehistoric
 * Pile Dwellings around the Alps on Switzerland's list, one part in the region
 * and one in Lombardy. A read that failed is said on the card, with a way to
 * ask again, and never drawn as an answer that had nothing to say. A place read
 * from an OpenStreetMap object carries the map's credit from the same read.
 */

import { beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  fetchExperience, fetchExperienceLocations,
  type Experience, type ExperienceLocationDetail, type ExperienceLocation,
} from '../../api/experiences';
import { queryKeys } from '../../api/queryKeys';
import { HoverProvider } from '../../hooks/useHoverContext';
import { preloadCardImage } from '../../utils/imagePreload';
import { PlacePage } from './PlacePage';
import { partsCode } from './partsCode';

beforeAll(() => partsCode.ask());

// The card's "See it in 2009" flies through the map's context, which these cards are rendered without.
vi.mock('../../hooks/useExperienceContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../hooks/useExperienceContext')>()),
  useExperienceContext: () => ({ getExperienceById: () => undefined, triggerFlyTo: () => {} }),
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: false, user: null }) }));
vi.mock('../shared/PlaceLink', () => ({ PlaceLink: ({ place }: { place: { name: string } }) => <a href="#whole">{place.name}</a> }));
// The two own reads, asked only where a case leaves them unanswered.
vi.mock('../../api/experiences', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/experiences')>()),
  fetchExperience: vi.fn(),
  fetchExperienceLocations: vi.fn(),
}));
const mockedDetails = vi.mocked(fetchExperience);
const mockedPlaces = vi.mocked(fetchExperienceLocations);

const SWITZERLAND = 2433;
const SITE = 1363;
const PARAGRAPH = 'Remains of prehistoric pile-dwelling settlements in and around the Alps.';

const SITE_ROW = {
  id: SITE, name: 'Prehistoric Pile Dwellings around the Alps', subtitle: null, kind_id: 1, type: 'cultural',
  location_count: 2, leaf_count: 2, kinds: [], has_parts: true, cast_group: false, image_url: null, image_credit: null,
} as unknown as Experience;

/** A part as the region's batch draws it: no path, no claims, no article. */
const pin = (id: number, name: string, inRegion: boolean): ExperienceLocation => ({
  id, experience_id: SITE, name, external_ref: null, longitude: 8.6, latitude: 47.4, approximate: null,
  in_region: inRegion, image_url: null, image_credit: null,
});

const PINS = [pin(101, 'Zürich-Enge Alpenquai', true), pin(102, 'Lagozza di Besnate', false)];

/** The same part as the object's own read writes it, asked about Switzerland. */
const written = (location: ExperienceLocation, regionPath: string): ExperienceLocationDetail => ({
  ...location, curated_fields: [], wikipedia_url: null, website: null, region_path: regionPath, description: null,
  wikidata_item: null, is_part: true, unread: false, refused: false, joined_list: null,
});

function card(client: QueryClient, onCurate?: () => void, cardWaits = false, row: Experience = SITE_ROW) {
  const page = (shown: Experience, waits: boolean) => (
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <HoverProvider>
          <PlacePage
            experience={shown}
            cardWaits={waits}
            locations={PINS}
            locationsResolved
            isLocationVisited={() => false}
            locationRefs={{ current: new Map() }}
            showCheckbox={false}
            regionId={SWITZERLAND}
            onTogglePlace={() => {}}
            onToggleAllLocations={() => {}}
            onLocationVisitedToggle={() => {}}
            onLocationHover={() => {}}
            onCurate={onCurate}
          />
        </HoverProvider>
      </QueryClientProvider>
    </MemoryRouter>
  );
  const view = render(page(row, cardWaits));
  return { cardCame: (shown: Experience) => { view.rerender(page(shown, false)); } };
}

/** The site's own read, as the card waits for it. */
const DETAILS = {
    id: SITE, subtitle: null, description: PARAGRAPH, description_source: 'unesco', description_adapted: false,
    metadata: null, time: { stood: [], sited: [], used: [], founded: null, ruined: [], secular: [], kinds: [] }, commemorates: [], depicts: [], makers: [],
    kinds: [], regions: [], lies_within: [], holds_within: [], replaced_by: [], replaces: [], part_of: null, closure: null, season: null, part_closures: [], part_seasons: [], date_inscribed: null, joined_list: null, area_km2: null,
};

/** Its places, asked about Switzerland. */
const PLACES = {
  experienceId: SITE, locations: [written(PINS[0], 'Europe > Switzerland > Zürich'), written(PINS[1], 'Europe > Italy > Lombardia')],
};

/** A client holding what the card's readiness gate waited for, or, for a read named in `unanswered`, nothing of it. */
function answeredClient(unanswered: ReadonlyArray<'details' | 'places'> = []): QueryClient {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  if (!unanswered.includes('details')) client.setQueryData(queryKeys.experience.one(SITE), DETAILS);
  client.setQueryData(queryKeys.experience.contents(SITE), { treasures: [], total: 0, noLonger: [] });
  if (!unanswered.includes('places')) client.setQueryData(queryKeys.experience.locationsIn(SITE, SWITZERLAND), PLACES);
  return client;
}

/** The note a failed read leaves, found by its words, and its Try again. */
async function tryAgainOn(words: string): Promise<void> {
  const note = (await screen.findByText(words)).closest('[role="alert"]') as HTMLElement;
  fireEvent.click(within(note).getByRole('button', { name: 'Try again' }));
}

describe("an open card's own reads (#657)", () => {
  it("writes the place's paragraph from its own read, with UNESCO's credit", () => {
    card(answeredClient());
    expect(screen.getByText(PARAGRAPH)).toBeInTheDocument();
    expect(screen.getByText('Text:', { exact: false })).toHaveTextContent('UNESCO World Heritage Centre');
  });

  it('opens once: not before the line and the picture its list left out have come (#3718)', () => {
    card(answeredClient(), undefined, true);
    expect(screen.getByTestId('place-on-its-way')).toBeInTheDocument();
    expect(screen.queryByText(PARAGRAPH)).toBeNull();
  });

  it('keeps the room of a picture that is late, at its own shape, and gives it back once it has come or failed (#3718)', () => {
    vi.useFakeTimers();
    try {
      // Opened on a slow line: the page waits a second and a half, then opens with what it has.
      card(answeredClient(), undefined, false, {
        ...SITE_ROW, image_shape: 1.5, image_url: 'http://commons.wikimedia.org/wiki/Special:FilePath/Pile_dwellings.jpg',
      });
      act(() => { vi.advanceTimersByTime(2000); });
      const picture = screen.getByRole('img', { name: SITE_ROW.name });
      const room = picture.closest('[data-picture-room]');
      expect(room).toHaveStyle({ aspectRatio: '1.5' });
      fireEvent.load(picture);
      expect(document.querySelector('[data-picture-room]')).toBeNull();
      fireEvent.error(picture);
      expect(screen.queryByRole('img', { name: SITE_ROW.name })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the room of a picture that came ahead of the page until the browser has drawn it, no higher than the picture is (#3692)', async () => {
    const probes: { onload: () => void; naturalWidth: number; naturalHeight: number }[] = [];
    vi.stubGlobal('Image', class { onload = () => {}; naturalWidth = 960; naturalHeight = 320; constructor() { probes.push(this); } });
    try {
      preloadCardImage('http://commons.wikimedia.org/wiki/Special:FilePath/Came_ahead.jpg');
      await act(async () => { probes[0].onload(); });
      card(answeredClient(), undefined, false, { ...SITE_ROW, image_shape: 1.5, image_url: 'http://commons.wikimedia.org/wiki/Special:FilePath/Came_ahead.jpg' });
      const picture = await screen.findByRole('img', { name: SITE_ROW.name });
      expect(picture.closest('[data-picture-room]')).toHaveStyle({ aspectRatio: '3', width: '960px' });
      fireEvent.load(picture);
      expect(document.querySelector('[data-picture-room]')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps room for a picture whose address is still being read, and none for a place without one', () => {
    vi.useFakeTimers();
    try {
      const { cardCame } = card(answeredClient(), undefined, true, { ...SITE_ROW, has_picture: true });
      act(() => { vi.advanceTimersByTime(2000); });
      expect(document.querySelectorAll('[data-picture-room]')).toHaveLength(1);
      // The credit comes with the address, and its line stays for a picture that asks for none.
      cardCame({
        ...SITE_ROW, has_picture: true, image_url: 'http://commons.wikimedia.org/wiki/Special:FilePath/Pile_dwellings.jpg',
        image_credit: { license: 'Public domain' } as Experience['image_credit'],
      });
      const caption = screen.getByRole('img', { name: SITE_ROW.name }).closest('figure')!.querySelector('figcaption')!;
      expect(caption).toBeEmptyDOMElement();
      expect(caption).toHaveStyle({ minHeight: '1lh' });
      cleanup();
      card(answeredClient(), undefined, true, { ...SITE_ROW, has_picture: false });
      act(() => { vi.advanceTimersByTime(2000); });
      expect(screen.getByText(PARAGRAPH)).toBeInTheDocument();
      expect(document.querySelector('[data-picture-room]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['keeps the room of a line the list left to be read', undefined, 1],
    ['keeps none for a place known to have no line', null, 0],
  ])('%s', (_what, subtitle, lines) => {
    card(answeredClient(), undefined, true, { ...SITE_ROW, subtitle } as Experience);
    const heading = screen.getByRole('heading', { name: SITE_ROW.name });
    expect(heading.parentElement!.querySelectorAll(':scope > p[aria-hidden]')).toHaveLength(lines);
  });

  it('writes where a part outside the region lies from the read asked about the region', () => {
    card(answeredClient());
    expect(screen.getByText('1 outside region')).toBeInTheDocument();
    expect(screen.getByText(/Lombardia/)).toBeInTheDocument();
  });
});

describe('when the place joined the World Heritage List (#3560)', () => {
  it.each([
    ['Inscribed: 2011', { date_inscribed: '2011' }],
    ['Joined the World Heritage List in 2024, after the site', { joined_list: { year: 2024, with_site: false } }],
  ])('reads "%s"', (words, details) => {
    const client = answeredClient();
    client.setQueryData(queryKeys.experience.one(SITE), { ...DETAILS, ...details });
    card(client);
    expect(screen.getByText(words)).toBeInTheDocument();
  });
});

describe('the address on the page (ADR-0312)', () => {
  it('is a line of its own', () => {
    const client = answeredClient();
    client.setQueryData(queryKeys.experience.one(SITE), { ...DETAILS, address: { text: 'Säulengasse 3', from_map: true } });
    card(client);
    expect(screen.getByText('Säulengasse 3')).toBeInTheDocument();
  });
});

describe("a curator's open card (#2618)", () => {
  // A site is a part of another only by a curator's word; the line is any part's.
  const WHOLE = { id: 7, name: 'Lakes of the Alps', places: 3, listed: true, kind_id: 1, regions: [] };

  it('names the whole and offers Curate, and no control that edits its parts', async () => {
    const onCurate = vi.fn();
    const client = answeredClient();
    client.setQueryData(queryKeys.experience.one(SITE), { ...DETAILS, part_of: WHOLE });
    card(client, onCurate);
    expect(screen.getByText(WHOLE.name, { exact: false })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /to a whole|part to it|Take out/ })).not.toBeInTheDocument();
    expect(client.getQueryState(queryKeys.curation.placeParts(SITE))).toBeUndefined();
    fireEvent.click(screen.getByText('Curate'));
    expect(onCurate).toHaveBeenCalledOnce();
  });
});

describe("an open card whose own read failed (#657)", () => {
  const DETAILS_FAILED = "This place's details did not load, so its description, dates and links are missing here.";
  const PLACES_FAILED = 'The regions and articles of its places did not load, so they are not shown here.';

  it('says the details did not load, and writes the paragraph once Try again reads it', async () => {
    mockedDetails.mockReset();
    mockedDetails.mockRejectedValueOnce(new Error('502'));
    mockedDetails.mockResolvedValue(DETAILS as never);
    card(answeredClient(['details']));

    await tryAgainOn(DETAILS_FAILED);

    expect(await screen.findByText(PARAGRAPH)).toBeInTheDocument();
    expect(screen.queryByText(DETAILS_FAILED)).not.toBeInTheDocument();
  });

  it("says the places' regions did not load, and writes Lombardia once Try again reads them", async () => {
    mockedPlaces.mockReset();
    mockedPlaces.mockRejectedValueOnce(new Error('502'));
    mockedPlaces.mockResolvedValue(PLACES as never);
    card(answeredClient(['places']));

    // The parts still stand, from the region's batch, without a path to write.
    expect(await screen.findByText(PLACES_FAILED)).toBeInTheDocument();
    expect(screen.getByText('Lagozza di Besnate')).toBeInTheDocument();
    expect(screen.queryByText(/Lombardia/)).not.toBeInTheDocument();

    await tryAgainOn(PLACES_FAILED);

    expect(await screen.findByText(/Lombardia/)).toBeInTheDocument();
    expect(screen.queryByText(PLACES_FAILED)).not.toBeInTheDocument();
  });

  it('says nothing failed where both reads answered, an empty paragraph included', async () => {
    const client = answeredClient();
    client.setQueryData(queryKeys.experience.one(SITE), { ...DETAILS, description: null, description_source: null });
    card(client);
    expect(screen.getByText('Lagozza di Besnate')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });
});

describe('what the card owes OpenStreetMap (ADR-0059, ADR-0277)', () => {
  const credits = (details: object) => {
    const client = answeredClient();
    client.setQueryData(queryKeys.experience.one(SITE), { ...DETAILS, ...details });
    card(client);
    return screen.queryAllByRole('link', { name: '© OpenStreetMap contributors' });
  };

  it('credits a place that is itself an object of the map, once', () => {
    const [credit, ...others] = credits({ external_id: 'node/12853567920' });
    expect(credit).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright');
    expect(others).toEqual([]);
  });

  it('leaves the credit to the extent line where the place has one', () => {
    expect(credits({ external_id: 'node/12853567920', area_km2: 0.056761 })).toHaveLength(1);
    expect(screen.getByText(/Extent 5.7 ha/)).toBeInTheDocument();
  });

  it('credits nothing on a place read from elsewhere', () => {
    expect(credits({ external_id: '1363' })).toEqual([]);
  });
});
