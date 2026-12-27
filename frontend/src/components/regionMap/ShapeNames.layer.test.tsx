import { expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { NAMES_SLOT } from '../../constants/atlasStyle';
import { ShapeNames } from './ShapeNames';

const under = new Map<string, string | undefined>();
vi.mock('react-map-gl/maplibre', () => ({
  Source: ({ children }: { children: ReactNode }) => <>{children}</>,
  Layer: ({ id, beforeId }: { id: string; beforeId?: string }) => { under.set(id, beforeId); return null; },
}));
vi.mock('./nameFont', () => ({ useNameFont: () => true }));
vi.mock('./middle', async (real) => ({ ...await real<object>(), useMiddle: () => [10, 50] }));

it("puts the names of water and land under the regions' names, which they give way to", () => {
  render(<ShapeNames />);
  expect(under.get('shape-names')).toBe(NAMES_SLOT);
});
