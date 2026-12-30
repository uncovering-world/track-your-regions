/**
 * One part of a serial object on its own card (#1271), on Prehistoric Pile
 * Dwellings around the Alps: Riesi has its own picture, description and
 * Wikidata item; Spitz has none of them and shows the whole site's picture,
 * said to be the site's.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../api/experiences', () => ({ fetchExperienceLocations: vi.fn() }));
const details = vi.hoisted(() => ({
  metadata: { unescoUrl: 'https://whc.unesco.org/en/list/1363' } as Record<string, unknown>,
  websites: undefined as { url: string; languages: string[] }[] | undefined,
  /** What the read says of a work cast more than once. */
  cast: undefined as { cast_group: boolean; cast_museums: { id: number; name: string }[] } | undefined,
  /** The places whose own read was asked for. */
  asked: [] as number[],
}));
vi.mock('../../api/experienceCardQueries', () => ({
  experienceDetailsQuery: (id: number) => ({
    queryKey: ['experience', id],
    queryFn: async () => {
      details.asked.push(id);
      return { id, metadata: details.metadata, websites: details.websites, date_inscribed: '2011', joined_list: null, ...details.cast };
    },
  }),
}));

vi.mock('./lazyVisitTrips', () => ({
  LazyTripsSection: ({ visitOf }: { visitOf: { id: number } }) => <div>Trips of place {visitOf.id}</div>,
  LazyVisitDateLine: () => null,
}));

vi.mock('./PlaceSidesOnCard', () => ({
  PlaceSidesOnCard: ({ placeId, worldViewId }: { placeId: number; worldViewId?: number }) => (
    <div>Sides of place {placeId} in view {String(worldViewId)}</div>
  ),
}));

import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import { PointCard } from './PointCard';
import { fetchExperienceLocations } from '../../api/experiences';

const mockedLocations = fetchExperienceLocations as unknown as ReturnType<typeof vi.fn>;

const SITE = {
  id: 418,
  name: 'Prehistoric Pile Dwellings around the Alps',
  image_url: 'https://commons.wikimedia.org/wiki/Special:FilePath/Pfahlbauten_Unteruhldingen_2005_05.jpg',
  image_credit: { author: 'Gerhard Schauber', license: 'Public domain', licenseUrl: null, detailsUrl: null },
};

/** One of the site's pins, keyed by its part's place (ADR-0232 decision 3). */
function point(over: Record<string, unknown>) {
  const id = (over.id as number | undefined) ?? 0;
  return {
    id, experience_id: 418, name: null, external_ref: null, latitude: 47.3, longitude: 8.2, approximate: null,
    curated_fields: [], in_region: true,
    image_url: null, image_credit: null, description: null, wikidata_item: null, wikipedia_url: null,
    is_part: true, unread: false, joined_list: null,
    ...over,
  };
}

// A part's pin is the part's own place, which holds the traveller's visit and its trips.
const RIESI = point({
  id: 8189, name: 'Riesi', external_ref: '1363-002',
  image_url: 'https://commons.wikimedia.org/wiki/Special:FilePath/KAAG_Nachlass_Bosch_Seengen-Riesi_005.jpg',
  image_credit: { author: 'Kantonsarchäologie Aargau', license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: null },
  description: 'archaeological site in Seengen in the canton of Aargau, Switzerland',
  wikidata_item: 'Q3477679',
  wikipedia_url: 'https://en.wikipedia.org/wiki/Riesi_(Seengen)',
  joined_list: { year: 2011, with_site: true },
});
const SPITZ = point({ id: 8192, name: 'Spitz', external_ref: '1363-010' });
const UNREAD = point({ id: 9999, name: 'Unread', external_ref: '1363-099', unread: true });

function renderCard(pointId: number, extra: Partial<Parameters<typeof PointCard>[0]> = {}) {
  const handlers = { onBack: vi.fn(), onOpenPoint: vi.fn(), onPointGone: vi.fn() };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PointCard object={SITE} pointId={pointId} {...handlers} {...extra} />
    </QueryClientProvider>,
  );
  return handlers;
}

beforeEach(() => {
  details.metadata = { unescoUrl: 'https://whc.unesco.org/en/list/1363' };
  details.websites = undefined;
  details.cast = undefined;
  details.asked = [];
  mockedLocations.mockReset();
  mockedLocations.mockResolvedValue({
    experienceId: 418, experienceName: SITE.name, totalLocations: 3, regionId: null,
    locations: [point({ id: 8188, name: 'See', external_ref: '1363-061' }), RIESI, SPITZ, UNREAD],
  });
});

