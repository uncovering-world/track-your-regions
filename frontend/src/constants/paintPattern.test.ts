import { createPropertyExpression, latest } from '@maplibre/maplibre-gl-style-spec';
import { expect, it } from 'vitest';
import { ofEach } from './paintPattern';

it('gives every feature the one value, whether or not it has a name', () => {
  const made = createPropertyExpression(ofEach(0.24) as never, 'fill-opacity', latest.paint_fill['fill-opacity'] as never);
  if (made.result !== 'success') throw new Error('not an expression');
  const forA = (properties: Record<string, string>) => made.value.evaluate({ zoom: 5 }, { type: 'Polygon', properties } as never);
  expect([forA({}), forA({ name: 'Colosseum' })]).toEqual([0.24, 0.24]);
});
