import { describe, expect, it, vi } from 'vitest';
import type * as maplibregl from 'maplibre-gl';
import { unchecked } from './mapLibrary';

const added = vi.fn();
const painted = vi.fn();
const filtered = vi.fn();
class Checked {
  style = { addLayer: added };
  _update() { return this; }
  setPaintProperty(...args: unknown[]) { painted(...args); return this; }
  setFilter(...args: unknown[]) { filtered(...args); return this; }
}

describe('the map without the checks of its layers', () => {
  const map = new (unchecked(Checked as unknown as Parameters<typeof unchecked>[0]))({ container: 'map' });
  const layer: maplibregl.LayerSpecification = { id: 'dots', type: 'circle', source: 'places' };

  it('adds a layer in its place, as it is', () => {
    expect(map.addLayer(layer, 'names')).toBe(map);
    expect(added).toHaveBeenCalledWith(layer, 'names', { validate: false });
  });

  it('changes a paint and a filter as they are, unless a check is asked for', () => {
    map.setPaintProperty('dots', 'circle-radius', 4);
    expect(painted).toHaveBeenCalledWith('dots', 'circle-radius', 4, { validate: false });
    map.setFilter('dots', ['has', 'name'], { validate: true });
    expect(filtered).toHaveBeenCalledWith('dots', ['has', 'name'], { validate: true });
  });
});
