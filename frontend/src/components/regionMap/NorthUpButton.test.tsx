/** The way back from a turned or tilted map: when it is there, what it says and what it does (#3701). */

import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type * as maplibregl from 'maplibre-gl';
import { NorthUpButton } from './NorthUpButton';

function standingAt(bearing: number, pitch: number) {
  const heard = new Map<string, () => void>();
  const canvas = document.createElement('canvas');
  canvas.tabIndex = 0;
  document.body.append(canvas);
  const at = { bearing, pitch };
  const map = {
    getBearing: () => at.bearing, getPitch: () => at.pitch, getCanvas: () => canvas,
    resetNorthPitch: vi.fn(),
    on: (event: string, fn: () => void) => heard.set(event, fn), off: (event: string) => heard.delete(event),
  };
  const move = (event: 'rotate' | 'pitch', to: Partial<typeof at>) => act(() => { Object.assign(at, to); heard.get(event)!(); });
  return { map: map as unknown as maplibregl.Map, canvas, move, heard, reset: map.resetNorthPitch };
}
const button = () => screen.queryByRole('button', { name: 'Straighten the map, north up' });

describe('NorthUpButton', () => {
  it('is there only while the map is turned or tilted, and its needle follows', () => {
    const { map, move, heard } = standingAt(0, 0);
    const { unmount } = render(<NorthUpButton map={map} />);
    expect(button()).toBeNull();
    move('rotate', { bearing: 30 });
    expect(button()).toBeInTheDocument();
    move('rotate', { bearing: 90 });
    expect(button()!.querySelector('svg')!.style.getPropertyValue('--turn')).toBe('-90deg');
    move('rotate', { bearing: 0 });
    expect(button()).toBeNull();
    move('pitch', { pitch: 40 });
    expect(button()).toBeInTheDocument();
    unmount();
    expect(heard.size).toBe(0);
  });

  it('straightens the map and leaves the keyboard on it', () => {
    const { map, reset, canvas } = standingAt(-20, 0);
    render(<NorthUpButton map={map} />);
    fireEvent.click(button()!);
    expect(reset).toHaveBeenCalled();
    expect(canvas).toHaveFocus();
  });
});
