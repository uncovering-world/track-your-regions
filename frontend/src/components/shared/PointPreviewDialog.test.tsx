/**
 * The one dialog a place is looked at in, and the pin it hands a curator where a
 * caller offers the correction.
 *
 * Two things are worth pinning. A caller that passes no `correction` gets the look it
 * always got — the map and nothing else — because the object's own coordinate and a
 * reader's place open here too. And with a `correction` the dialog opens *on* the form,
 * with no read-only map beside it: that is the one-WebGL-context rule the docblock is
 * built on, and the one-mode rule: a correction is a form, never a form beside a map. The map and the form
 * are stubbed — neither mounts in happy-dom, and what this test is about is which of them
 * is asked for.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render as renderPlain, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import * as webgl from '../../utils/webgl';

/**
 * What the mocked map hands `onLoad`: the map the framing rule is asked to
 * move, and the screen the labels are laid out on, at a zoom where a metre is
 * about a pixel (`PinsOnMap`).
 */
const THE_MAP = {
  id: 'the-map',
  project: ([lng, lat]: [number, number]) => ({ x: lng * 100_000, y: -lat * 100_000 }),
  on: () => undefined,
  off: () => undefined,
};

vi.mock('react-map-gl/maplibre', async () => {
  const { useEffect } = await import('react');
  function MapGL({ children, onLoad }: { children?: React.ReactNode; onLoad?: (event: { target: unknown }) => void }) {
    useEffect(() => { onLoad?.({ target: THE_MAP }); }, [onLoad]);
    return <div data-testid="the-map">{children}</div>;
  }
  return {
  default: MapGL,
  Marker: ({ children, anchor }: { children?: React.ReactNode; anchor?: string }) => (
    <span data-testid="the-marker" data-anchor={anchor}>{children}</span>
  ),
  Source: ({ children, id, data }: { children?: React.ReactNode; id: string; data: GeoJSON.Feature<GeoJSON.LineString> }) => (
    id === 'point-dialog-extent'
      ? <span data-testid="the-outlines">{children}</span>
      : <span data-testid="the-line" data-coordinates={JSON.stringify(data.geometry.coordinates)}>{children}</span>
  ),
  Layer: () => null,
  };
});

vi.mock('../../utils/mapUtils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/mapUtils')>()),
  frameGeoJson: vi.fn(),
}));

const { mockFetchExperience } = vi.hoisted(() => ({ mockFetchExperience: vi.fn() }));
vi.mock('../../api/experiences', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/experiences')>()),
  fetchExperience: mockFetchExperience,
}));

const NOTHING_THERE = { name: null, street: null, area: null, category: null, type: null, osmUrl: null };
const { mockPlaceAtPoint, mockArticlePoint } = vi.hoisted(() => ({ mockPlaceAtPoint: vi.fn(), mockArticlePoint: vi.fn() }));
vi.mock('../../api/geocode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/geocode')>()),
  fetchPlaceAtPoint: mockPlaceAtPoint,
  fetchArticlePoint: mockArticlePoint,
}));

vi.mock('./PointCorrection', () => ({
  PointCorrection: ({ onDone, onCancel }: { onDone: (m: string) => void; onCancel: () => void }) => (
    <div data-testid="the-form">
      <button onClick={() => onDone('Bilbao: the place moved 40 m north.')}>saved</button>
      <button onClick={onCancel}>back</button>
    </div>
  ),
}));

import { PointPreviewDialog } from './PointPreviewDialog';

