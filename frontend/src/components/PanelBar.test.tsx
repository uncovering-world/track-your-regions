/** The bar of the map's panel: the site's other pages behind one button, and who sees which. */

import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const held = vi.hoisted(() => ({ isCurator: false, mode: 'light', toggleMode: vi.fn(), goToMode: vi.fn(), navigate: vi.fn() }));
vi.mock('react-router', () => ({ useNavigate: () => held.navigate }));
vi.mock('../hooks/useAuth', () => ({ useAuth: () => ({ isCurator: held.isCurator }) }));
vi.mock('../hooks/useGoToMode', () => ({ useGoToMode: () => held.goToMode }));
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

  it('leads to Discover, taking the place on screen along, and changes the theme', () => {
    openMenu();
    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Discover', 'Dark theme']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Discover' }));
    expect(held.goToMode).toHaveBeenCalledWith('discover');
    fireEvent.click(screen.getByRole('button', { name: 'Menu', hidden: true }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Dark theme' }));
    expect(held.toggleMode).toHaveBeenCalledOnce();
  });

  it('leads a curator to the review queue', () => {
    held.isCurator = true;
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Review' }));
    expect(held.navigate).toHaveBeenCalledWith('/review');
  });
});
