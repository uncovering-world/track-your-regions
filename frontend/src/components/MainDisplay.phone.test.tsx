/**
 * Map mode's frame at a phone's width and at a laptop's (#2784).
 *
 * At 390 px the map and the experience panel sat side by side as on a laptop:
 * the map shrank to about 190 px and the panel's 280 px floor ran off the
 * screen. Below the phone breakpoint they stack, the panel under the map at the
 * page's width; above it they stay side by side. Read off the styles the page
 * computes at each width, since the layout is the media query's to choose.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { ThemeProvider } from '@mui/material/styles';
import { createAppTheme } from '../theme/theme';
import type { Region } from '../types';

const { navState } = vi.hoisted(() => ({
  navState: {
    selectedRegion: { id: 9001, name: 'Testland', worldViewId: 5 } as Region,
    worldViews: [{ id: 5, name: 'Administrative', isDefault: false }],
    isLoading: false,
  },
}));

vi.mock('../hooks/useNavigation', () => ({ useNavigation: () => navState }));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
vi.mock('./RegionMapVT', () => ({ RegionMapVT: () => <div data-testid="map" /> }));
vi.mock('./RegionDescriptionSection', () => ({ RegionDescriptionSection: () => <div data-testid="panel" /> }));
vi.mock('../api/experiences', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/experiences')>();
  return { ...actual, fetchExperiencesByRegion: vi.fn().mockResolvedValue({ experiences: [], total: 0, noLonger: [] }) };
});

import { MainDisplay } from './MainDisplay';

type HappyWindow = Window & { happyDOM: { setViewport: (size: { width: number; height: number }) => void } };

/** The page at a width, opened on a card so the panel is open. */
function openAt(width: number) {
  (window as unknown as HappyWindow).happyDOM.setViewport({ width, height: 844 });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <MemoryRouter initialEntries={['/wv/5/r/9001-testland/e/1-somewhere']}>
        <QueryClientProvider client={client}>
          <MainDisplay />
        </QueryClientProvider>
      </MemoryRouter>
    </ThemeProvider>,
  );
  const panel = screen.getByTestId('panel').closest('[data-experience-panel]') as HTMLElement;
  const row = panel.parentElement as HTMLElement;
  return { row: getComputedStyle(row), panel: getComputedStyle(panel) };
}

describe('Map mode at a phone width', () => {
  afterEach(() => {
    (window as unknown as HappyWindow).happyDOM.setViewport({ width: 1024, height: 768 });
  });

  it('stacks the panel under the map, with no width floor to run off the screen', () => {
    const { row, panel } = openAt(390);
    expect(row.flexDirection).toBe('column');
    expect(panel.minWidth).not.toBe('280px');
  });

  it('keeps the two side by side on a laptop', () => {
    const { row, panel } = openAt(1280);
    expect(row.flexDirection).toBe('row');
    expect(panel.minWidth).toBe('280px');
  });
});
