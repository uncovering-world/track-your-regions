/**
 * The lines on the card of a work cast more than once (ADR-0232 decision 4):
 * Louise Bourgeois's *Maman*, which stands in Bilbao, Ottawa, London and
 * Minato.
 */

import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CastGroupLine } from './CastGroupNote';
import { CastGroupHint, CastMuseumRow } from './CastRows';
import { OtherCastsLine } from './OtherCastsLine';

// The way to a place asks the address and the world view; here only its words matter.
vi.mock('./PlaceLink', () => ({ PlaceLink: ({ place, children }: { place: { name: string }; children?: React.ReactNode }) => <a>{children ?? place.name}</a> }));

const link = (id: number, name: string) => ({ id, name, kind_id: 2, regions: [] });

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

  it('counts the museums that hold a cast with the pins', () => {
    render(<CastGroupLine details={{ makers: [], cast_museums: [link(1, 'Musée Rodin (Paris)')] }} places={3} />);
    expect(screen.getByText('Stands in 4 places')).toBeTruthy();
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

describe('a cast at a museum we hold (ADR-0355)', () => {
  it('names the museum on the work\'s list, and says the cast is among its works', () => {
    render(<CastMuseumRow museum={link(1, 'Musée Rodin (Paris)')} />);
    expect(screen.getByText('Musée Rodin (Paris)')).toBeTruthy();
    expect(screen.getByText("Among this museum's works")).toBeTruthy();
  });

  it('says on the museum\'s work how many casts there are, and in its dialog where the others stand', () => {
    const content = { other_casts: { work: link(2, 'The Burghers of Calais'), stands_at: ['Calais', 'Stanford University', 'Victoria Tower Gardens'] } };
    const { container, rerender } = render(<OtherCastsLine content={content} />);
    expect(container.textContent).toBe('One of 4 casts');
    rerender(<OtherCastsLine content={content} whole />);
    expect(container.textContent).toBe('One of 4 casts. The others: Calais, Stanford University, Victoria Tower Gardens.');
  });

  it('counts the rest past four, and says nothing of a work that is no cast', () => {
    const content = { other_casts: { work: link(2, 'The Thinker'), stands_at: ['A', 'B', 'C', 'D', 'E', 'F'] } };
    const { container, rerender } = render(<OtherCastsLine content={content} whole />);
    expect(container.textContent).toBe('One of 7 casts. The others: A, B, C, D, and 2 more.');
    rerender(<OtherCastsLine content={{}} whole />);
    expect(container.textContent).toBe('');
  });
});
