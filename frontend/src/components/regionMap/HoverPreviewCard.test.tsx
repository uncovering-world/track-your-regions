/**
 * The map's hover card over one part of a serial site (#1270): the part's own
 * picture where it has one, and the whole site's otherwise, said beside the
 * credit — Prehistoric Pile Dwellings around the Alps, whose parts "See" and
 * "Riesi" are different villages on different lakes.
 */

import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MapRef } from 'react-map-gl/maplibre';
import { HoverProvider, useHoverActions } from '../../hooks/useHoverContext';
import type { Experience } from '../../api/experiences';
import { HoverPreviewCard } from './HoverPreviewCard';

// The traveller has seen Maman (1581), at its cast in Bilbao, and nothing else.
vi.mock('../../hooks/useVisitedExperiences', () => ({
  useVisitedExperiences: () => ({ visitedStatusOf: (id: number) => (id === 1581 ? 'visited' : 'not_visited') }),
}));

let actions: ReturnType<typeof useHoverActions>;
function GrabActions() {
  actions = useHoverActions();
  return null;
}

const { fetchPlaceCards } = vi.hoisted(() => ({ fetchPlaceCards: vi.fn() }));
vi.mock('../../api/experiences', async importOriginal => ({ ...await importOriginal<typeof import('../../api/experiences')>(), fetchPlaceCards }));

function renderCard(mapRef: { current: MapRef | null } = { current: null }) {
  return render(
    <QueryClientProvider client={new QueryClient()}><HoverProvider>
      <GrabActions />
      <HoverPreviewCard mapRef={mapRef} mapLoaded={mapRef.current !== null} />
    </HoverProvider></QueryClientProvider>,
  );
}

const preview = {
  experienceId: 418,
  experienceName: 'Prehistoric Pile Dwellings around the Alps',
  locationId: 9001,
  locationName: 'See (1363-061)',
  kindName: 'World Heritage Sites',
  kindId: 1,
  imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Pfahlbauten.jpg',
  imageCredit: null,
  longitude: 9.0,
  latitude: 47.5,
};
const NOTE = "The whole site's picture; this part has none of its own";

describe('HoverPreviewCard of a place whose list left its card to be read', () => {
  const row = { id: 77, name: 'Orheiul Vechi', kind_id: 8, has_picture: true } as Experience;
  const apart = { ...preview, experienceId: 77, experienceName: row.name, locationName: null, imageUrl: null, subtitle: null, apart: row };

  it('names it at once, and then shows its line and its picture', async () => {
    fetchPlaceCards.mockResolvedValue([{ id: 77, subtitle: 'cave monastery in Moldova', image_url: preview.imageUrl, image_credit: null }]);
    renderCard();
    act(() => actions.setHoverPreview(apart));
    expect(screen.getByText('Orheiul Vechi')).toBeInTheDocument();
    expect(await screen.findByText('cave monastery in Moldova')).toBeInTheDocument();
    const picture = screen.getByRole('img', { name: 'Orheiul Vechi' });
    expect(picture).toHaveAttribute('src', expect.stringContaining('Pfahlbauten.jpg'));
    // Its frame stands until the picture itself has come.
    expect(picture).toHaveStyle({ minHeight: '172px' });
    fireEvent.load(picture);
    expect(picture).not.toHaveStyle({ minHeight: '172px' });
  });

  it("keeps the line's room for a place, and none for a part, which says no line", () => {
    fetchPlaceCards.mockReturnValue(new Promise(() => {}));
    const { container } = renderCard();
    const room = () => container.querySelector('.MuiTypography-caption[aria-hidden]');
    act(() => actions.setHoverPreview(apart));
    expect(room()).not.toBeNull();
    act(() => actions.setHoverPreview({ ...apart, subtitle: undefined }));
    expect(room()).toBeNull();
  });
});

