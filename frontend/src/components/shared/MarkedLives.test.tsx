import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { CommemoratedSubject, ExperienceDetail } from '../../api/experiences';
import { MarkedLives } from './MarkedLives';

type Marker = Pick<ExperienceDetail, 'id' | 'commemorates' | 'metadata' | 'inscription_typed'>;

const marker = (commemorates: ExperienceDetail['commemorates'], inscription?: string): Marker =>
  ({ id: 1, commemorates, metadata: inscription === undefined ? null : { inscription } });

// The Villa des Arts in Paris (node/14006785902), where both painters lived and worked.
const CEZANNE: CommemoratedSubject = {
  qid: 'Q35548', label: 'Paul Cézanne', article_url: 'https://en.wikipedia.org/wiki/Paul_C%C3%A9zanne', role: null, acts: ['lived', 'worked'],
};
const SIGNAC: CommemoratedSubject = {
  qid: 'Q151573', label: 'Paul Signac', article_url: null, role: null, acts: ['lived', 'worked'],
};
const VILLA = 'Dans cette maison ont vécu et travaillé les peintres Paul Cézanne 1839-1906, Paul Signac 1863-1935, Louis Marcoussis 1878-1941';
const LONG = `${'Жил здесь и работал '.repeat(12)}до конца`;

describe('MarkedLives', () => {
  it('gives each person a line that says what they did there, in place of "Commemorates"', () => {
    render(<MarkedLives details={marker([CEZANNE, SIGNAC], VILLA)} />);
    const link = screen.getByRole('link', { name: 'Paul Cézanne' });
    expect(link.getAttribute('href')).toBe('https://en.wikipedia.org/wiki/Paul_C%C3%A9zanne');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.parentElement?.textContent).toBe('Paul Cézanne lived and worked here');
    expect(screen.getByText('Paul Signac lived and worked here')).toBeTruthy();
    expect(screen.queryByText(/Commemorates/)).toBeNull();
  });

  it('says under each person who they were, and nothing where that is not known (#3363)', () => {
    render(<MarkedLives details={marker([{ ...CEZANNE, description: 'French painter (1839-1906)' }, SIGNAC])} />);
    const who = screen.getByText('French painter (1839–1906)');
    expect(who.previousElementSibling?.textContent).toBe('Paul Cézanne lived and worked here');
    expect(screen.getByText('Paul Signac lived and worked here').nextElementSibling).toBeNull();
  });

  it('puts beside each person their own portrait with its credit, or their initials (ADR-0313)', () => {
    const portrait = (file: string) => ({
      image_url: `http://commons.wikimedia.org/wiki/Special:FilePath/${file}`,
      image_credit: { author: file, license: 'CC BY 4.0', licenseUrl: null, detailsUrl: `https://commons.wikimedia.org/wiki/File:${file}`, attributionRequired: true },
    });
    const { container } = render(<MarkedLives details={marker([
      { ...CEZANNE, portrait: portrait('Cezanne.jpg') }, { ...SIGNAC, portrait: portrait('Signac.jpg') }, { ...SIGNAC, qid: 'Q1', label: 'Louis Marcoussis' },
    ])} />);
    const drawn = [...container.querySelectorAll('img')];
    expect(drawn).toHaveLength(2);
    drawn.forEach(img => fireEvent.load(img));
    expect(screen.getAllByRole('button').map(badge => badge.getAttribute('aria-label')))
      .toEqual(['Picture credit: © Cezanne.jpg · CC BY 4.0', 'Picture credit: © Signac.jpg · CC BY 4.0']);
    expect(screen.getByText('LM')).toHaveAttribute('aria-hidden', 'true');
  });

  it('says near here where the inscription speaks of a house near the marker', () => {
    render(<MarkedLives details={marker([{ ...SIGNAC, near: true }])} />);
    expect(screen.getByText('Paul Signac lived and worked near here')).toBeTruthy();
  });

  it('reads a curator\'s own list as any other place\'s, with the inscription still under it', () => {
    render(<MarkedLives details={marker([{ ...SIGNAC, acts: undefined }], VILLA)} />);
    expect(screen.getByText('Commemorates: Paul Signac')).toBeTruthy();
    expect(screen.queryByText(/here$/)).toBeNull();
    expect(screen.getByText(VILLA)).toBeTruthy();
  });

  it('quotes one a curator typed as they typed it, slashes and length alike (ADR-0279)', () => {
    const typed = `${'a'.repeat(120)} / ${'b'.repeat(132)}`;
    render(<MarkedLives details={{ ...marker([SIGNAC], typed), inscription_typed: true }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the whole inscription' }));
    expect(screen.getByText(typed)).toBeTruthy();
  });

  it('reads a place no marker marks as it always has', () => {
    const { container } = render(<MarkedLives details={marker([{ qid: 'Q91', label: 'Abraham Lincoln', article_url: null, role: null }])} />);
    expect(container.textContent).toBe('Commemorates: Abraham Lincoln');
  });

  it('offers no link for an address a reader may not be sent to', () => {
    render(<MarkedLives details={marker([{ ...CEZANNE, article_url: 'javascript:alert(1)' }])} />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('Paul Cézanne lived and worked here')).toBeTruthy();
  });

  it('quotes the inscription as text, its direction the script\'s own', () => {
    render(<MarkedLives details={marker([SIGNAC], '<b>Ici</b> vécut Paul Signac')} />);
    const quote = screen.getByText('<b>Ici</b> vécut Paul Signac');
    expect(quote.tagName).toBe('BLOCKQUOTE');
    expect(quote.getAttribute('dir')).toBe('auto');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('folds a long inscription, and tells the list each time its height changes', () => {
    const onHeightChange = vi.fn();
    render(<MarkedLives details={marker([SIGNAC], LONG)} onHeightChange={onHeightChange} />);
    expect(screen.queryByText(LONG)).toBeNull();
    const before = onHeightChange.mock.calls.length;

    fireEvent.click(screen.getByRole('button', { name: 'Show the whole inscription' }));
    expect(screen.getByText(LONG)).toBeTruthy();
    expect(onHeightChange).toHaveBeenCalledTimes(before + 1);

    fireEvent.click(screen.getByRole('button', { name: 'Show less' }));
    expect(screen.queryByText(LONG)).toBeNull();
  });

  it('opens the next place\'s inscription folded', () => {
    const { rerender } = render(<MarkedLives details={marker([SIGNAC], LONG)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show the whole inscription' }));
    rerender(<MarkedLives details={{ ...marker([CEZANNE], LONG), id: 2 }} />);
    expect(screen.getByRole('button', { name: 'Show the whole inscription' })).toBeTruthy();
  });

  it('draws nothing where the place names no one and says nothing', () => {
    expect(render(<MarkedLives details={undefined} />).container.textContent).toBe('');
    expect(render(<MarkedLives details={marker([])} />).container.textContent).toBe('');
  });
});
