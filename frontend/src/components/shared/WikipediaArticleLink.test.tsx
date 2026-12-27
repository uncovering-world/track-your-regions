/**
 * A Wikipedia link in the reader's language (#2209): the Altes Museum's
 * English article opens in Russian for a reader who reads Russian first, says
 * so, and stays English for one who reads English first. A work with no
 * English article links the one its run stored and says its language (#2717).
 */

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';

const { order, fetchEdition } = vi.hoisted(() => ({ order: { current: ['ru', 'en'] }, fetchEdition: vi.fn() }));
vi.mock('../../hooks/useReadingLanguages', () => ({
  useReadingLanguages: () => ({ order: order.current }),
}));
vi.mock('../../api/wikipediaEditions', () => ({ fetchReaderEdition: fetchEdition }));

import { PlaceLinks } from './PlaceLinks';
import { ReaderEditionBeside, useReaderEdition } from './WikipediaArticleLink';
import { wikipediaWords } from '../../utils/wikidataLinks';

const ALTES = 'https://en.wikipedia.org/wiki/Altes_Museum';
const RU = 'https://ru.wikipedia.org/wiki/%D0%A1%D1%82%D0%B0%D1%80%D1%8B%D0%B9_%D0%BC%D1%83%D0%B7%D0%B5%D0%B9';

beforeEach(() => {
  fetchEdition.mockReset();
});

describe('a Wikipedia link in the reader\'s language', () => {
  it('opens the item\'s article in the reader\'s first language and says which', async () => {
    order.current = ['ru', 'en'];
    fetchEdition.mockResolvedValue({ url: RU, language: 'ru' });
    render(<PlaceLinks metadata={{ wikipediaUrl: ALTES }} websites={undefined} />);

    expect(await screen.findByRole('link', { name: 'Wikipedia (Русский)' })).toHaveAttribute('href', RU);
    expect(fetchEdition).toHaveBeenCalledWith(ALTES, ['ru']);
  });

  it('keeps the English article where the item has none in the reader\'s languages', async () => {
    order.current = ['ja', 'en'];
    fetchEdition.mockResolvedValue(null);
    render(<PlaceLinks metadata={{ wikipediaUrl: 'https://en.wikipedia.org/wiki/Pergamon_Altar' }} websites={undefined} />);

    await vi.waitFor(() => expect(fetchEdition).toHaveBeenCalled());
    expect(screen.getByRole('link', { name: 'Wikipedia' })).toHaveAttribute('href', 'https://en.wikipedia.org/wiki/Pergamon_Altar');
  });

  it('asks nothing for a reader who reads English first', () => {
    order.current = ['en', 'ru'];
    render(<PlaceLinks metadata={{ wikipediaUrl: ALTES }} websites={undefined} />);

    expect(screen.getByRole('link', { name: 'Wikipedia' })).toHaveAttribute('href', ALTES);
    expect(fetchEdition).not.toHaveBeenCalled();
  });

  it('offers a curator the reader\'s edition beside the English reference, and nothing where it is English', async () => {
    order.current = ['de', 'en'];
    fetchEdition.mockResolvedValue({ url: 'https://de.wikipedia.org/wiki/Altes_Museum', language: 'de' });
    const { unmount } = render(<ReaderEditionBeside article="https://en.wikipedia.org/wiki/Altes_Museum_(Berlin)" />);
    expect(await screen.findByRole('link', { name: 'The same article in Deutsch' })).toHaveTextContent('(Deutsch)');
    unmount();

    order.current = ['en'];
    const { container } = render(<ReaderEditionBeside article={ALTES} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('offers nothing beside a stored article already in the reader\'s language (#1964)', async () => {
    // Bruegel's Head of an Old Peasant Woman, stored in German, for a reader who reads German first.
    order.current = ['de', 'en'];
    const german = 'https://de.wikipedia.org/wiki/Kopf_einer_alten_B%C3%A4uerin';
    fetchEdition.mockResolvedValue({ url: german, language: 'de' });
    const { container } = render(<ReaderEditionBeside article={german} />);

    await vi.waitFor(() => expect(fetchEdition).toHaveBeenCalled());
    await act(async () => { await fetchEdition.mock.results[0].value; });
    expect(container).toBeEmptyDOMElement();
  });

  it('offers nothing beside a stored article whose edition the reader names by another code (nb for no.wikipedia.org)', async () => {
    // The Vigeland Park, stored in Norwegian Bokmål's edition, for a reader whose browser asks for nb.
    const stored = 'https://no.wikipedia.org/wiki/Vigelandsparken';
    order.current = ['nb', 'en'];
    fetchEdition.mockResolvedValue({ url: stored, language: 'nb' });
    const { container } = render(<ReaderEditionBeside article={stored} />);

    await vi.waitFor(() => expect(fetchEdition).toHaveBeenCalled());
    await act(async () => { await fetchEdition.mock.results[0].value; });
    expect(container).toBeEmptyDOMElement();
  });
});

/** Bruegel's Head of an Old Peasant Woman in the Alte Pinakothek: no English article, a German and a French one among its editions. */
const GERMAN = 'https://de.wikipedia.org/wiki/Kopf_einer_alten_B%C3%A4uerin';
const FRENCH = 'https://fr.wikipedia.org/wiki/T%C3%AAte_de_paysanne';

function WorkLink({ stored }: { stored: string }) {
  const edition = useReaderEdition(stored);
  return <a href={edition?.url ?? stored}>{wikipediaWords(edition, stored)}</a>;
}

describe("a work's article in another language than English (#2717)", () => {
  it('says the stored article is in German, and asks the reader\'s languages of it as of an English one', async () => {
    order.current = ['ja', 'en'];
    fetchEdition.mockResolvedValue(null);
    render(<WorkLink stored={GERMAN} />);

    await vi.waitFor(() => expect(fetchEdition).toHaveBeenCalledWith(GERMAN, ['ja']));
    expect(screen.getByRole('link', { name: 'Wikipedia (Deutsch)' })).toHaveAttribute('href', GERMAN);
  });

  it("opens it in the reader's language where the item has an article in it", async () => {
    order.current = ['fr', 'en'];
    fetchEdition.mockResolvedValue({ url: FRENCH, language: 'fr' });
    render(<WorkLink stored={GERMAN} />);

    expect(await screen.findByRole('link', { name: 'Wikipedia (Français)' })).toHaveAttribute('href', FRENCH);
  });

  it('words a stored article by its own language: English plain, any other named, and English where none is known', () => {
    expect(wikipediaWords(null, GERMAN)).toBe('Wikipedia (Deutsch)');
    expect(wikipediaWords(null, 'https://en.wikipedia.org/wiki/Mona_Lisa')).toBe('Wikipedia');
    expect(wikipediaWords(null, null)).toBe('Wikipedia');
  });
});
