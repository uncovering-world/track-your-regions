/**
 * The map screen's frame at a phone's width and at a laptop's (#2784, ADR-0314): the map above the
 * panel at 390 px, each across the page, and the panel beside the map above the phone breakpoint.
 * Read off the styles the page computes at each width, since the layout is the media query's.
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
vi.mock('./MapPanel', () => ({ MapPanel: () => <div data-testid="panel" /> }));
vi.mock('../api/experiences', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/experiences')>();
  return { ...actual, fetchExperiencesByRegion: vi.fn().mockResolvedValue({ experiences: [], total: 0, noLonger: [] }) };
});

import { MainDisplay } from './MainDisplay';

type HappyWindow = Window & { happyDOM: { setViewport: (size: { width: number; height: number }) => void } };

function openAt(width: number) {
  (window as unknown as HappyWindow).happyDOM.setViewport({ width, height: 844 });
  render(
    <ThemeProvider theme={createAppTheme('light')}>
      <MemoryRouter initialEntries={['/wv/5/r/9001-testland']}>
        <QueryClientProvider client={new QueryClient()}><MainDisplay /></QueryClientProvider>
      </MemoryRouter>
    </ThemeProvider>,
  );
  const panel = screen.getByTestId('panel').parentElement as HTMLElement;
  return { frame: getComputedStyle(panel.parentElement as HTMLElement), panel: getComputedStyle(panel) };
}

describe('the map screen', () => {
  afterEach(() => {
    (window as unknown as HappyWindow).happyDOM.setViewport({ width: 1024, height: 768 });
  });

  it('puts the map above the panel on a phone, and the panel across the page', () => {
    const { frame, panel } = openAt(390);
    expect(frame.flexDirection).toBe('column-reverse');
    expect(panel.width).toBe('100%');
  });

  it('puts the panel beside the map on a laptop, at a width of its own', () => {
    const { frame, panel } = openAt(1280);
    expect(frame.flexDirection).toBe('row');
    expect(panel.width).not.toBe('100%');
  });
});
