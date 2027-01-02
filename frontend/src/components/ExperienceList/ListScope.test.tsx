/** The way to the whole region stands while the map hides any of it, what is folded too. */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ListScope } from './ListScope';

const at = (over: Partial<Parameters<typeof ListScope>[0]>) =>
  render(<ListScope listed={12} total={12} points={12} followsMap hidesFolded={false} isCut={false} waiting={null} onToggle={vi.fn()} {...over} />);

describe('ListScope', () => {
  it("says whose places the map shows together instead of that it moved, with the way back", () => {
    const onEnd = vi.fn();
    at({ waiting: { onMap: 7, isAway: false, onCatchUp: vi.fn() }, person: { name: 'Mary, Queen of Scots', places: 7, onEnd } });
    expect(screen.getByRole('status')).toHaveProperty('textContent', 'Showing the 7 places of Mary, Queen of Scots');
    expect(screen.queryByText('The map has moved')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all places' }));
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it('offers a single place on the moved map in words', () => {
    at({ waiting: { onMap: 1, isAway: false, onCatchUp: vi.fn() } });
    expect(screen.getByRole('button', { name: 'List the one on the map' })).toBeInTheDocument();
  });

  it.each([
    [{ listed: 3, total: 3, points: 9 }, 'All 3 places on the map, at 9 points'],
    [{ listed: 2, total: 3, points: 8 }, '2 of 3 places on the map, at 8 points'],
    [{ listed: 3, total: 3, points: 3 }, 'All 3 places on the map'],
    [{ listed: 3, total: 3, points: null }, 'All 3 places on the map'],
  ])('says how many points the map marks where they are more than the places: %o', (over, words) => {
    at(over);
    expect(screen.getByRole('status')).toHaveProperty('textContent', words);
  });

  it('speaks of works where the list is of works', () => {
    at({ of: 'work', listed: 59, total: 120, points: null });
    expect(screen.getByRole('status')).toHaveProperty('textContent', '59 of 120 works on the map');
    expect(screen.getByRole('button', { name: 'List all 120' })).toBeInTheDocument();
  });

  it('does not say that far islands listed with the main land are on the map', () => {
    at({ withFarIslands: true, points: null });
    expect(screen.getByRole('status')).toHaveProperty('textContent', 'All 12 places');
  });

  it.each([
    [{ listed: 9 }, '9 of 12 places'],
    [{ listed: 48, total: 4681, isCut: true }, '48 places'],
  ])('nor where they are a part of the region: %o', (over, words) => {
    at({ withFarIslands: true, points: null, ...over });
    expect(screen.getByRole('status')).toHaveProperty('textContent', words);
  });

  it('offers them after a wait without calling them on the map', () => {
    at({ withFarIslands: true, points: null, waiting: { onMap: 178, isAway: false, onCatchUp: vi.fn() } });
    expect(screen.getByRole('button', { name: 'List 178 places' })).toBeInTheDocument();
  });

  it('offers to follow the map again, never only what is on it, where far islands come with it', () => {
    at({ withFarIslands: true, points: null, followsMap: false });
    expect(screen.getByRole('button', { name: 'Follow the map' })).toBeInTheDocument();
  });

  it('offers nothing while the map shows all of it', () => {
    at({});
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('stands with nothing to list only while folded places are off the map, and counts nothing', () => {
    const { container } = at({ listed: 0, total: 0 });
    expect(container).toBeEmptyDOMElement();
    at({ listed: 0, total: 0, hidesFolded: true });
    expect(screen.getByRole('button', { name: 'List the whole region' })).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it.each([
    ['places are off the map', { listed: 3 }, 'List all 12'],
    ['only folded places are off the map', { hidesFolded: true }, 'List the whole region'],
    ['the whole region is listed', { followsMap: false }, 'Only those on the map'],
  ])('offers the other answer when %s', (_, over, name) => {
    at(over);
    expect(screen.getByRole('button', { name })).toBeInTheDocument();
  });
});

describe('ListScope, of a region with more places than one list holds', () => {
  it('counts what is on the map, and never names the places read so far as the whole', () => {
    const onToggle = vi.fn();
    const props = { listed: 48, total: 4681, points: null, isCut: true, hidesFolded: false, onToggle, waiting: null };
    const { rerender } = render(<ListScope {...props} followsMap />);
    expect(screen.getByRole('status')).toHaveTextContent(/^48 places on the map$/);
    fireEvent.click(screen.getByRole('button', { name: 'List the best known' }));
    expect(onToggle).toHaveBeenCalledOnce();

    rerender(<ListScope {...props} listed={4681} followsMap={false} />);
    expect(screen.getByRole('status')).toHaveTextContent(/^The best known places$/);
    expect(screen.getByRole('button', { name: 'Only those on the map' })).toBeVisible();
  });
});