describe('PointCard', () => {
  it("shows a curator's way into the part beside its name, and nobody else one", async () => {
    renderCard(8189, { curate: label => <button>Curate {label}</button> });
    expect(await screen.findByRole('button', { name: 'Curate Riesi' })).toBeInTheDocument();
    cleanup();
    renderCard(8189);
    await screen.findByRole('heading', { name: 'Riesi' });
    expect(screen.queryByRole('button', { name: /Curate/ })).toBeNull();
  });

  it("shows a part's own picture, credit, description and links, and names its object", async () => {
    renderCard(8189);
    expect(await screen.findByRole('heading', { name: 'Riesi' })).toBeInTheDocument();
    expect(screen.getByText('1363-002')).toBeInTheDocument();
    expect(screen.getByText(/Kantonsarchäologie Aargau/)).toBeInTheDocument();
    expect(screen.getByText('archaeological site in Seengen in the canton of Aargau, Switzerland')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Wikidata Q3477679' })).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q3477679');
    // The article a run stored for the part itself (#1963), never the site's.
    expect(screen.getByRole('link', { name: 'Wikipedia' })).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/Riesi_(Seengen)');
    expect(await screen.findByRole('link', { name: 'UNESCO page' }))
      .toHaveAttribute('href', 'https://whc.unesco.org/en/list/1363');
    // The steps count the parts a visitor sees, not the unread one a curator would.
    expect(screen.getByText('2 of 3')).toBeInTheDocument();
    expect(screen.queryByText(/whole site's picture/)).not.toBeInTheDocument();
  });

  it("says when the part joined the World Heritage List, never the site's inscription, and asks for no place of its own (#3560)", async () => {
    renderCard(8189);
    await screen.findByRole('heading', { name: 'Riesi' });
    // Drawn with the card: nothing arrives after it to push the rows below.
    expect(screen.getByText('Joined the World Heritage List in 2011, with the site')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'UNESCO page' })).toBeInTheDocument();
    expect(screen.queryByText(/Inscribed/)).not.toBeInTheDocument();
    expect(details.asked).toEqual([418]);
  });

  it("writes the part's own dates, and nothing where it holds none (#3737)", async () => {
    const built = { from: { year: 1954, month: null, day: null, span: null, circa: false, opening: false }, ended: false, until: null, ending: null };
    mockedLocations.mockResolvedValue({
      experienceId: 418, experienceName: SITE.name, totalLocations: 2, regionId: null,
      locations: [{ ...RIESI, time: { stood: [built], sited: [], used: [], founded: null, ruined: [], secular: [], kinds: [] } }, SPITZ],
    });
    renderCard(8189);
    expect(await screen.findByText('Built in 1954.')).toBeInTheDocument();
    cleanup();
    renderCard(8192);
    await screen.findByRole('heading', { name: 'Spitz' });
    expect(screen.queryByText(/Built in/)).not.toBeInTheDocument();
  });

  it("leaves out another kind's end of the building on a famous person's place (ADR-0293 decision 8)", async () => {
    const until = { year: 1944, month: null, day: null, span: null, circa: false };
    const gone = { from: null, ended: true, until, ending: 'destroyed' };
    const time = { stood: [], sited: [], used: [], founded: null, ruined: [], secular: [], kinds: [{ kind_id: 6, periods: [gone] }] };
    const asked = (kinds: number[]) => mockedLocations.mockResolvedValue({
      experienceId: 418, experienceName: SITE.name, totalLocations: 1, regionId: null, locations: [{ ...RIESI, time, kind_ids: kinds }],
    });
    asked([6]);
    renderCard(8189);
    expect(await screen.findByText(/Destroyed in 1944/)).toBeInTheDocument();
    cleanup();
    asked([6, FAMOUS_PEOPLES_PLACES_KIND_ID]);
    renderCard(8189);
    await screen.findByRole('heading', { name: 'Riesi' });
    expect(screen.queryByText(/Destroyed/)).not.toBeInTheDocument();
  });

  it('takes the focus on its name where it is asked to, and only then', async () => {
    renderCard(8189, { takesFocus: true });
    expect(await screen.findByRole('heading', { name: 'Riesi' })).toHaveFocus();
  });

  it('leaves the focus alone where it is not asked to take it', async () => {
    renderCard(8189);
    await screen.findByRole('heading', { name: 'Riesi' });
    expect(document.body).toHaveFocus();
  });

  it('offers no step while the parts it goes through are not known', async () => {
    renderCard(8189, { stepsPending: true });
    await screen.findByRole('heading', { name: 'Riesi' });
    expect(screen.getByRole('button', { name: 'Next place' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Previous place' })).toBeDisabled();
  });

  it('says nothing of the List on a part whose year is not known (#3560)', async () => {
    renderCard(8192);
    await screen.findByRole('heading', { name: 'Spitz' });
    expect(await screen.findByRole('link', { name: 'UNESCO page' })).toBeInTheDocument();
    expect(screen.queryByText(/World Heritage List|Inscribed/)).not.toBeInTheDocument();
  });

  it('offers no article for a part with an item and none stored, rather than a guess at one (#1964)', async () => {
    // A part a curator confirmed before the article was read with its item.
    const bourg = point({ id: 8195, name: 'Bourg', external_ref: '1363-016', wikidata_item: 'Q2108010' });
    mockedLocations.mockResolvedValue({
      experienceId: 418, experienceName: SITE.name, totalLocations: 2, regionId: null, locations: [RIESI, bourg],
    });
    renderCard(8195);
    expect(await screen.findByRole('link', { name: 'Wikidata Q2108010' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Wikipedia/ })).not.toBeInTheDocument();
  });

  it('names the language of a stored article that is not in English (#1964)', async () => {
    // A pile dwelling on Lake Constance whose article is in German alone.
    const article = 'https://de.wikipedia.org/wiki/Hornstaad-H%C3%B6rnle';
    const hornstaad = point({ id: 8196, name: 'Hornstaad-Hörnle', wikipedia_url: article });
    mockedLocations.mockResolvedValue({
      experienceId: 418, experienceName: SITE.name, totalLocations: 2, regionId: null, locations: [RIESI, hornstaad],
    });
    renderCard(8196);
    expect(await screen.findByRole('link', { name: 'Wikipedia (Deutsch)' })).toHaveAttribute('href', article);
  });

  it('offers no article for a part with no item and none stored', async () => {
    renderCard(8188);
    expect(await screen.findByRole('heading', { name: 'See' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Wikipedia' })).not.toBeInTheDocument();
  });

  it("links the part's own website before the whole site's, and the site's where the part has none (#3650)", async () => {
    details.metadata = { website: 'https://palafittes.example/' };
    const own = point({ id: 8197, name: 'Unteruhldingen', website: 'https://www.pfahlbauten.de/' });
    mockedLocations.mockResolvedValue({
      experienceId: 418, experienceName: SITE.name, totalLocations: 2, regionId: null, locations: [RIESI, own],
    });
    renderCard(8197);
    expect(await screen.findByRole('link', { name: 'Official website' })).toHaveAttribute('href', 'https://www.pfahlbauten.de/');
    cleanup();
    renderCard(8189);
    expect(await screen.findByRole('link', { name: 'Official website' })).toHaveAttribute('href', 'https://palafittes.example/');
  });

  it("opens the part's website in the reader's language, and the site's where the part has none (#1799)", async () => {
    // Without a provider a reader reads English (`useReadingLanguages`).
    details.metadata = { website: 'https://palafittes.example/' };
    details.websites = [{ url: 'https://palafittes.example/', languages: ['fr'] }, { url: 'https://palafittes.example/en', languages: ['en'] }];
    const websites = [{ url: 'https://www.pfahlbauten.de/', languages: ['de'] }, { url: 'https://www.pfahlbauten.de/en/', languages: ['en'] }];
    const own = point({ id: 8197, name: 'Unteruhldingen', website: 'https://www.pfahlbauten.de/', websites });
    mockedLocations.mockResolvedValue({ locations: [own, point({ id: 8198, name: 'Riesi' })] });
    renderCard(8197);
    expect(await screen.findByRole('link', { name: 'Official website' })).toHaveAttribute('href', 'https://www.pfahlbauten.de/en/');
    cleanup();
    renderCard(8198);
    expect(await screen.findByRole('link', { name: 'Official website' })).toHaveAttribute('href', 'https://palafittes.example/en');
  });

  it('offers no official website that is a World Heritage Centre page under another scheme (#1851)', async () => {
    details.metadata = { unescoUrl: 'https://whc.unesco.org/en/list/1363', website: 'http://whc.unesco.org/en/list/1363' };
    renderCard(8189);
    expect(await screen.findByRole('link', { name: 'UNESCO page' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /official website/i })).not.toBeInTheDocument();
  });

  it("hands the part's own point to a maps app (#1194)", async () => {
    renderCard(8189);
    expect(await screen.findByRole('heading', { name: 'Riesi' })).toBeInTheDocument();
    // jsdom is no Apple or Android device, so the link is OpenStreetMap's.
    expect(screen.getByRole('link', { name: 'OpenStreetMap' }))
      .toHaveAttribute('href', 'https://www.openstreetmap.org/?mlat=47.3&mlon=8.2#map=17/47.3/8.2');
    expect(screen.getByRole('link', { name: 'Google Maps' }))
      .toHaveAttribute('href', 'https://www.google.com/maps/search/?api=1&query=47.3,8.2');
  });

  it("shows the whole site's picture, said to be the site's, for a part with none", async () => {
    renderCard(8192);
    expect(await screen.findByRole('heading', { name: 'Spitz' })).toBeInTheDocument();
    expect(screen.getByText("The whole site's picture. This place has none of its own")).toBeInTheDocument();
    // The site's picture is public domain, which asks for no credit (ADR-0182).
    expect(screen.queryByText(/Gerhard Schauber/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Wikidata/ })).not.toBeInTheDocument();
  });

  it("calls a cast one of the work's casts, counting one among a museum's works, and never a part of a site", async () => {
    details.cast = { cast_group: true, cast_museums: [{ id: 21831, name: 'Musée Rodin (Paris)' }] };
    renderCard(8192);
    // Three pins a visitor sees, and the museum's.
    expect(await screen.findByText(/^One of 4 casts of/)).toBeInTheDocument();
    expect(screen.getByText('A picture of the work. This cast has none of its own')).toBeInTheDocument();
    expect(screen.queryByText(/Part of|whole site|3 places/)).not.toBeInTheDocument();
  });

  it("mounts a fresh picture when the card steps to another part, so the last part's photograph is not drawn under it (#844)", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const card = (pointId: number) => (
      <QueryClientProvider client={client}>
        <PointCard object={SITE} pointId={pointId} onBack={vi.fn()} onOpenPoint={vi.fn()} onPointGone={vi.fn()} />
      </QueryClientProvider>
    );
    const { rerender } = render(card(8189));
    const riesi = await screen.findByRole('img', { name: 'Riesi' });

    rerender(card(8192));
    const spitz = await screen.findByRole('img', { name: 'Spitz' });
    expect(spitz).not.toBe(riesi);
    expect(riesi).not.toBeInTheDocument();
  });

  it('steps to the next part and back to the object', async () => {
    const { onOpenPoint, onBack } = renderCard(8189);
    await screen.findByRole('heading', { name: 'Riesi' });
    fireEvent.click(screen.getByRole('button', { name: 'Next place' }));
    expect(onOpenPoint).toHaveBeenCalledWith(8192, 'Spitz');
    expect(screen.getByRole('button', { name: 'Next place' })).not.toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Previous place' }));
    expect(onOpenPoint).toHaveBeenCalledWith(8188, 'See');
    fireEvent.click(screen.getAllByRole('button', { name: SITE.name })[0]);
    expect(onBack).toHaveBeenCalled();
  });

  it('says a part the object does not hold is gone, once the points have answered', async () => {
    const { onPointGone } = renderCard(4242);
    await waitFor(() => expect(onPointGone).toHaveBeenCalled());
  });

  it('opens an unread part for the curator it was served to, marked, and steps only through what visitors see', async () => {
    const { onPointGone } = renderCard(9999, { visited: { isVisited: false, onToggle: vi.fn() } });
    expect(await screen.findByRole('heading', { name: 'Unread' })).toBeInTheDocument();
    expect(screen.getByText(/Not published yet/)).toBeInTheDocument();
    expect(screen.getByText('3 places')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next place' })).toBeDisabled();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(onPointGone).not.toHaveBeenCalled();
  });

  it("records the visitor's own visit to the part", async () => {
    const onToggle = vi.fn();
    renderCard(8189, { visited: { isVisited: false, onToggle } });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'I have been to Riesi' }));
    expect(onToggle).toHaveBeenCalled();
  });

  it("lists the traveller's trips to the part's own place, not the site's (#2120)", async () => {
    renderCard(8189, { visited: { isVisited: true, onToggle: vi.fn() } });
    expect(await screen.findByText('Trips of place 8189')).toBeInTheDocument();
  });

  it('lists no trips for a visitor who is not signed in, nor on an unread part', async () => {
    renderCard(8189);
    await screen.findByText('Riesi');
    renderCard(9999, { visited: { isVisited: false, onToggle: vi.fn() } });
    await screen.findByText('Unread');
    expect(screen.queryByText(/^Trips of place/)).not.toBeInTheDocument();
  });

  it("asks which side of the part's own place the traveller was on, in the world view on screen (#2892)", async () => {
    renderCard(8189, { visited: { isVisited: true, onToggle: vi.fn() }, sidesIn: 5 });
    expect(await screen.findByText('Sides of place 8189 in view 5')).toBeInTheDocument();
  });

  it('asks no side of a visitor who is not signed in, nor on an unread part', async () => {
    renderCard(8189, { sidesIn: 5 });
    await screen.findByText('Riesi');
    renderCard(9999, { visited: { isVisited: false, onToggle: vi.fn() }, sidesIn: 5 });
    await screen.findByText('Unread');
    expect(screen.queryByText(/^Sides of place/)).not.toBeInTheDocument();
  });

  it('holds the visit while a visit write of the traveller is on its way (#2120)', async () => {
    renderCard(8189, { visited: { isVisited: false, onToggle: vi.fn(), disabled: true } });
    expect(await screen.findByRole('checkbox', { name: 'I have been to Riesi' })).toBeDisabled();
  });
});
