import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { MapRef } from 'react-map-gl/maplibre';
import type { MapGeoJSONFeature } from 'maplibre-gl';
import type { Experience } from '../../api/experiences';
import type { MarkerData } from './buildMarkers';
import { LAYER_TOWNS } from './markerUnderPointer';
import { LAYER_HIGHLIGHT_POINT, LAYER_MARKERS, MARKER_LAYERS } from './scene';
import { useMarkerInteractions } from './useMarkerInteractions';

/**
 * What a pointer on the pins and the selected object's dots does (#1916): the
 * hover card and the click read the same feature, and the card carries what
 * the list's hover card carries — the one-line subtitle among it.
 */

type Handler = (e: unknown) => void;

function fakeMap(under: () => MapGeoJSONFeature[]) {
  const handlers = new Map<string, Set<Handler>>();
  const key = (event: string, layer?: string) => (layer ? `${event}:${layer}` : event);
  const map = {
    on: vi.fn((event: string, a: string | Handler, b?: Handler) => {
      const k = typeof a === 'string' ? key(event, a) : key(event);
      const fn = (typeof a === 'string' ? b : a) as Handler;
      if (!handlers.has(k)) handlers.set(k, new Set());
      handlers.get(k)!.add(fn);
    }),
    off: vi.fn(),
    getLayer: vi.fn((id: string) => (id === LAYER_TOWNS ? undefined : { id })),
    queryRenderedFeatures: vi.fn(() => under()),
    getCanvas: () => ({ style: {} as CSSStyleDeclaration }),
    getSource: vi.fn(() => undefined),
    setFeatureState: vi.fn(),
  };
  const emit = (event: string, layer: string | undefined, payload: unknown) => {
    for (const fn of handlers.get(key(event, layer)) ?? []) fn(payload);
  };
  return { map, emit };
}

const feature = (layer: string, properties: Record<string, unknown>, coordinates: [number, number]) => ({
  type: 'Feature', layer: { id: layer }, properties, geometry: { type: 'Point', coordinates },
} as unknown as MapGeoJSONFeature);

const serapeum = {
  id: 13926, name: 'Serapeum of Alexandria', subtitle: 'temple in Alexandria', kind_id: 4, kind_name: 'Places of worship',
  treasure_count: 0, finds_count: 0, image_url: null, image_credit: null,
} as unknown as Experience;
const pillar = {
  id: 11671, name: "Pompey's Pillar", subtitle: 'Roman triumphal column in Alexandria, Egypt', kind_id: 3,
  kind_name: 'Public art', treasure_count: 0, finds_count: 0, image_url: null, image_credit: null,
} as unknown as Experience;
const BY_ID = new Map<number, Experience>([[13926, serapeum], [11671, pillar]]);
const PILLAR: [number, number] = [29.8964, 31.1825];
const SERAPEUM: [number, number] = [29.8969, 31.1819];

const pillarPin = feature(LAYER_MARKERS, { experienceId: 11671, locationId: 777, experienceName: "Pompey's Pillar" }, PILLAR);
const serapeumDot = feature(LAYER_HIGHLIGHT_POINT, { locationId: 501, name: 'Serapeum of Alexandria' }, SERAPEUM);

const markers: MarkerData[] = [{
  id: '11671:777', experienceId: 11671, experienceIds: [11671], locationId: 777, experience: pillar,
  longitude: PILLAR[0], latitude: PILLAR[1], locationName: null, words: { title: "Pompey's Pillar", under: null, isPart: false },
}];

const point = { x: 10, y: 10 };
const event = { point, originalEvent: { type: 'mousemove' } };

