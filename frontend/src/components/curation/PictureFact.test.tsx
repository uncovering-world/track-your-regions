/**
 * A review card's picture opened large (#1776), on the card that asked for it:
 * Uruk, whose view of the site was to give way to a detail of the front of the
 * Inanna temple. Rendered through the vocabulary, as a card does.
 */

import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { meaningOf, type ChangeContext, type FactSide } from './fieldMeaning';

const SITE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Uruk%20Archaealogical%20site%20at%20Warka.jpg';
const TEMPLE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Karaindash%20temple.jpg';
const credit = (author: string) => ({ author, license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: 'https://commons.wikimedia.org/wiki/File:X.jpg' });

function show(field: 'imageUrl' | 'image_url', side: FactSide, sides: { old: string | null; new: string | null }) {
  const context = {
    proposed: [{ field, ...sides }, { field: 'metadata.imageCredit', old: credit('SAC Andy Holmes'), new: credit('Marcus Cyron') }],
  } as unknown as ChangeContext;
  render(<>{meaningOf(field).render?.(side === 'before' ? sides.old : sides.new, context, side)}</>);
}

const enlarge = (name: string) => fireEvent.click(screen.getByRole('button', { name: `Enlarge: ${name}` }));
const sections = () => within(screen.getByRole('dialog')).getAllByRole('region').map(part => part.getAttribute('aria-label'));

describe('a review card’s picture, enlarged', () => {
  it.each([
    ['imageUrl', 'before', 'Current picture'],
    ['imageUrl', 'after', 'Proposed picture'],
    ['image_url', 'after', 'Proposed picture'],
  ] as const)('opens both pictures of a %s row, in the card’s order, from its %s side', (field, side, name) => {
    show(field, side, { old: SITE, new: TEMPLE });
    enlarge(name);
    expect(sections()).toEqual(['Now', 'Proposed']);
    const [now, proposed] = within(screen.getByRole('dialog')).getAllByRole('region');
    expect(within(now).getByRole('img')).toHaveAttribute('src', expect.stringMatching(/Warka\.jpg\?width=960$/));
    expect(now).toHaveTextContent('SAC Andy Holmes');
    expect(now).not.toHaveTextContent('Marcus Cyron');
    expect(proposed).toHaveTextContent('Marcus Cyron');
    expect(within(proposed).getByRole('link', { name: 'Karaindash temple.jpg' })).toHaveAttribute('href', expect.stringContaining('Karaindash'));
  });

  it('shows one alone at a press, and the pair at the next', () => {
    show('imageUrl', 'after', { old: SITE, new: TEMPLE });
    enlarge('Proposed picture');
    fireEvent.click(screen.getByRole('button', { name: 'Show alone: Proposed picture' }));
    expect(sections()).toEqual(['Proposed']);
    expect(within(screen.getByRole('dialog')).getByRole('img')).toHaveAttribute('src', expect.stringMatching(/temple\.jpg\?width=1280$/));
    fireEvent.click(screen.getByRole('button', { name: 'Show both pictures' }));
    expect(sections()).toEqual(['Now', 'Proposed']);
  });

  it('shows the only picture of a row that brings one, with nothing beside it', () => {
    show('imageUrl', 'after', { old: null, new: TEMPLE });
    enlarge('Proposed picture');
    expect(sections()).toEqual(['Proposed']);
    expect(screen.queryByRole('button', { name: /Show/ })).not.toBeInTheDocument();
  });

  it('names nobody under a picture that did not load, and still leads back to the pair', () => {
    show('imageUrl', 'after', { old: SITE, new: TEMPLE });
    enlarge('Proposed picture');
    fireEvent.click(screen.getByRole('button', { name: 'Show alone: Proposed picture' }));
    fireEvent.error(within(screen.getByRole('dialog')).getByRole('img'));
    expect(screen.getByRole('dialog')).toHaveTextContent('could not be loaded');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('Marcus Cyron');
    fireEvent.click(screen.getByRole('button', { name: 'Show both pictures' }));
    expect(sections()).toEqual(['Now', 'Proposed']);
  });

  it.each(['Close', 'Escape'])('closes with %s', async (way) => {
    show('imageUrl', 'after', { old: SITE, new: TEMPLE });
    enlarge('Proposed picture');
    if (way === 'Close') fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    else fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
