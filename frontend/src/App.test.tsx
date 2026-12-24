/**
 * App shell smoke test — guards the "white screen" class of regression.
 *
 * Mounts the real App, so the router, theme and both context providers have
 * to compose for this to pass; an upgrade that leaves a top-level component
 * `undefined` fails here instead of in the browser. Only the leaves happy-dom
 * cannot run are mocked: MapLibre (via MainDisplay) and the network layer.
 */

import { act, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./components/MainDisplay', () => ({
  MainDisplay: () => <div data-testid="main-display" />,
  setExplorationModeListener: () => {},
}));
vi.mock('./components/NavigationPane', () => ({
  NavigationPane: () => <div data-testid="navigation-pane" />,
}));
vi.mock('./components/discover/DiscoverPage', () => ({
  DiscoverPage: () => <div data-testid="discover-page" />,
}));
vi.mock('./components/admin/AdminDashboard', () => ({
  AdminDashboard: ({ footer }: { footer: React.ReactNode }) => <div data-testid="admin-dashboard">{footer}</div>,
}));

const privacyChunk = vi.hoisted(() => ({ missing: false }));
vi.mock('./components/site/PrivacyPage', async (original) => {
  const { PrivacyPage } = await original<typeof import('./components/site/PrivacyPage')>();
  const { ChunkLoadError } = await import('./utils/lazyChunk');
  return {
    PrivacyPage: (props: ComponentProps<typeof PrivacyPage>) => {
      if (privacyChunk.missing) throw new ChunkLoadError(new Error('gone'));
      return <PrivacyPage {...props} />;
    },
  };
});

vi.mock('./api/client.generated', async (original) => ({
  ...await original<object>(),
  getSite: vi.fn().mockResolvedValue({ operatorName: null, operatorAddress: null, operatorEmail: null, hostLogDays: null }),
}));

vi.mock('./api', () => ({
  fetchWorldViews: vi.fn().mockResolvedValue([]),
  fetchRootRegions: vi.fn().mockResolvedValue([]),
  fetchRegionAncestors: vi.fn().mockResolvedValue([]),
  fetchDivisionAncestors: vi.fn().mockResolvedValue([]),
}));

vi.mock('./api/fetchUtils', () => ({
  setAccessToken: vi.fn(),
  refreshSession: vi.fn().mockResolvedValue({ failed: 'refused' }),
  renewed: (result: object) => !('failed' in result),
  setRefreshSuccessListener: vi.fn(),
  getHeldAccount: vi.fn().mockReturnValue(null),
  setHeldAccount: vi.fn(),
}));

import App from './App';

describe('App shell', () => {
  it('mounts and renders the shell chrome', async () => {
    render(<App />);

    // The header is rendered by the real component tree, so reaching it proves
    // BrowserRouter, the theme and both context providers all composed.
    expect(await screen.findByText('Track Your Regions')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Map' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Discover' })).toBeInTheDocument();
  });

  it('renders the map route by default', async () => {
    render(<App />);

    expect(await screen.findByTestId('main-display')).toBeInTheDocument();
    expect(screen.getByTestId('navigation-pane')).toBeInTheDocument();
  });
});

describe('the line that ends every page', () => {
  afterEach(() => { window.history.replaceState(null, '', '/'); });

  it.each(['/', '/discover', '/account', '/review', '/admin', '/privacy', '/legal-notice', '/verify-email', '/reset-password', '/auth/callback'])('is on %s, once', async (path) => {
    window.history.replaceState(null, '', path);
    render(<App />);
    expect(await screen.findByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
    expect(screen.getAllByRole('contentinfo')).toHaveLength(1);
  });

  it('leads to a page of its own, not to the map', async () => {
    window.history.replaceState(null, '', '/privacy');
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Privacy' })).toBeInTheDocument();
  });
});

// A path no route names is the map, whose footer the list above finds too.
describe('the page a letter’s link leads to', () => {
  afterEach(() => { window.history.replaceState(null, '', '/'); });

  it.each(['/verify-email', '/reset-password'])('stands at %s', async (path) => {
    window.history.replaceState(null, '', path);
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Open the link in your letter' })).toBeInTheDocument();
  });
});

describe('a page whose code could not be loaded', () => {
  afterEach(() => { window.history.replaceState(null, '', '/'); privacyChunk.missing = false; });

  it('says so, and leaves the next page to open', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    privacyChunk.missing = true;
    window.history.replaceState(null, '', '/privacy');
    render(<App />);
    expect(await screen.findByText(/could not be loaded/)).toBeInTheDocument();

    act(() => {
      window.history.pushState(null, '', '/legal-notice');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Legal notice' })).toBeInTheDocument();
  });
});

describe('the view the header underlines', () => {
  afterEach(() => { window.history.replaceState(null, '', '/'); });

  it.each([
    ['/', ['Map']], ['/discover', ['Discover']],
    ['/privacy', []], ['/legal-notice', []], ['/account', []], ['/review', []],
  ])('on %s is %j', async (path, underlined) => {
    window.history.replaceState(null, '', path);
    render(<App />);
    await screen.findByRole('link', { name: 'Privacy' });
    const views = ['Map', 'Discover'].filter(name => getComputedStyle(screen.getByRole('button', { name })).borderBottomStyle === 'solid');
    expect(views).toEqual(underlined);
  });
});
