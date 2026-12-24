import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MakersList } from './MakersList';

// The Statue of Liberty as a curator corrects it: Bartholdi made it, Eiffel engineered it, Hunt designed its pedestal.
const LIBERTY = [
  { qid: null, label: 'Frédéric Auguste Bartholdi', role: 'creator' as const, article_url: null, attributed: false },
  { qid: null, label: 'Gustave Eiffel', role: 'engineer' as const, article_url: null, attributed: false },
  { qid: null, label: 'Richard Morris Hunt', role: 'architect' as const, article_url: null, attributed: false },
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
      .map(label => ({ qid: null, label, role: 'architect' as const, article_url: null, attributed: false }));
    render(<MakersList details={{ makers: arc }} />);
    expect(screen.getByRole('term').textContent).toBe('Architects');
    expect(screen.getByRole('definition').textContent).toBe('Jean Chalgrin, Louis-Robert Goust, Jean-Nicolas Huyot, Abel Blouet');
    // Each name is a box of its own, so a narrow card wraps between names, never at Jean-Nicolas's hyphen.
    expect([...screen.getByRole('definition').children].map(name => name.textContent))
      .toEqual(['Jean Chalgrin', 'Louis-Robert Goust', 'Jean-Nicolas Huyot', 'Abel Blouet']);
  });

  it('shows a role\'s hint on hover', async () => {
    render(<MakersList details={{ makers: [{ qid: null, label: 'Fonderie Hébrard', role: 'cast_by', article_url: null, attributed: false }] }} />);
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

  it('links a name to its English Wikipedia article, and leaves a name with none plain (#2712)', () => {
    // Saint Peter's Square's architect as the run reads him (Q160538), and Carlo Maderno, who built its
    // northern fountain, typed by a curator with no item.
    render(<MakersList details={{ makers: [
      { qid: 'Q160538', label: 'Gian Lorenzo Bernini', role: 'architect', article_url: 'https://en.wikipedia.org/wiki/Gian_Lorenzo_Bernini', attributed: false },
      { qid: null, label: 'Carlo Maderno', role: 'architect', article_url: null, attributed: false },
    ] }} />);
    const link = screen.getByRole('link', { name: 'Gian Lorenzo Bernini' });
    expect(link).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/Gian_Lorenzo_Bernini');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.queryByRole('link', { name: 'Carlo Maderno' })).toBeNull();
    expect(screen.getByRole('definition').textContent).toBe('Gian Lorenzo Bernini, Carlo Maderno');
  });

  it('says after a name, outside its link, that it is held by attribution (ADR-0320)', () => {
    render(<MakersList details={{ makers: [
      { qid: 'Q2746002', label: 'Sōami', role: 'architect', article_url: 'https://en.wikipedia.org/wiki/S%C5%8Dami', attributed: true },
      { qid: null, label: 'Kobori Enshū', role: 'architect', article_url: null, attributed: false },
    ] }} />);
    expect(screen.getByRole('definition').textContent).toBe('Sōami (attributed), Kobori Enshū');
    expect(screen.getByRole('link', { name: 'Sōami' })).toBeInTheDocument();
  });

  it('draws no link for an address that is no web page', () => {
    render(<MakersList details={{ makers: [{ qid: 'Q160538', label: 'Gian Lorenzo Bernini', role: 'architect', article_url: 'javascript:alert(1)', attributed: false }] }} />);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('draws nothing where the place names no maker, or its read is on its way', () => {
    const { container, rerender } = render(<MakersList details={{ makers: [] }} />);
    expect(container.innerHTML).toBe('');
    rerender(<MakersList details={undefined} />);
    expect(container.innerHTML).toBe('');
  });
});
