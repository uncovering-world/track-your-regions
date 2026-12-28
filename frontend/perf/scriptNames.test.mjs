import { describe, expect, it } from 'vitest';
import { createScriptNames, placeOf, shortened } from './scriptNames.mjs';

describe('the name of a script in a long frame', () => {
  it('finds the line and the column of a character', () => {
    expect(placeOf('ab\ncdef', 5)).toEqual([1, 2]);
    expect(placeOf('abc', 2)).toEqual([0, 2]);
  });

  it('shortens a source to what the repository calls it', () => {
    expect(shortened('../../node_modules/maplibre-gl/dist/maplibre-gl.mjs')).toBe('maplibre-gl/dist/maplibre-gl.mjs');
    expect(shortened('../../src/hooks/useHoverContext.tsx')).toBe('src/hooks/useHoverContext.tsx');
  });

  it('names the built file where there is no source map, and the caller where there is no file', () => {
    const named = createScriptNames();
    expect(named({ url: 'http://localhost:5181/assets/index-a1.js', at: 12, name: 'Xt', invoker: 'FrameRequestCallback' })).toBe('index-a1.js Xt (FrameRequestCallback)');
    expect(named({ url: '', at: -1, name: '', invoker: 'FrameRequestCallback' })).toBe('FrameRequestCallback');
  });
});
