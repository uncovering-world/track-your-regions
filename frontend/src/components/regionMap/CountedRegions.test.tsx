import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MAP } from '../../theme/tokens';
import mapSource from '../RegionMapVT.tsx?raw';
import { BORDER, CountedRegions, LAND } from './CountedRegions';
import { hullFillPaint } from './layerStyles';

interface Drawn { id: string; type: string; filter: unknown; paint: Record<string, unknown> }
const drawn = vi.hoisted(() => new Map<string, Drawn>());
vi.mock('react-map-gl/maplibre', () => ({
  useMap: () => ({ current: undefined }),
  Source: ({ children }: { children: ReactNode }) => <>{children}</>,
  Layer: (layer: Drawn) => { drawn.set(layer.id, layer); return null; },
}));

describe('a visited region the open level does not draw', () => {
  const draw = (overShading: boolean) => {
    render(<CountedRegions url="tiles" ids={[3505]} shown overShading={overShading} colours={MAP.light} />);
    return [...drawn.values()];
  };

  it('is coloured, where a hull alone stands for it too, as its own level fills a hull', () => {
    for (const overShading of [true, false]) {
      const hull = draw(overShading).find(({ id }) => id === 'counted-region-hull')!;
      const own = (hullFillPaint(overShading ? undefined : 1)!['fill-opacity'] as unknown[])[2];
      expect(hull.paint).toEqual({ 'fill-antialias': false, 'fill-color': MAP.light.been, 'fill-opacity': own });
    }
  });

  it('has a band on land only, never round a hull, whose line runs over the water', () => {
    const [hull, ...land] = draw(false);
    expect(JSON.stringify(hull.filter)).not.toContain('"!"');
    expect(land.map(({ id }) => id)).toEqual(['counted-region-wash', 'counted-region-band']);
    for (const { filter } of land) expect(JSON.stringify(filter)).toContain('["!",["==",["get","using_hull"],true]]');
    for (const { filter } of [hull, ...land]) expect(JSON.stringify(filter)).toContain('3505');
  });

  it('is filled by its land and lined by its border, which a tile at a pole holds apart', () => {
    for (const { type, filter } of draw(false)) expect(JSON.stringify(filter)).toContain(JSON.stringify(type === 'fill' ? LAND : BORDER));
  });
});

describe('the map of regions', () => {
  // The map itself is not drawn here: what each of its layers of regions says of the poles is read from its source.
  const layers = [...mapSource.matchAll(/<Layer\b[\s\S]*?\/>/g)].map(([layer]) => layer).filter(layer => layer.includes('source-layer='));

  it('fills land and lines borders in every layer, or a ring stands round the pole', () => {
    expect(layers.length).toBeGreaterThan(5);
    // `isLand(ids)` holds the border by itself.
    const wrong = layers.filter(layer => !(layer.includes('type="fill"')
      ? /filter=\{.*\bLAND\b/ : /filter=\{(.*\bBORDER\b|isLand\(\w+\)\})/).test(layer));
    expect(wrong).toEqual([]);
  });
});
