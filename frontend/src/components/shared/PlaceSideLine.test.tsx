/**
 * The question which side of a place the traveller was on (#2892), on a
 * region's row and on the place's card: the Øresund Bridge lies in
 * Hovedstaden and Skåne, the Great Barrier Reef in ten regions of Queensland.
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { PlaceSideLine } from './PlaceSideLine';
import type { PlaceWithSides } from '../../hooks/usePlaceSides';

const HOVEDSTADEN = 6855;
const SKANE = 7313;
const bridge = (said: number[] = []): PlaceWithSides => ({
  experienceId: 40698, name: 'Øresund Bridge', askedOn: [6737],
  sides: [
    { id: HOVEDSTADEN, name: 'Hovedstaden', ticked: said.includes(HOVEDSTADEN) },
    { id: SKANE, name: 'Skåne', ticked: said.includes(SKANE) },
  ],
});
const REEF_REGIONS = [
  'Burdekin', 'Cassowary Coast', 'Cook', 'Gladstone', 'Isaac', 'Mackay', 'Palm Island', 'Rockhampton', 'Townsville', 'Whitsunday',
];
const reef = (said: string[] = []): PlaceWithSides => ({
  experienceId: 411, name: 'Great Barrier Reef', askedOn: [6338],
  sides: REEF_REGIONS.map((name, i) => ({ id: 6349 + i, name, ticked: said.includes(name) })),
});

const open = (button: string) => {
  fireEvent.click(screen.getByRole('button', { name: button }));
  return screen.getByRole('menu');
};

describe('the question which side of a place the traveller was on (#2892)', () => {
  it('asks on a region\'s row by the place\'s name and the two shores, and ticks the one picked', () => {
    const onPick = vi.fn();
    render(<PlaceSideLine place={bridge()} named disabled={false} onPick={onPick} />);

    expect(screen.getByText('Øresund Bridge: Hovedstaden or Skåne?')).toBeInTheDocument();
    const list = open('Choose a region');
    expect(list).toHaveAccessibleName('Øresund Bridge: Hovedstaden or Skåne?');
    expect(within(list).getAllByRole('menuitemcheckbox').map(item => item.textContent)).toEqual(['Hovedstaden', 'Skåne']);
    fireEvent.click(within(list).getByRole('menuitemcheckbox', { name: 'Skåne' }));
    expect(onPick).toHaveBeenCalledWith([SKANE]);
  });

  it('ends the list with Both, which ticks the two shores at once for a traveller who drove across (#3041)', () => {
    const onPick = vi.fn();
    render(<PlaceSideLine place={bridge()} named disabled={false} onPick={onPick} />);

    fireEvent.click(within(open('Choose a region')).getByRole('menuitem', { name: 'Both' }));
    expect(onPick).toHaveBeenCalledWith([HOVEDSTADEN, SKANE]);
  });

  it('offers All 10 for the reef, ticking only the regions not yet said', () => {
    const onPick = vi.fn();
    render(<PlaceSideLine place={reef(['Cook'])} named={false} disabled={false} onPick={onPick} canTakeBack={() => false} onTakeBack={vi.fn()} />);

    fireEvent.click(within(open('Change')).getByRole('menuitem', { name: 'All 10' }));
    expect(onPick).toHaveBeenCalledWith(REEF_REGIONS.map((_, i) => 6349 + i).filter(id => id !== 6351));
  });

  it('offers no all-sides choice once one side is left', () => {
    render(<PlaceSideLine place={bridge([SKANE])} named={false} disabled={false} onPick={vi.fn()} />);

    expect(within(open('Change')).queryByRole('menuitem', { name: 'Both' })).toBeNull();
  });

  it('counts the regions of a place in more than three, and lists them all', () => {
    render(<PlaceSideLine place={reef()} named disabled={false} onPick={vi.fn()} />);

    expect(screen.getByText('Great Barrier Reef: which of its 10 regions were you in?')).toBeInTheDocument();
    expect(within(open('Choose a region')).getAllByRole('menuitemcheckbox').map(item => item.textContent)).toEqual(REEF_REGIONS);
  });

  it('asks on the place\'s card without its name', () => {
    render(<PlaceSideLine place={bridge()} named={false} disabled={false} onPick={vi.fn()} />);

    expect(screen.getByText('Which region were you in: Hovedstaden or Skåne?')).toBeInTheDocument();
  });

  it('says on the card where the traveller was, and changes it: a side added is ticked, a side said taken back', () => {
    const onPick = vi.fn();
    const onTakeBack = vi.fn();
    render(
      <PlaceSideLine
        place={bridge([SKANE])} named={false} disabled={false} onPick={onPick} onTakeBack={onTakeBack} canTakeBack={() => true}
      />,
    );

    expect(screen.getByText('You were in Skåne.')).toBeInTheDocument();
    let list = open('Change');
    expect(within(list).getByRole('menuitemcheckbox', { name: 'Skåne' })).toHaveAttribute('aria-checked', 'true');
    expect(within(list).getByRole('menuitemcheckbox', { name: 'Hovedstaden' })).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(within(list).getByRole('menuitemcheckbox', { name: 'Hovedstaden' }));
    expect(onPick).toHaveBeenCalledWith([HOVEDSTADEN]);

    list = open('Change');
    fireEvent.click(within(list).getByRole('menuitemcheckbox', { name: 'Skåne' }));
    expect(onTakeBack).toHaveBeenCalledWith(SKANE);
    expect(onPick).toHaveBeenCalledTimes(1);
  });

  it('says both shores, or a count of many, once said', () => {
    const { rerender } = render(<PlaceSideLine place={bridge([HOVEDSTADEN, SKANE])} named={false} disabled={false} onPick={vi.fn()} />);
    expect(screen.getByText('You were in Hovedstaden and Skåne.')).toBeInTheDocument();

    rerender(<PlaceSideLine place={reef(['Cook', 'Isaac', 'Mackay', 'Townsville'])} named={false} disabled={false} onPick={vi.fn()} />);
    expect(screen.getByText('You were in 4 of its 10 regions.')).toBeInTheDocument();
  });

  it('leaves a side said by a tick elsewhere to be taken back there', () => {
    const onTakeBack = vi.fn();
    render(
      <PlaceSideLine
        place={bridge([SKANE])} named={false} disabled={false} onPick={vi.fn()} onTakeBack={onTakeBack} canTakeBack={() => false}
      />,
    );

    const skane = within(open('Change')).getByRole('menuitemcheckbox', { name: 'Skåne' });
    expect(skane).toHaveAttribute('aria-disabled', 'true');
  });
});
