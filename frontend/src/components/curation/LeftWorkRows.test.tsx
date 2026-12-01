import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { HeldPart } from '../../api/reviewQueue';
import { LeftWorkRows } from './LeftWorkRows';

// The Gardner's card (#2622, mock C2): The Concert, read as gone since the theft.
const CONCERT: HeldPart = {
  kind: 'treasures',
  item: { name: 'The Concert', ref: 'Q1169395' },
  storedName: 'The Concert',
  artists: ['Johannes Vermeer'],
  fields: [{
    field: 'periods',
    old: null,
    new: [{
      from: { year: 1892, month: null, day: null, span: null, circa: false, property: 'P276', statement: 'Q1169395$A' },
      ended: true,
      until: { year: 1990, month: 3, day: 18, span: null, circa: false, property: 'P276', statement: 'Q1169395$A' },
      ending: 'lost',
    }],
    held: true,
  }],
};

describe('LeftWorkRows', () => {
  it('asks a departure as a field row: the work, here now, left on the day, where it was read, two answers', () => {
    const onKeep = vi.fn();
    const onTake = vi.fn();
    render(<LeftWorkRows parts={[CONCERT]} field="periods" busy={false} onKeep={onKeep} onTake={onTake} />);
    expect(screen.getByRole('rowheader', { name: /The Concert/ })).toHaveTextContent('Johannes Vermeer');
    expect(screen.getByText('Here')).toBeInTheDocument();
    expect(screen.getByText(/^Left .*1990$/)).toBeInTheDocument();
    expect(screen.getByText('location since then: unknown')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Wikidata, The Concert' })).toHaveAttribute('href', 'https://www.wikidata.org/wiki/Q1169395');
    expect(screen.getByText('location (P276), ended')).toBeInTheDocument();
    const buttons = screen.getAllByRole('button').map(button => button.textContent);
    expect(buttons).toEqual(['Keep it here', 'It left']);
    fireEvent.click(screen.getByRole('button', { name: 'It left' }));
    expect(onTake).toHaveBeenCalledWith(CONCERT);
    fireEvent.click(screen.getByRole('button', { name: 'Keep it here' }));
    expect(onKeep).toHaveBeenCalledWith(CONCERT);
  });
});
