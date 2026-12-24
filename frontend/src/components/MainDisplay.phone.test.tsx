/**
 * The map screen's frame at a phone's width and at a laptop's (#2784, ADR-0314): the panel as a
 * sheet over the map at 390 px, and beside the map above the phone breakpoint.
 * Read off the styles the page computes at each width, since the layout is the media query's.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { ThemeProvider } from '@mui/material/styles';
import { createAppTheme } from '../theme/theme';
import type { Region } from '../types';

const { navState } = vi.hoisted(() => ({
  navState: {
    selectedRegion: { id: 9001, name: 'Testland', worldViewId: 5 } as Region,
    selectedDivision: null as { id: number; name: string } | null,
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

function openPage(width: number) {
  (window as unknown as HappyWindow).happyDOM.setViewport({ width, height: 844 });
  const client = new QueryClient();
  const page = () => (
    <ThemeProvider theme={createAppTheme('light')}>
      <MemoryRouter initialEntries={['/wv/5/r/9001-testland']}>
        <QueryClientProvider client={client}><MainDisplay /></QueryClientProvider>
      </MemoryRouter>
    </ThemeProvider>
  );
  const { rerender } = render(page());
  return { again: () => rerender(page()) };
}

function openAt(width: number) {
  openPage(width);
  return getComputedStyle(screen.getByTestId('panel').closest('[data-sheet]') as HTMLElement);
}

describe('the map screen', () => {
  afterEach(() => {
    (window as unknown as HappyWindow).happyDOM.setViewport({ width: 1024, height: 768 });
  });

  it('lays the panel over the map as a sheet on a phone, across the page', () => {
    const panel = openAt(390);
    expect(panel.position).toBe('absolute');
    expect(panel.height).toBe('62%');
  });

  it('keeps the keyboard off a map the sheet covers whole, until a region or a division is found', () => {
    const { again } = openPage(390);
    const map = () => document.querySelector('[data-map-area]') as HTMLElement;
    const grip = () => document.querySelector('[data-sheet-grip]') as HTMLElement;
    expect(map().hasAttribute('inert')).toBe(false);
    fireEvent.click(grip());
    expect(map().hasAttribute('inert')).toBe(true);

    navState.selectedDivision = { id: 77, name: 'Hallstatt' };
    again();
    expect(map().hasAttribute('inert')).toBe(false);
    navState.selectedDivision = null;
  });

  it('puts the panel beside the map on a laptop', () => {
    const panel = openAt(1280);
    expect(panel.position).not.toBe('absolute');
  });
});