describe('useMarkerInteractions', () => {
  const setHoverPreview = vi.fn();
  const setHoveredFromMarker = vi.fn();
  const setHoverData = vi.fn();
  const openPart = vi.fn(() => false);
  const toggleSelectedExperience = vi.fn();
  beforeEach(() => vi.clearAllMocks());

  function mount(under: () => MapGeoJSONFeature[], pins: MarkerData[] = markers) {
    const { map, emit } = fakeMap(under);
    const mapRef = { getMap: () => map } as unknown as MapRef;
    renderHook(() => useMarkerInteractions({
      mapRef,
      markersRef: { current: pins },
      selectedExperienceId: 13926,
      getExperienceById: (id: number) => BY_ID.get(id),
      getLocation: () => undefined,
      openPart,
      toggleSelectedExperience,
      setHoveredFromMarker,
      setHoverPreview,
      setHoverData,
    }));
    return { emit };
  }

  it("names the dot's place on hover and keeps it on click where the dot covers a pin", () => {
    const { emit } = mount(() => [serapeumDot, pillarPin]);
    emit('mousemove', MARKER_LAYERS[0], event);
    expect(setHoveredFromMarker).toHaveBeenCalledWith(13926, 501);
    expect(setHoverPreview).toHaveBeenCalledWith(expect.objectContaining({
      experienceId: 13926, experienceName: 'Serapeum of Alexandria', subtitle: 'temple in Alexandria', locationId: 501,
    }));
    emit('click', undefined, event);
    expect(openPart).toHaveBeenCalledWith(13926, 501);
    expect(toggleSelectedExperience).not.toHaveBeenCalled();
  });

  it('rings nothing for the move a browser makes up after a tap, and still opens the place', () => {
    const { emit } = mount(() => [pillarPin]);
    document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'touch' }));
    emit('mousemove', MARKER_LAYERS[0], event);
    expect(setHoverData).not.toHaveBeenCalledWith(expect.objectContaining({ features: [expect.anything()] }));
    emit('click', undefined, event);
    expect(toggleSelectedExperience).toHaveBeenCalledWith(11671);
    document.body.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    emit('mousemove', MARKER_LAYERS[0], event);
    expect(setHoverData).toHaveBeenLastCalledWith(expect.objectContaining({ features: [expect.anything()] }));
  });

  it("names the pin's place on hover and selects it on click where the pin is alone", () => {
    const { emit } = mount(() => [pillarPin]);
    emit('mousemove', LAYER_HIGHLIGHT_POINT, event);
    expect(setHoveredFromMarker).toHaveBeenCalledWith(11671, 777);
    expect(setHoverPreview).toHaveBeenCalledWith(expect.objectContaining({
      experienceId: 11671, subtitle: 'Roman triumphal column in Alexandria, Egypt', locationId: 777,
    }));
    emit('click', undefined, event);
    expect(openPart).toHaveBeenCalledWith(11671, 777);
    expect(toggleSelectedExperience).toHaveBeenCalledWith(11671);
  });

  it("carries the marks of the place's list row, on a dot and on a pin (#3309)", () => {
    const ruin = { since: { year: 391, month: null, day: null, span: null, circa: false } };
    BY_ID.set(13926, { ...serapeum, ruin });
    const { emit } = mount(() => [serapeumDot]);
    emit('mousemove', LAYER_HIGHLIGHT_POINT, event);
    BY_ID.set(13926, serapeum);
    expect(setHoverPreview).toHaveBeenLastCalledWith(expect.objectContaining({ experienceId: 13926, marks: expect.objectContaining({ ruin }) }));

    const closure = { until: null, why: null };
    const pin = mount(() => [pillarPin], [{ ...markers[0], experience: { ...pillar, closure } }]);
    pin.emit('mousemove', MARKER_LAYERS[0], event);
    expect(setHoverPreview).toHaveBeenLastCalledWith(expect.objectContaining({ experienceId: 11671, marks: expect.objectContaining({ closure }) }));
  });

  it("names no part on the dot of a one-point place, and reads the place on the card (#1917)", () => {
    // The Serapeum's one point carries no name of its own: the card shows the
    // place, no part line and no "whole site's picture" note.
    const ownPoint = feature(LAYER_HIGHLIGHT_POINT, { locationId: 14249, name: null }, SERAPEUM);
    const { emit } = mount(() => [ownPoint]);
    emit('mousemove', LAYER_HIGHLIGHT_POINT, event);
    expect(setHoverPreview).toHaveBeenCalledWith(expect.objectContaining({
      experienceId: 13926, experienceName: 'Serapeum of Alexandria', locationId: 14249, locationName: null,
    }));
  });

  it("carries the work's name on a cast's pin, the place it stands under it, and that it is a work cast more than once", () => {
    // Maman's cast in Bilbao (ADR-0232 decision 4): the pin is the work's, and
    // the card says "You have seen it" once any cast is ticked.
    const maman = { ...pillar, id: 1581, name: 'Maman', subtitle: null, cast_group: true } as unknown as Experience;
    const BILBAO: [number, number] = [-2.932958, 43.269189];
    const castPin = feature(LAYER_MARKERS, { experienceId: 1581, locationId: 901, experienceName: 'Maman' }, BILBAO);
    const { emit } = mount(() => [castPin], [{
      id: '1581:901', experienceId: 1581, experienceIds: [1581], locationId: 901, experience: maman,
      longitude: BILBAO[0], latitude: BILBAO[1], locationName: 'Bilbao', words: { title: 'Maman', under: 'Bilbao', isPart: false },
    }]);
    emit('mousemove', MARKER_LAYERS[0], event);
    expect(setHoverPreview).toHaveBeenCalledWith(expect.objectContaining({
      experienceId: 1581, experienceName: 'Maman', locationName: 'Bilbao', castGroup: true,
    }));
  });

  it("heads a part's pin and its card with the building, the group under it, and says nothing of the group as if of the building (#3684)", () => {
    const sisters = { ...pillar, id: 22069, name: 'Seven Sisters', subtitle: 'group of skyscrapers in Moscow', has_parts: true } as unknown as Experience;
    const KUDRINSKAYA: [number, number] = [37.580556, 55.758889];
    const words = { title: 'Kudrinskaya Square Building', under: 'Part of Seven Sisters', isPart: true };
    const towerPin = feature(LAYER_MARKERS, { experienceId: 22069, locationId: 22878, experienceName: 'Seven Sisters' }, KUDRINSKAYA);
    const { emit } = mount(() => [towerPin], [{
      id: '22069-22878', experienceId: 22069, experienceIds: [22069], locationId: 22878, experience: sisters,
      longitude: KUDRINSKAYA[0], latitude: KUDRINSKAYA[1], locationName: words.title, words,
    }]);
    emit('mousemove', MARKER_LAYERS[0], event);
    expect(setHoverPreview).toHaveBeenCalledWith(expect.objectContaining({ words }));
    expect(setHoverPreview.mock.lastCall?.[0]).not.toHaveProperty('subtitle');
  });

  it('says on the dot of an open place the group its pin says it is of', () => {
    const words = { title: serapeum.name, under: 'Part of Ancient Alexandria', isPart: false };
    const { emit } = mount(() => [serapeumDot], [{
      id: '13926:501', experienceId: 13926, experienceIds: [13926, 9], locationId: 501, experience: serapeum,
      longitude: SERAPEUM[0], latitude: SERAPEUM[1], locationName: null, words,
    }]);
    emit('mousemove', LAYER_HIGHLIGHT_POINT, event);
    expect(setHoverPreview).toHaveBeenCalledWith(expect.objectContaining({ words, subtitle: 'temple in Alexandria' }));
  });

  it("says it on the dot of an open place standing on its own outline, which names no point", () => {
    const words = { title: serapeum.name, under: 'Part of Ancient Alexandria', isPart: false };
    const { emit } = mount(() => [feature(LAYER_HIGHLIGHT_POINT, { locationId: null, name: null }, SERAPEUM)], [{
      id: '13926', experienceId: 13926, experienceIds: [13926, 9], locationId: 13926, experience: serapeum,
      longitude: SERAPEUM[0], latitude: SERAPEUM[1], locationName: null, words,
    }]);
    emit('mousemove', LAYER_HIGHLIGHT_POINT, event);
    expect(setHoverPreview).toHaveBeenCalledWith(expect.objectContaining({ words }));
  });

  it('does nothing over empty map', () => {
    const { emit } = mount(() => []);
    emit('mousemove', MARKER_LAYERS[0], event);
    emit('click', undefined, event);
    expect(setHoverPreview).not.toHaveBeenCalled();
    expect(openPart).not.toHaveBeenCalled();
    expect(toggleSelectedExperience).not.toHaveBeenCalled();
  });
});