/** The dialog reads its places' outlines through the query cache, as the card does. */
function render(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderPlain(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}
import { frameGeoJson } from '../../utils/mapUtils';

/**
 * Pair 350 on dev, 2026-11-01: Bisotun, the World Heritage site, and "Bisotūn",
 * the caravanserai at the foot of the rock, a component of The Persian
 * Caravanserai, 451 m apart.
 */
const BISOTUN = [
  { latitude: 34.3883, longitude: 47.4367, label: 'Bisotun (this card)', detail: 'World Heritage Sites' },
  { latitude: 34.3845, longitude: 47.4349, label: 'Bisotūn', detail: 'part of The Persian Caravanserai' },
];

const place = {
  placeId: 13211, experienceId: 1289, objectName: 'Bilbao Fine Arts Museum', name: null,
  latitude: 43.265974, longitude: -2.93785,
};

beforeEach(() => {
  vi.spyOn(webgl, 'isWebGLAvailable').mockReturnValue(true);
  vi.mocked(frameGeoJson).mockClear();
  mockPlaceAtPoint.mockReset().mockResolvedValue(NOTHING_THERE);
  mockArticlePoint.mockReset().mockResolvedValue({ article: null, coordinate: null });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('PointPreviewDialog', () => {
  it('is the look it always was where nothing is offered to correct', () => {
    render(<PointPreviewDialog open onClose={() => {}} name="Bilbao" latitude={43.27} longitude={-2.94} />);

    expect(screen.getByTestId('the-map')).toBeInTheDocument();
    // The pin and its label, which names the place.
    expect(screen.getAllByTestId('the-marker')).toHaveLength(2);
    expect(screen.queryByTestId('the-form')).toBeNull();
    expect(screen.queryByText(/Bilbao Fine Arts Museum/)).toBeNull();
  });

  it('draws a proposed move as both pins, the line between them and what the move is', () => {
    // Ephesus, run 146: the stored point and the one the run proposes are 158 m
    // apart, which two pairs of numbers say and only a map shows.
    render(
      <PointPreviewDialog
        open onClose={() => {}} name="Ephesus" latitude={37.939722} longitude={27.340833}
        movedTo={{ latitude: 37.94058, longitude: 27.33939 }}
      />,
    );

    // The stored pin, the proposed pin and the arrowhead on the line.
    expect(screen.getAllByTestId('the-marker')).toHaveLength(3);
    expect(screen.getByTestId('the-line')).toBeInTheDocument();
    expect(screen.getByText('37.9397, 27.3408 → 37.9406, 27.3394 · a proposed move of 158 m north-west')).toBeInTheDocument();
    // Named in the legend on the map and again in the rows of links under it.
    expect(screen.getAllByText('readers see')).toHaveLength(2);
    expect(screen.getAllByText('the run proposes')).toHaveLength(2);
  });

  it('joins an article\'s pin on the point a run proposes to that pin, rather than covering it (#2273)', async () => {
    // Monte San Giorgio, the run's 1.6 km move: an article stating the proposed point itself.
    mockArticlePoint.mockResolvedValue({
      article: 'https://en.wikipedia.org/wiki/Monte_San_Giorgio', coordinate: { latitude: 45.902, longitude: 8.923 },
    });
    render(
      <PointPreviewDialog
        open onClose={() => {}} name="Monte San Giorgio" latitude={45.8889} longitude={8.9139}
        movedTo={{ latitude: 45.902, longitude: 8.923 }} placesOf={[198]}
      />,
    );

    // The article's row arrives; on the map its label stands beside the proposed pin.
    expect(await screen.findAllByText('Wikipedia')).toHaveLength(2);
    // The stored pin, the proposed pin, the arrowhead and the article's label: no pin of its own.
    expect(screen.getAllByTestId('the-marker')).toHaveLength(4);
    expect(screen.getAllByText('the run proposes')).toHaveLength(2);
  });

  it('draws a move across the antimeridian across it, not round the world', () => {
    // Taveuni, Fiji, sits on the 180th meridian: a correction from one side to
    // the other is a kilometre or two, and a line between the raw longitudes
    // would run 359 degrees the other way, away from both pins.
    render(
      <PointPreviewDialog
        open onClose={() => {}} name="Taveuni" latitude={-16.85} longitude={179.99}
        movedTo={{ latitude: -16.85, longitude: -179.99 }}
      />,
    );

    const [[fromLon], [toLon]] = JSON.parse(screen.getByTestId('the-line').dataset.coordinates ?? '[]') as number[][];
    expect(fromLon).toBeCloseTo(179.99, 4);
    expect(toLon).toBeCloseTo(180.01, 6);
  });

  it('draws points that are not a move as labelled pins, with no arrow and no proposal (#2202)', () => {
    render(
      <PointPreviewDialog
        open onClose={() => {}} name="Bisotun and Bisotūn" latitude={34.3883} longitude={47.4367} pins={BISOTUN}
      />,
    );

    // Each pin and its label on the map; nothing drawn between them.
    expect(screen.getAllByTestId('the-marker')).toHaveLength(4);
    expect(screen.queryByTestId('the-line')).toBeNull();
    // Whose each pin is: on the map and in the row of links under it. What each place is,
    // in its row alone (#2273), and no legend over the labelled pins.
    expect(screen.getAllByText('Bisotun (this card)')).toHaveLength(2);
    expect(screen.getAllByText('Bisotūn')).toHaveLength(2);
    expect(screen.getAllByText('World Heritage Sites')).toHaveLength(1);
    expect(screen.getAllByText('part of The Persian Caravanserai')).toHaveLength(1);
    expect(screen.queryByText('the run proposes')).toBeNull();
    expect(screen.queryByText('readers see')).toBeNull();
    // The title says how the two stand to each other (the pass measured 451 m between the
    // places' nearest points; four decimals of each coordinate give a few metres more);
    // the coordinates are under the map.
    expect(screen.getByText(/^45\d m apart$/)).toBeInTheDocument();
    expect(screen.getByText('34.3845, 47.4349')).toBeInTheDocument();
  });

  it('frames every pin by the one framing rule once the map has loaded, above a region\'s ceiling', () => {
    render(
      <PointPreviewDialog
        open onClose={() => {}} name="Bisotun and Bisotūn" latitude={34.3883} longitude={47.4367} pins={BISOTUN}
      />,
    );

    expect(frameGeoJson).toHaveBeenCalledWith(
      THE_MAP,
      { type: 'MultiPoint', coordinates: [[47.4367, 34.3883], [47.4349, 34.3845]] },
      { padding: { top: 80, bottom: 100, left: 90, right: 90 }, duration: 0, maxZoom: 17 },
    );
  });

  it("draws the site's other places grey and named around the pins, never framing nor listing them (#3264)", () => {
    // Proposal 1507 on dev: Pinnacle Point Site Complex, line 1723-002 of a serial site, and Pinnacle Point
    // 47 m off; the site's other lines stand 394 km and 997 km away.
    const pinnacle = [
      { latitude: -34.208, longitude: 22.09, label: 'Pinnacle Point Site Complex' },
      { latitude: -34.207863, longitude: 22.089515, label: 'Pinnacle Point' },
    ];
    const around = [
      { placeId: 17607, name: 'Sibudu Cave', ref: '1723-003', latitude: -29.5226, longitude: 31.0859 },
      { placeId: 601, name: null, ref: '1723-001', latitude: -32.3868, longitude: 18.4527 },
    ];
    render(
      <PointPreviewDialog
        open onClose={() => {}} name="2 places at Pinnacle Point" latitude={-34.208} longitude={22.09} pins={pinnacle} sitePlaces={[around]}
      />,
    );

    // On the map once each, by its name or its reference, and in no row under it.
    expect(screen.getAllByText('Sibudu Cave')).toHaveLength(1);
    expect(screen.getAllByText('1723-001')).toHaveLength(1);
    expect(screen.queryByText('-29.5226, 31.0859')).toBeNull();
    expect(screen.getByText(/The site’s other places\. Zoom out to see those farther off\./)).toBeInTheDocument();
    // The frame holds the pair alone.
    expect(frameGeoJson).toHaveBeenCalledWith(
      THE_MAP,
      { type: 'MultiPoint', coordinates: [[22.09, -34.208], [22.089515, -34.207863]] },
      expect.anything(),
    );
  });

  it("names the sites' other places where the group's places are components of two sites", () => {
    render(
      <PointPreviewDialog
        open onClose={() => {}} name="Bisotun and Bisotūn" latitude={34.3883} longitude={47.4367} pins={BISOTUN}
        sitePlaces={[
          [{ placeId: 1, name: 'Taq-e Bostan', ref: null, latitude: 34.3874, longitude: 47.1323 }],
          [{ placeId: 2, name: 'Behistun Inscription', ref: null, latitude: 34.3905, longitude: 47.4363 }],
        ]}
      />,
    );
    expect(screen.getByText(/The sites’ other places\. Zoom out to see those farther off\./)).toBeInTheDocument();
  });

  it("hangs a pin's label off the grey dot of a site's place under it (#3264)", () => {
    // A component 20 m south of the caravanserai, where its label would hang: the label goes above.
    const under = { placeId: 3, name: 'A line under the pin', ref: null, latitude: 34.3843, longitude: 47.4349 };
    const labelled = (sitePlaces: readonly (readonly typeof under[])[]) => {
      const { unmount } = render(
        <PointPreviewDialog
          open onClose={() => {}} name="Bisotūn" latitude={34.3845} longitude={47.4349} pins={[BISOTUN[1]]} sitePlaces={sitePlaces}
        />,
      );
      const label = screen.getAllByTestId('the-marker').find(marker => marker.textContent === BISOTUN[1].label);
      const anchor = label?.getAttribute('data-anchor');
      unmount();
      return anchor;
    };
    expect(labelled([])).toBe('top');
    expect(labelled([[under]])).toBe('bottom');
  });

  it('says nothing of a site where no other place of it is drawn', () => {
    render(
      <PointPreviewDialog
        open onClose={() => {}} name="Bisotun and Bisotūn" latitude={34.3883} longitude={47.4367} pins={BISOTUN} sitePlaces={[]}
      />,
    );
    expect(screen.queryByText(/The site’s other places/)).toBeNull();
  });

  it('leaves one pin where the view put it, and draws it with its label', () => {
    render(
      <PointPreviewDialog
        open onClose={() => {}} name="Bisotūn" latitude={34.3845} longitude={47.4349} pins={[BISOTUN[1]]}
      />,
    );

    expect(frameGeoJson).not.toHaveBeenCalled();
    expect(screen.getAllByTestId('the-marker')).toHaveLength(2);
    // One pin needs no legend: the title, its label and the row under the map name it, and the row says what it is.
    expect(screen.getAllByText('Bisotūn')).toHaveLength(3);
    expect(screen.getByText('part of The Persian Caravanserai')).toBeInTheDocument();
  });

  it('links each point it draws in OpenStreetMap and Google Maps, on every look', () => {
    const { unmount } = render(
      <PointPreviewDialog
        open onClose={() => {}} name="Bisotun and Bisotūn" latitude={34.3883} longitude={47.4367} pins={BISOTUN}
      />,
    );
    const osm = screen.getAllByRole('link', { name: 'OpenStreetMap' });
    expect(osm).toHaveLength(2);
    expect(osm[0]).toHaveAttribute('href', expect.stringContaining('mlat=34.3883&mlon=47.4367'));
    expect(osm[1]).toHaveAttribute('href', expect.stringContaining('mlat=34.3845&mlon=47.4349'));
    expect(screen.getAllByRole('link', { name: 'Google Maps' })[1])
      .toHaveAttribute('href', expect.stringContaining('query=34.3845,47.4349'));
    unmount();

    // A move links the stored point and the proposed one; one place links itself.
    // Each look is unmounted before the next: a second open dialog hides the
    // first from the role queries (MUI marks the rest of the page aria-hidden),
    // so a leftover one would make the count pass for the wrong reason.
    const move = render(
      <PointPreviewDialog
        open onClose={() => {}} name="Ephesus" latitude={37.939722} longitude={27.340833}
        movedTo={{ latitude: 37.94058, longitude: 27.33939 }}
      />,
    );
    expect(screen.getAllByRole('link', { name: 'OpenStreetMap' })).toHaveLength(2);
    move.unmount();
    render(<PointPreviewDialog open onClose={() => {}} name="Bilbao" latitude={43.27} longitude={-2.94} />);
    expect(screen.getAllByRole('link', { name: 'Google Maps' })).toHaveLength(1);
  });

  it("offers a pin's action on its row and hands the press to the caller", () => {
    const onPick = vi.fn();
    render(
      <PointPreviewDialog
        open onClose={() => {}} name="Guachimontones: where each source puts it" latitude={20.6833} longitude={-103.8167}
        pins={[
          { latitude: 20.6833, longitude: -103.8167, label: 'UNESCO World Heritage Sites · readers see', action: { label: 'keep this point', onPick } },
          { latitude: 20.6951, longitude: -103.8357, label: 'Archaeology', action: { label: 'keep this point', onPick: () => {} } },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'keep this point: UNESCO World Heritage Sites · readers see' }));

    expect(onPick).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole('button', { name: /^keep this point/ })).toHaveLength(2);
  });

  it('draws one pin where the proposed point is the stored one', () => {
    render(
      <PointPreviewDialog
        open onClose={() => {}} name="Bilbao" latitude={43.27} longitude={-2.94}
        movedTo={{ latitude: 43.27, longitude: -2.94 }}
      />,
    );

    // One pin and its label: no second pin, no line, no legend.
    expect(screen.getAllByTestId('the-marker')).toHaveLength(2);
    expect(screen.queryByTestId('the-line')).toBeNull();
    expect(screen.queryByText('readers see')).toBeNull();
  });

  it('draws a place and its article on one point as one pin, named for both (#2273)', async () => {
    // The near-places card for the Cathedral of Santiago de Compostela (Q205136): its
    // article's point is its own coordinate, from one Wikidata statement, and the Historic
    // Centre stands 30 m north-west.
    mockArticlePoint.mockImplementation(async (id: number) => (id === 1
      ? { article: 'https://en.wikipedia.org/wiki/Santiago_de_Compostela_Cathedral', coordinate: { latitude: 42.8806, longitude: -8.5444 } }
      : { article: null, coordinate: null }));
    render(
      <PointPreviewDialog
        open onClose={() => {}} name="Cathedral of Santiago de Compostela" latitude={42.8806} longitude={-8.5444}
        placesOf={[1, 2]}
        pins={[
          { latitude: 42.8806, longitude: -8.5444, label: 'Cathedral of Santiago de Compostela', detail: 'Places of worship' },
          { latitude: 42.8807, longitude: -8.5447, label: 'Historic Centre of Santiago de Compostela', detail: 'part of Santiago de Compostela (Old Town)' },
        ]}
      />,
    );

    // One label for the cathedral and its article: the name, which the map may cut short,
    // and the article's point; the whole as hover text.
    const joined = 'Cathedral of Santiago de Compostela, and Wikipedia\'s point for Santiago de Compostela Cathedral';
    const label = await screen.findByTitle(joined);
    // On the map the article is "Wikipedia's point"; which article, the hover text and its row say.
    expect(label).toHaveTextContent("Cathedral of Santiago de Compostela, and Wikipedia's point");
    // Two pins on the map, each with its label: the cathedral's carries its article.
    expect(screen.getAllByTestId('the-marker')).toHaveLength(4);
    // Each claim keeps its own row under the map.
    expect(screen.getByText('Wikipedia: Santiago de Compostela Cathedral')).toBeInTheDocument();
    expect(screen.getByText('part of Santiago de Compostela (Old Town)')).toBeInTheDocument();
  });

  it('opens on the form where the place may be corrected, and never shows the map beside it', () => {
    render(
      <PointPreviewDialog
        open onClose={() => {}} name="Bilbao" latitude={43.27} longitude={-2.94}
        correction={{ place, onDone: () => {} }}
      />,
    );

    expect(screen.getByTestId('the-form')).toBeInTheDocument();
    expect(screen.queryByTestId('the-map')).toBeNull();
    // Whose place this is, in the title, since the form is opened from three surfaces.
    expect(screen.getByText('43.2700, -2.9400 · Bilbao Fine Arts Museum')).toBeInTheDocument();
  });

  it('hands the outcome line to the caller and closes', () => {
    const onDone = vi.fn();
    const onClose = vi.fn();
    render(
      <PointPreviewDialog
        open onClose={onClose} name="Bilbao" latitude={43.27} longitude={-2.94}
        correction={{ place, onDone }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'saved' }));

    // The line goes where the caller reports its other answers; the dialog's job is
    // over once the correction is saved, and the refetch redraws the row behind it.
    expect(onDone).toHaveBeenCalledWith('Bilbao: the place moved 40 m north.');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes on cancel — there is no look to go back to', () => {
    const onClose = vi.fn();
    render(
      <PointPreviewDialog
        open onClose={onClose} name="Bilbao" latitude={43.27} longitude={-2.94}
        correction={{ place, onDone: () => {} }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'back' }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('the outlines of the places a dialog pins (#2205)', () => {
  // Bisotun's site, roughly, as OpenStreetMap draws it, and its caravanserai's pin inside it.
  const SITE = { type: 'Polygon', coordinates: [[[47.43, 34.38], [47.45, 34.38], [47.45, 34.40], [47.43, 34.40], [47.43, 34.38]]] };

  it('draws the outline the catalogue holds, credits it beside the map and frames it with the pin', async () => {
    mockFetchExperience.mockResolvedValue({
      id: 61, name: 'Bisotun', kind_id: 5, type: 'site', boundary_geojson: SITE, area_km2: 3.2,
    });
    render(<PointPreviewDialog open onClose={() => {}} name="Bisotun" latitude={34.39} longitude={47.44} placesOf={[61]} />);

    expect(await screen.findByTestId('the-outlines')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '© OpenStreetMap contributors' })).toBeInTheDocument();
    expect(mockFetchExperience).toHaveBeenCalledWith(61);
    expect(vi.mocked(frameGeoJson)).toHaveBeenCalledWith(THE_MAP, expect.objectContaining({ type: 'GeometryCollection' }), expect.anything());
  });

  it('draws nothing and credits nobody for a place with no outline', async () => {
    mockFetchExperience.mockResolvedValue({ id: 62, name: 'A caravanserai', kind_id: 5, type: 'building', boundary_geojson: null });
    render(<PointPreviewDialog open onClose={() => {}} name="A caravanserai" latitude={34.39} longitude={47.44} placesOf={[62]} />);

    await vi.waitFor(() => expect(mockFetchExperience).toHaveBeenCalledWith(62));
    expect(screen.queryByTestId('the-outlines')).toBeNull();
    expect(screen.queryByText(/OpenStreetMap contributors/)).toBeNull();
  });
});

describe('what stands at each pin, and where the article says the place is (#2206)', () => {
  // The Church of the Acheiropoietos (40144) on dev, 2026-11-02: its catalogue point is on a
  // street in Άγιος Παύλος, and its article's coordinate is a building in Kamara, by the church.
  const CHURCH = { latitude: 40.6428, longitude: 22.9633 };
  const ARTICLE = { latitude: 40.63472222, longitude: 22.94777778 };

  it('says under each pin what OpenStreetMap holds there, credits it, and draws the article\'s point', async () => {
    mockFetchExperience.mockResolvedValue({ id: 40144, name: 'Church of Acheiropoietos', kind_id: 4, type: 'church', boundary_geojson: null });
    mockArticlePoint.mockResolvedValue({ article: 'https://en.wikipedia.org/wiki/Church_of_the_Acheiropoietos', coordinate: ARTICLE });
    mockPlaceAtPoint.mockImplementation(async (latitude: number) => (latitude === CHURCH.latitude
      ? { ...NOTHING_THERE, name: 'Αχιλλέα', street: 'Αχιλλέα', area: 'Άγιος Παύλος', category: 'highway', type: 'residential' }
      : { ...NOTHING_THERE, street: '6 Π. Παπαγεωργίου', area: 'Kamara', category: 'building', type: 'yes' }));
    render(<PointPreviewDialog open onClose={() => {}} name="Church of Acheiropoietos" {...CHURCH} placesOf={[40144]} />);

    expect(await screen.findByText('here: Αχιλλέα (street) · Άγιος Παύλος')).toBeInTheDocument();
    expect(await screen.findByText('here: building at 6 Π. Παπαγεωργίου · Kamara')).toBeInTheDocument();
    // The article's pin is labelled on the map and in its row.
    expect(screen.getAllByText('Wikipedia').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/What stands at each point/)).toBeInTheDocument();
    expect(mockArticlePoint).toHaveBeenCalledWith(40144);
    // Framed again once the article's pin arrives, with both points in the frame.
    await vi.waitFor(() => expect(vi.mocked(frameGeoJson)).toHaveBeenCalledWith(
      THE_MAP,
      expect.objectContaining({ geometries: [{ type: 'MultiPoint', coordinates: [[CHURCH.longitude, CHURCH.latitude], [ARTICLE.longitude, ARTICLE.latitude]] }] }),
      expect.anything(),
    ));
  });

  it('draws no article pin where the article states no coordinate, and credits nothing it did not show', async () => {
    mockFetchExperience.mockResolvedValue({ id: 1145, name: 'Brâncuși Monumental Ensemble', kind_id: 1, type: null, boundary_geojson: null });
    render(<PointPreviewDialog open onClose={() => {}} name="Brâncuși Monumental Ensemble" latitude={45.0383} longitude={23.2788} placesOf={[1145]} />);

    await vi.waitFor(() => expect(mockArticlePoint).toHaveBeenCalledWith(1145));
    await vi.waitFor(() => expect(mockPlaceAtPoint).toHaveBeenCalled());
    expect(screen.queryByText('Wikipedia')).toBeNull();
    expect(screen.queryByText(/What stands at each point/)).toBeNull();
  });

  it('names each article\'s pin by its title where the dialog is about two places, and one point once', async () => {
    // Bisotun and its caravanserai (pair 350): two articles, two points.
    mockArticlePoint.mockImplementation(async (id: number) => (id === 61
      ? { article: 'https://en.wikipedia.org/wiki/Behistun_Inscription', coordinate: { latitude: 34.3906, longitude: 47.4361 } }
      : { article: 'https://en.wikipedia.org/wiki/Bisotun_Caravanserai', coordinate: { latitude: 34.3847, longitude: 47.4350 } }));
    const { unmount } = render(<PointPreviewDialog open onClose={() => {}} name="Bisotun" latitude={BISOTUN[0].latitude} longitude={BISOTUN[0].longitude} pins={BISOTUN} placesOf={[61, 62]} />);
    expect((await screen.findAllByText('Wikipedia: Behistun Inscription')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Wikipedia: Bisotun Caravanserai').length).toBeGreaterThan(0);
    unmount();

    // Two entries that may be one place, linking one article: one pin, not two under one label.
    mockArticlePoint.mockResolvedValue({ article: 'https://en.wikipedia.org/wiki/Behistun_Inscription', coordinate: { latitude: 34.3906, longitude: 47.4361 } });
    render(<PointPreviewDialog open onClose={() => {}} name="Bisotun" latitude={BISOTUN[0].latitude} longitude={BISOTUN[0].longitude} pins={BISOTUN} placesOf={[63, 64]} />);
    const rows = await screen.findAllByText('Wikipedia: Behistun Inscription');
    // The map's label and the row under the map: one pin, said twice.
    expect(rows).toHaveLength(2);
  });

  it('asks nothing for a reader\'s dialog, which names no places', () => {
    render(<PointPreviewDialog open onClose={() => {}} name="Bilbao" latitude={43.27} longitude={-2.94} />);
    expect(mockPlaceAtPoint).not.toHaveBeenCalled();
    expect(mockArticlePoint).not.toHaveBeenCalled();
  });
});
