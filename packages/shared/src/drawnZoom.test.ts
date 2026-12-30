import { describe, it, expect } from 'vitest';
import { drawnFrom, drawnZoom, isDrawnAsItself } from './drawnZoom.js';

/** A place 14 pixels long at zoom 9.8 is a dot until 10 and its outline from there. */
const EXACT = 9.8;

describe('the quarter of a zoom at which a dot becomes its outline (ADR-0330)', () => {
  it('draws a view at its zoom rounded down to a quarter', () => {
    expect([9.99, 10, 10.24, 10.25, 10.6].map(drawnZoom)).toEqual([9.75, 10, 10, 10.25, 10.5]);
    expect(drawnZoom(-0.3)).toBe(0);
  });

  it('draws a place from the first quarter at which it is as long as its dot', () => {
    expect([9.75, EXACT, 10, 10.01].map(drawnFrom)).toEqual([9.75, 10, 10, 10.25]);
  });

  it('changes a place at the quarter that has reached its exact zoom, and never before it', () => {
    for (let exact = 0.013; exact < 22; exact += 0.013) {
      expect(isDrawnAsItself(drawnFrom(exact), drawnFrom(exact))).toBe(true);
      expect(isDrawnAsItself(drawnFrom(exact), drawnFrom(exact) - 0.01)).toBe(false);
      expect(drawnFrom(exact)).toBeGreaterThanOrEqual(exact);
      expect(drawnFrom(exact) - exact).toBeLessThan(0.25);
    }
  });

  it('draws the place a camera was sent to, though it came to rest a hair below the quarter', () => {
    expect(isDrawnAsItself(drawnFrom(EXACT), 10 - 1e-9)).toBe(true);
  });
});
