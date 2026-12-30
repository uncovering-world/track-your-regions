/** Where the map stands on the region it opens on, before anything of the region is asked for. */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { OpeningFrame } from './OpeningFrame';

const area = { clientWidth: 900, clientHeight: 800 };
let stands = 0;
let turned = 0;
// As the map's own does, it moves the map: what is remembered is where it stands after.
const fitBounds = vi.fn(() => { stands += 0.5; turned = 0; });
let read: boolean;
const heard = new Map<string, () => void>();
const map = {
  fitBounds, getContainer: () => area, getCenter: () => ({ lng: stands, lat: 40 }), getZoom: () => 5, getBearing: () => turned, getPadding: () => ({}),
  getProjection: () => (read ? { type: 'globe' } : undefined),
  once: (event: string, fn: () => void) => heard.set(event, fn), off: (event: string) => heard.delete(event),
};
const mapRef = { getMap: () => map };
vi.mock('react-map-gl/maplibre', () => ({ useMap: () => ({ current: mapRef }) }));

const ITALY: [number, number, number, number] = [6.63, 35.49, 18.52, 47.09];

describe('OpeningFrame', () => {
  beforeEach(() => { fitBounds.mockClear(); stands += 1; heard.clear(); read = false; });

  it('waits for the style, which makes the map a globe, and frames the region at once then', () => {
    render(<OpeningFrame box={ITALY} />);
    expect(fitBounds).not.toHaveBeenCalled();
    heard.get('style.load')!();
    expect(fitBounds).toHaveBeenCalledExactlyOnceWith([[6.63, 35.49], [18.52, 47.09]], expect.objectContaining({ duration: 0 }));
  });

  it('frames it where the style is read already', () => {
    read = true;
    render(<OpeningFrame box={ITALY} />);
    expect(fitBounds).toHaveBeenCalledOnce();
  });

  it('leaves the map to what is chosen later, and a region with no box alone', () => {
    read = true;
    const { rerender } = render(<OpeningFrame box={ITALY} />);
    rerender(<OpeningFrame box={[-10, 36, 4, 44]} />);
    expect(fitBounds).toHaveBeenCalledOnce();
    render(<OpeningFrame box={null} />);
    expect(fitBounds).toHaveBeenCalledOnce();
  });

  it('frames it again only where the map has moved or turned since', () => {
    read = true;
    render(<OpeningFrame box={ITALY} />);
    render(<OpeningFrame box={ITALY} />);
    expect(fitBounds).toHaveBeenCalledOnce();
    stands += 1;
    render(<OpeningFrame box={ITALY} />);
    expect(fitBounds).toHaveBeenCalledTimes(2);
    turned = 30;
    render(<OpeningFrame box={ITALY} />);
    expect(fitBounds).toHaveBeenCalledTimes(3);
  });
});