describe('HoverPreviewCard over a part of a serial site', () => {
  it("says the picture is the whole site's where the part has none", () => {
    renderCard();
    act(() => actions.setHoverPreview({ ...preview, pictureOfObject: true }));
    expect(screen.getByText(NOTE)).toBeInTheDocument();
  });

  it("describes the picture as what it shows: the site's own, or the part's", () => {
    renderCard();
    const words = { title: 'See', under: `Part of ${preview.experienceName}`, isPart: true };
    act(() => actions.setHoverPreview({ ...preview, words, pictureOfObject: true }));
    expect(screen.getByRole('img', { name: preview.experienceName })).toBeInTheDocument();
    act(() => actions.setHoverPreview({ ...preview, words, pictureOfObject: false }));
    expect(screen.getByRole('img', { name: 'See' })).toBeInTheDocument();
  });

  it('says nothing over a part showing its own picture', () => {
    renderCard();
    act(() => actions.setHoverPreview({ ...preview, pictureOfObject: false }));
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it('says nothing where no part is named, as over a museum', () => {
    renderCard();
    act(() => actions.setHoverPreview({ ...preview, locationName: null, pictureOfObject: true }));
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
    expect(screen.queryByText('Primary location')).not.toBeInTheDocument();
  });
});

describe("a cast's pin of a work cast more than once (ADR-0232 decision 4)", () => {
  const minato = {
    ...preview, experienceId: 1581, experienceName: 'Maman', locationName: 'Minato', kindName: 'Public art', kindId: 3,
    imageUrl: null, castGroup: true,
  };

  it('carries the work\'s name, the place it stands at under it, and that the traveller has seen it', () => {
    renderCard();
    act(() => actions.setHoverPreview(minato));
    expect(screen.getByText('Maman')).toBeTruthy();
    expect(screen.getByText('Minato')).toBeTruthy();
    expect(screen.getByText('You have seen it')).toBeTruthy();
  });

  it('says nothing of a visit on a work not seen, nor on a place that is no cast', () => {
    renderCard();
    act(() => actions.setHoverPreview({ ...minato, experienceId: 978 }));
    expect(screen.queryByText('You have seen it')).toBeNull();
    act(() => actions.setHoverPreview({ ...preview, experienceId: 1581 }));
    expect(screen.queryByText('You have seen it')).toBeNull();
  });
});

describe("the marks of the place's list row (#3309, ADR-0274 decision 5)", () => {
  const since = (year: number) => ({ since: { year, month: null, day: null, span: null, circa: false } });
  const place = preview;

  it('says the Pergamon Museum is closed, and St. Nicholas in Hamburg in ruins', () => {
    renderCard();
    act(() => actions.setHoverPreview({
      ...place, experienceName: 'Pergamon Museum', marks: { closure: { until: { year: 2027, month: null, day: null }, why: 'renovation' } },
    }));
    expect(screen.getByText('Closed until 2027')).toBeInTheDocument();
    act(() => actions.setHoverPreview({ ...place, experienceName: 'St. Nicholas', marks: { ruin: since(1943) } }));
    expect(screen.getByText('In ruins since 1943')).toBeInTheDocument();
    expect(screen.queryByText('Closed until 2027')).not.toBeInTheDocument();
  });

  it('says the Old Synagogue in Kraków is not in worship', () => {
    renderCard();
    act(() => actions.setHoverPreview({ ...place, experienceName: 'Old Synagogue', marks: { secular: since(1958) } }));
    expect(screen.getByText('Not in worship since 1958')).toBeInTheDocument();
  });

  it('lists the names alone where outlines overlap', () => {
    renderCard();
    act(() => actions.setHoverPreview({
      ...place, marks: { ruin: since(1943) },
      placesHere: [
        { experienceId: 1, name: 'Red Square', kindName: null, color: '#000' },
        { experienceId: 2, name: 'Kremlin', kindName: null, color: '#000' },
      ],
    }));
    expect(screen.queryByText('In ruins since 1943')).not.toBeInTheDocument();
  });
});

describe('where the card stands (#3722)', () => {
  /** A map 800 by 700 on which the place described stands at `at`. */
  function mapWith(at: { x: number; y: number }, clientWidth = 800) {
    const listeners = new Map<string, (event: unknown) => void>();
    const map = {
      project: () => at, getCanvas: () => ({ clientWidth, clientHeight: 700 }), getPadding: () => ({ bottom: 0 }),
      on: (event: string, listener: (event: unknown) => void) => { listeners.set(event, listener); },
      off: (event: string) => { listeners.delete(event); },
    };
    const point = (x: number, y: number) => act(() => { listeners.get('mousemove')?.({ point: { x, y } }); });
    const leave = () => act(() => { listeners.get('mouseout')?.({}); });
    return { ref: { current: { getMap: () => map } as unknown as MapRef }, point, leave };
  }
  const card = () => getComputedStyle(screen.getByText(preview.experienceName).closest('[data-hover-card]')!);

  it('keeps one corner, wherever the place is', () => {
    for (const at of [{ x: 700, y: 50 }, { x: 700, y: 650 }, { x: 100, y: 50 }]) {
      const { unmount } = renderCard(mapWith(at).ref);
      act(() => actions.setHoverPreview(preview));
      expect(card().left).toBe('16px');
      expect(card().bottom).not.toBe('');
      expect(card().top).toBe('');
      unmount();
    }
  });

  it('stands aside for a place in that corner, and for a pointer that goes there along an outline', () => {
    const { unmount } = renderCard(mapWith({ x: 100, y: 600 }).ref);
    act(() => actions.setHoverPreview(preview));
    expect(card().bottom).toBe('');
    unmount();

    const map = mapWith({ x: 600, y: 300 });
    renderCard(map.ref);
    act(() => actions.setHoverPreview(preview));
    map.point(150, 600);
    expect(card().bottom).toBe('');
    map.point(600, 300);
    expect(card().top).toBe('');
  });

  it('comes back once the pointer leaves the corner along an outline it came into there', () => {
    const map = mapWith({ x: 100, y: 600 });
    renderCard(map.ref);
    act(() => actions.setHoverPreview(preview));
    map.point(700, 100);
    expect(card().top).toBe('');
    map.leave();
    expect(card().bottom).toBe('');
  });

  it('allows for the height of a list of places by how many there are', () => {
    const map = mapWith({ x: 600, y: 300 });
    renderCard(map.ref);
    act(() => actions.setHoverPreview(preview));
    const placesHere = ['Red Square', 'Kremlin', 'Alexander Garden', 'Arsenal', 'Senate'].map((name, id) => ({ experienceId: id + 1, name, kindName: null, color: '#000' }));
    const list = () => getComputedStyle(screen.getByText('Red Square').closest('[data-hover-card]')!);
    act(() => actions.setHoverPreview({ ...preview, placesHere: placesHere.slice(0, 2) }));
    map.point(150, 250);
    expect(list().top).toBe('');
    // Five places reach the pointer from below and from above alike, so the card goes across the map.
    act(() => actions.setHoverPreview({ ...preview, placesHere }));
    map.point(150, 250);
    expect(list()).toMatchObject({ right: '16px', left: '', top: '' });
    map.point(150, 600);
    expect(list()).toMatchObject({ left: '16px', bottom: '' });
  });

  it('keeps its corner on a map too narrow to stand anywhere else', () => {
    renderCard(mapWith({ x: 150, y: 350 }, 380).ref);
    act(() => actions.setHoverPreview(preview));
    expect(card()).toMatchObject({ left: '16px', top: '' });
  });

  it('is put away with Escape', () => {
    renderCard();
    act(() => actions.setHoverPreview(preview));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText(preview.experienceName)).not.toBeInTheDocument();
    // Its outline or its picture comes in and the preview is written again: the pointer has not moved.
    act(() => actions.setHoverPreview({ ...preview, imageUrl: 'http://commons.wikimedia.org/wiki/Special:FilePath/Late.jpg' }));
    expect(screen.queryByText(preview.experienceName)).not.toBeInTheDocument();
    act(() => actions.setHoverPreview(null));
    act(() => actions.setHoverPreview(preview));
    expect(screen.getByText(preview.experienceName)).toBeInTheDocument();
  });
});
