import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MakersList } from './MakersList';

// The Statue of Liberty as a curator corrects it: Bartholdi made it, Eiffel engineered it, Hunt designed its pedestal.
const LIBERTY = [
  { qid: null, label: 'Frédéric Auguste Bartholdi', role: 'creator' as const },
  { qid: null, label: 'Gustave Eiffel', role: 'engineer' as const },
  { qid: null, label: 'Richard Morris Hunt', role: 'architect' as const },
];

describe('MakersList', () => {
  it('lists each role then its names, in the roles\' order (#2651)', () => {
    render(<MakersList details={{ makers: LIBERTY }} />);
    const terms = screen.getAllByRole('term').map(term => term.textContent);
    expect(terms).toEqual(['Made by', 'Architect', 'Engineer']);
    expect(screen.getAllByRole('definition').map(d => d.textContent))
      .toEqual(['Frédéric Auguste Bartholdi', 'Richard Morris Hunt', 'Gustave Eiffel']);
  });

  it('names a role in the plural over several makers', () => {
    const arc = ['Jean Chalgrin', 'Louis-Robert Goust', 'Jean-Nicolas Huyot', 'Abel Blouet']
      .map(label => ({ qid: null, label, role: 'architect' as const }));
    render(<MakersList details={{ makers: arc }} />);
    expect(screen.getByRole('term').textContent).toBe('Architects');
    expect(screen.getByRole('definition').textContent).toBe('Jean Chalgrin, Louis-Robert Goust, Jean-Nicolas Huyot, Abel Blouet');
    // Each name is a box of its own, so a narrow card wraps between names, never at Jean-Nicolas's hyphen.
    expect([...screen.getByRole('definition').children].map(name => name.textContent))
      .toEqual(['Jean Chalgrin', 'Louis-Robert Goust', 'Jean-Nicolas Huyot', 'Abel Blouet']);
  });

  it('shows a role\'s hint on hover', async () => {
    render(<MakersList details={{ makers: [{ qid: null, label: 'Fonderie Hébrard', role: 'cast_by' }] }} />);
    fireEvent.mouseOver(screen.getByText('Cast by'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Cast by: the foundry that poured the metal for this copy. It did not design the work.',
    );
  });

  it('shows it on a focus the keyboard moved, so a keyboard reader gets it too', async () => {
    render(<MakersList details={{ makers: LIBERTY }} />);
    fireEvent.keyDown(document.body, { key: 'Tab' });
    screen.getByText('Engineer').focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Engineer: the person who worked out how it stands up: its frame and its metal.',
    );
  });

  it('draws nothing where the place names no maker, or its read is on its way', () => {
    const { container, rerender } = render(<MakersList details={{ makers: [] }} />);
    expect(container.innerHTML).toBe('');
    rerender(<MakersList details={undefined} />);
    expect(container.innerHTML).toBe('');
  });
});
