import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { MarkerData } from './buildMarkers';
import { PlacePhotos } from './PlacePhotos';

vi.mock('react-map-gl/maplibre', () => ({ Marker: ({ children }: { children: ReactNode }) => <div>{children}</div> }));

const pin = (id: number, longitude: number) => ({
  id: `${id}-null`, experienceId: id, experienceIds: [id], locationId: null, longitude, latitude: 400, location: null,
  experience: { id, name: `Place ${id}`, image_url: `https://upload.wikimedia.org/wikipedia/commons/a/ab/${id}.jpg`, image_credit: { author: 'A. Nibby', license: 'CC BY-SA 4.0' } },
  words: { title: `Place ${id}`, under: null, isPart: false },
}) as unknown as MarkerData;
const PINS = [pin(1, 200), pin(2, 600)];

/** A map of a pixel to a degree, with the features `under` names in a box. */
function fakeMap(under: (box: [[number, number], [number, number]]) => unknown[] = () => []) {
  const heard = new Map<string, () => void>();
  const around = document.createElement('div');
  const box = document.createElement('div');
  box.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 800 }) as DOMRect;
  const view = { zoom: 16.2, isMoving: false };
  const map = {
    getZoom: () => view.zoom, isMoving: () => view.isMoving, getBounds: () => ({ contains: () => true }), getLayersOrder: () => ['street-names'], getLayer: () => ({ type: 'symbol' }),
    project: ([x, y]: [number, number]) => ({ x, y }), unproject: ([lng, lat]: [number, number]) => ({ lng, lat }), queryRenderedFeatures: under, getCanvasContainer: () => around, getContainer: () => box,
    on: (kind: string, tell: () => void) => { heard.set(kind, tell); }, off: (kind: string) => { heard.delete(kind); },
  };
  return { map: map as never, view, around, tell: (kind: string) => act(() => heard.get(kind)?.()) };
}
const load = () => document.querySelectorAll('img').forEach(img => fireEvent.load(img));
const show = (held: ReturnType<typeof fakeMap>, openId: number | null = null, pins = PINS, grounds = {}) => {
  const [open, point] = [vi.fn(), vi.fn()];
  render(<PlacePhotos map={held.map} pins={pins} bestFirst={[{ id: 1 }, { id: 2 }]} grounds={grounds} openId={openId} open={open} point={point} />);
  load();
  return { open, point };
};
const names = () => screen.queryAllByRole('button', { name: /^Place/ }).map(button => button.getAttribute('aria-label'));

describe('PlacePhotos', () => {
  let over: Element | null = null;
  beforeEach(() => { over = null; document.elementFromPoint = () => over; });
  afterEach(() => { Reflect.deleteProperty(document, 'elementFromPoint'); });

  it('opens its place, and tells the pointer and its leave', () => {
    const held = fakeMap(); over = held.around;
    const { open, point } = show(held);
    const photo = screen.getByRole('button', { name: 'Place 1' });
    fireEvent.mouseEnter(photo.parentElement!);
    // With the left edge of the photograph, which stands over the dot, for the card to stand clear of.
    expect(point).toHaveBeenLastCalledWith(PINS[0], [154, 400]);
    fireEvent.click(photo);
    expect(open).toHaveBeenCalledWith(1, null);
    // It goes with the zoom, from under the pointer.
    held.tell('zoomstart');
    expect(point).toHaveBeenLastCalledWith(null, undefined);
    expect(names()).toEqual([]);
  });

  it('waits for the map to stand still where it comes in the middle of a movement', () => {
    const held = fakeMap(); over = held.around; held.view.isMoving = true;
    show(held);
    expect(names()).toEqual([]);
    held.view.isMoving = false;
    held.tell('idle');
    load();
    expect(names()).toEqual(['Place 1', 'Place 2']);
  });

  it('carries its credit', async () => {
    const held = fakeMap(); over = held.around;
    show(held);
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Picture credit: © A. Nibby/ })).toHaveLength(2));
  });

  it('covers no name, no other place, and nothing that lies over the map', () => {
    const named = fakeMap(([[left]]) => (left < 400 ? [{ properties: {}, geometry: { type: 'Point' } }] : [])); over = named.around;
    show(named);
    expect(names()).toEqual(['Place 2']);
  });

  it('covers no other part of its own site, and its own dot is not in its way', () => {
    const part = { ...PINS[0], id: '1-11', locationId: 11 } as MarkerData;
    const dot = (locationId: number) => () => [{ properties: { experienceId: 1, locationId }, geometry: { type: 'Point' } }];
    const beside = fakeMap(dot(12)); over = beside.around;
    show(beside, null, [part]);
    expect(names()).toEqual([]);
    const alone = fakeMap(dot(11)); over = alone.around;
    show(alone, null, [part]);
    expect(names()).toEqual(['Place 1']);
  });

  it('stands on a corner of a wide park whose own pin is out of view, and on none of a small one', () => {
    const inPark = () => [{ properties: { placeId: 9, experienceId: 9 }, geometry: { type: 'Polygon' } }];
    const small = fakeMap(inPark); over = small.around;
    show(small, null, PINS, { 9: { extent: [100, 100, 180, 180] } });
    expect(names()).toEqual([]);
    const wide = fakeMap(inPark); over = wide.around;
    show(wide, null, PINS, { 9: { extent: [-900, -900, 900, 900] } });
    expect(names()).toEqual(['Place 1', 'Place 2']);
  });

  it('is not drawn under a sheet, for the open place, or from farther away', () => {
    const held = fakeMap(); over = document.body;
    show(held);
    expect(names()).toEqual([]);
    over = held.around;
    held.tell('idle');
    document.querySelectorAll('img').forEach(img => fireEvent.load(img));
    expect(names()).toEqual(['Place 1', 'Place 2']);
    held.view.zoom = 15.9;
    held.tell('idle');
    expect(names()).toEqual([]);
  });

  it('leaves the open place to its card', () => {
    const held = fakeMap(); over = held.around;
    show(held, 1);
    expect(names()).toEqual(['Place 2']);
  });
});
