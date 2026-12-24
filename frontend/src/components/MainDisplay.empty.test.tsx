/**
 * What the map screen shows while it holds no world view: the setup steps of a fresh
 * installation only where the server answered that it has none, and a failure
 * said as one where the list never came (#3548).
 */

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const navState = vi.hoisted(() => ({
  selectedRegion: null,
  worldViews: [],
  isLoading: false,
  worldViewsFailed: false,
  retryWorldViews: vi.fn(),
}));

vi.mock('../hooks/useNavigation', () => ({ useNavigation: () => navState }));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: false }) }));
vi.mock('./RegionMapVT', () => ({ RegionMapVT: () => null }));
vi.mock('./Header', () => ({ Header: () => null }));
vi.mock('./shared/SiteFooter', () => ({ SiteFooter: () => null }));

import { MainDisplay } from './MainDisplay';

const open = (failed: boolean) => {
  navState.worldViewsFailed = failed;
  render(<MemoryRouter initialEntries={['/']}><MainDisplay /></MemoryRouter>);
};

describe('the map screen with no world view to show', () => {
  it('says that the regions did not load, with no administrator command, and asks again', () => {
    open(true);
    expect(screen.getByRole('alert')).toHaveTextContent('The regions did not load');
    expect(screen.queryByText(/fresh installation/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(navState.retryWorldViews).toHaveBeenCalledTimes(1);
  });

  it('shows the setup steps where the server holds none', async () => {
    open(false);
    expect(await screen.findByText(/fresh installation/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
