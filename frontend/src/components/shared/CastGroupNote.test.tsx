/**
 * The lines on the card of a work cast more than once (ADR-0232 decision 4):
 * Louise Bourgeois's *Maman*, which stands in Bilbao, Ottawa, London and
 * Minato.
 */

import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CastGroupHint, CastGroupLine } from './CastGroupNote';

describe('CastGroupLine', () => {
  it('names the maker, then how many places the work stands in, never how many casts', () => {
    render(<CastGroupLine details={{ makers: [{ qid: 'Q159409', label: 'Louise Bourgeois', role: 'creator', article_url: null, attributed: false }] }} places={4} />);
    expect(screen.getByText('Louise Bourgeois · stands in 4 places')).toBeTruthy();
    expect(screen.queryByText(/casts/)).toBeNull();
  });

  it('says a maker held by attribution is one (ADR-0320)', () => {
    render(<CastGroupLine details={{ makers: [{ qid: null, label: 'Praxiteles', role: 'creator', article_url: null, attributed: true }] }} places={2} />);
    expect(screen.getByText('Attributed to Praxiteles · stands in 2 places')).toBeTruthy();
  });

  it('starts the line itself where no maker is known, or while the work is still being read', () => {
    const { rerender } = render(<CastGroupLine details={{ makers: [] }} places={4} />);
    expect(screen.getByText('Stands in 4 places')).toBeTruthy();
    rerender(<CastGroupLine details={undefined} places={1} />);
    expect(screen.getByText('Stands in 1 place')).toBeTruthy();
  });

  it('says nothing before the count is known', () => {
    const { container } = render(<CastGroupLine details={undefined} places={null} />);
    expect(container.textContent).toBe('');
  });
});

describe('CastGroupHint', () => {
  it('asks for the one cast stood under until the work is seen, and tells a visitor not signed in only what a cast is', () => {
    const { rerender } = render(<CastGroupHint seen={false} ticks />);
    expect(screen.getByText('Seeing any one cast is seeing the work. Tick the one you stood under.')).toBeTruthy();
    rerender(<CastGroupHint seen ticks />);
    expect(screen.getByText('Seeing any one cast is seeing the work.')).toBeTruthy();
    rerender(<CastGroupHint seen={false} ticks={false} />);
    expect(screen.getByText('Seeing any one cast is seeing the work.')).toBeTruthy();
  });
});
