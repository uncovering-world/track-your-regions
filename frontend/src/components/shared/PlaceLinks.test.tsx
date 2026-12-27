/**
 * A place's pages, in words a visitor reads without hovering (#1190).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const order = vi.hoisted(() => vi.fn<() => string[]>());
vi.mock('../../hooks/useReadingLanguages', () => ({ useReadingLanguages: () => ({ order: order() }) }));

import { PlaceLinks } from './PlaceLinks';

beforeEach(() => { order.mockReset().mockReturnValue(['en']); });

describe('PlaceLinks', () => {
  it("names St Bavo's Cathedral's two pages in words", () => {
    render(<PlaceLinks websites={undefined} metadata={{
      wikipediaUrl: 'https://en.wikipedia.org/wiki/St_Bavo%27s_Cathedral', website: 'https://www.sintbaafskathedraal.be/',
    }} />);

    expect(screen.getByRole('link', { name: 'Wikipedia' })).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/St_Bavo%27s_Cathedral');
    expect(screen.getByRole('link', { name: 'Official website' })).toHaveAttribute('href', 'https://www.sintbaafskathedraal.be/');
    expect(screen.queryByRole('link', { name: 'UNESCO page' })).toBeNull();
  });

  it('names the language of an article that is not in English (#1964)', () => {
    // Ephesus, the World Heritage site: its item links one article, in Turkish.
    const efes = 'https://tr.wikipedia.org/wiki/Efes_(D%C3%BCnya_Miras%C4%B1)';
    render(<PlaceLinks websites={undefined} metadata={{ wikipediaUrl: efes }} />);

    expect(screen.getByRole('link', { name: 'Wikipedia (Türkçe)' })).toHaveAttribute('href', efes);
  });

  it("offers a World Heritage site's UNESCO page, and not its site again where that is the same page", () => {
    const unesco = 'https://whc.unesco.org/en/list/943';
    render(<PlaceLinks websites={undefined} metadata={{ unescoUrl: unesco, website: unesco }} />);

    expect(screen.getByRole('link', { name: 'UNESCO page' })).toHaveAttribute('href', unesco);
    expect(screen.queryByRole('link', { name: 'Official website' })).toBeNull();
  });

  it("offers no website that is a World Heritage Centre page under another scheme (#1851)", () => {
    // Gelati Monastery: Wikidata's website is its UNESCO page over http.
    render(<PlaceLinks websites={undefined} metadata={{ website: 'http://whc.unesco.org/en/list/710', unescoUrl: 'https://whc.unesco.org/en/list/710' }} />);
    expect(screen.queryByRole('link', { name: 'Official website' })).toBeNull();
    expect(screen.getByRole('link', { name: 'UNESCO page' })).toHaveAttribute('href', 'https://whc.unesco.org/en/list/710');
  });

  it("opens the Mauritshuis's website in the reader's language, and names it where that is not English (#1799)", () => {
    const metadata = { website: 'https://www.mauritshuis.nl' };
    const websites = [{ url: 'https://www.mauritshuis.nl', languages: ['nl'] }, { url: 'https://www.mauritshuis.nl/en/', languages: ['en'] }];
    const { rerender } = render(<PlaceLinks metadata={metadata} websites={websites} />);
    expect(screen.getByRole('link', { name: 'Official website' })).toHaveAttribute('href', 'https://www.mauritshuis.nl/en/');

    order.mockReturnValue(['nl', 'en']);
    rerender(<PlaceLinks metadata={metadata} websites={websites} />);
    expect(screen.getByRole('link', { name: 'Official website (Nederlands)' })).toHaveAttribute('href', 'https://www.mauritshuis.nl/');
  });

  it('refuses an address the rule refuses among the languages too', () => {
    const websites = [{ url: 'https://a.example/', languages: ['fr'] }, { url: 'javascript:alert(1)', languages: ['en'] }];
    render(<PlaceLinks metadata={{ website: 'https://a.example/' }} websites={websites} />);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('offers nothing for an address the rule refuses', () => {
    render(<PlaceLinks websites={undefined} metadata={{ website: 'javascript:alert(1)' }} />);

    expect(screen.queryByRole('link')).toBeNull();
  });
});
