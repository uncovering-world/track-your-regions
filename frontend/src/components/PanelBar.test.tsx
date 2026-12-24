/** The bar of the map's panel: the theme for everybody, and a menu for whoever has another page to go to. */

import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const held = vi.hoisted(() => ({ isCurator: false, mode: 'light', toggleMode: vi.fn(), navigate: vi.fn() }));
vi.mock('react-router', () => ({ useNavigate: () => held.navigate }));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ isCurator: held.isCurator }) }));
vi.mock('../theme', () => ({ useAppTheme: () => ({ mode: held.mode, toggleMode: held.toggleMode }) }));
vi.mock('./auth/UserMenu', () => ({ UserMenu: () => null }));
vi.mock('./Search', () => ({ Search: () => null }));

import { PanelBar } from './PanelBar';

const openMenu = () => {
  render(<PanelBar />);
  fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
};

describe('PanelBar', () => {
  beforeEach(() => { held.isCurator = false; held.mode = 'light'; vi.clearAllMocks(); });

  it("names the page, which has no bar of the site's across it", () => {
    render(<PanelBar />);
    expect(screen.getByRole('heading', { level: 1, name: 'Track Your Regions' })).toBeInTheDocument();
  });

  it('changes the theme by one button for a traveller, who has no menu', () => {
    render(<PanelBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Dark theme' }));
    expect(held.toggleMode).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'Menu' })).toBeNull();
  });

  it('leads a curator to the review queue, from the menu that holds the theme too', () => {
    held.isCurator = true;
    openMenu();
    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Review', 'Dark theme']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Review' }));
    expect(held.navigate).toHaveBeenCalledWith('/review');
  });
});
