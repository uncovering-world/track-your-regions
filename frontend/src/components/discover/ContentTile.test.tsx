/**
 * Tests for one work in Discover's grid of a museum's holdings.
 *
 * Two promises, both invisible in the markup at a glance.
 *
 * The tile *is* the control: clicking it is how a reader records having seen a
 * work, and there is no other affordance for it on this screen. Built as a plain
 * `<div onClick>` — which it was — a keyboard reader could read every work in the
 * Louvre and record none of them. `jsx-a11y` is not installed, so nothing in the
 * gate would say so.
 *
 * And the credit belongs to the picture rather than to the row: a photographer
 * named beside a frame whose image answered 403 is a claim made where the thing
 * that would justify it is not.
 */

import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import type { ExperienceTreasure } from '../../api/experiences';
// The link a find spot becomes (#894) reads the world view and writes the
// address; the one case that uses it renders inside a router.
vi.mock('../../hooks/useNavigation', () => ({
  useNavigation: () => ({
    selectedWorldView: { id: 5, name: 'Administrative', isDefault: false },
    isCustomWorldView: true,
  }),
}));

import { MemoryRouter } from 'react-router';
import { ContentTile } from './ContentTile';

/** The Mesha Stele at the Louvre: a CC BY-SA photograph, so the credit is owed. */
function work(over: Partial<ExperienceTreasure> = {}): ExperienceTreasure {
  return {
    id: 1,
    external_id: 'Q724954',
    kind_ids: [2],
    name: 'Mesha Stele',
    treasure_type: 'stele',
    artists: [], attributed_artists: [],
    artists_curated: false,
    made: null,
    image_url: 'http://commons.wikimedia.org/wiki/Special:FilePath/Mesha%20stele.jpg',
    image_credit: {
      author: 'Mbzt', license: 'CC BY-SA 4.0', licenseUrl: null,
      detailsUrl: 'https://commons.wikimedia.org/wiki/File:Mesha_stele.jpg',
    },
    sitelinks_count: 40,
    is_iconic: false,
    curated_fields: [],
    venue_count: 1,
    venues: null,
    found_at: null,
    found_at_site: null, from_site: null, wikipedia_url: null, tickable: true,
    ...over,
  };
}

function renderTile(
  over: Partial<ExperienceTreasure> = {}, isViewed = false, isAuthenticated = true, toggleDisabled = false,
) {
  const onToggleViewed = vi.fn();
  const utils = render(
    <ContentTile
      content={work(over)}
      isViewed={isViewed}
      isAuthenticated={isAuthenticated}
      onToggleViewed={onToggleViewed}
      toggleDisabled={toggleDisabled}
    />,
  );
  return { ...utils, onToggleViewed };
}

describe('a work in the contents grid', () => {
  it('is a control a keyboard can reach and operate', () => {
    const { onToggleViewed } = renderTile();

    const tile = screen.getByRole('button', { name: /Mesha Stele — mark as seen/ });
    expect(tile).toHaveAttribute('tabindex', '0');

    fireEvent.keyDown(tile, { key: 'Enter' });
    expect(onToggleViewed).toHaveBeenCalled();
  });

  it('waits while a visit write is on its way: seeing a work writes its venue\'s visit (#2120)', () => {
    const { onToggleViewed } = renderTile({}, false, true, true);
    const tile = screen.getByRole('button', { name: /Mesha Stele — mark as seen/ });
    expect(tile).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(tile);
    expect(onToggleViewed).not.toHaveBeenCalled();
  });

  it('says on hover that a maker is held by attribution (ADR-0320)', async () => {
    renderTile({ name: 'The Colossus', artists: ['Francisco Goya'], attributed_artists: ['Francisco Goya'] });
    fireEvent.mouseOver(screen.getByRole('button', { name: /The Colossus/ }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('The Colossus - attributed to Francisco Goya');
  });

  it('says what the press will do, not what the tile is', () => {
    // A reader hears the label before the press, so it has to name the outcome —
    // and the outcome is the opposite one once the work is already seen.
    renderTile({}, true);

    expect(screen.getByRole('button', { name: /mark as not seen/ })).toBeInTheDocument();
  });

  it('offers no control to a reader who has nothing to record it against', () => {
    // `/discover` is public and the write behind this needs a session, so a tab
    // stop here would announce an action that answers 401 in silence — worse for
    // a screen-reader user than announcing nothing.
    renderTile({}, false, false);

    expect(screen.queryByRole('button', { name: /Mesha Stele/ })).not.toBeInTheDocument();
    // The work itself is still there to look at, credit and all.
    expect(screen.getByAltText('Mesha Stele')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Picture credit: © Mbzt/ })).toBeInTheDocument();
  });

  it('hangs the work\'s details on the element a keyboard can reach', async () => {
    // `Tooltip` binds its listeners to its own child. Bound to the name strip — a
    // plain div that never takes focus — the artist and the year were shown to a
    // pointer alone, on a tile that is a focus stop.
    //
    // Reached the way a keyboard reaches it: MUI opens on focus only for
    // `:focus-visible`, which a scripted focus satisfies. Bound to the inner
    // strip, as it was, the focus never reaches the listeners.
    renderTile({ artists: ['Mesha'], made: { year: -840, month: null, day: null, span: null, circa: false } });

    act(() => screen.getByRole('button', { name: /Mesha Stele/ }).focus());

    expect(await screen.findByRole('tooltip')).toHaveTextContent(/Mesha.*840/);
  });

  it('hovers the year the way a person writes one', async () => {
    // The Mesha Stele is of about 840 BC. Printed from the column the tooltip
    // read "(-840)" while the dialog this tile opens read "840 BC" — the
    // disagreement one spelling of a made date ends (`madeWords`, #731).
    renderTile({ artists: ['Mesha'], made: { year: -840, month: null, day: null, span: null, circa: false } });

    fireEvent.mouseOver(screen.getByRole('button', { name: /Mesha Stele/ }));

    expect(await screen.findByRole('tooltip')).toHaveTextContent('(840 BC)');
  });

  it('keeps saying what the press will do, rather than describing the work', () => {
    // Without `describeChild` MUI writes the tooltip into the child's `aria-label`,
    // and the announcement becomes the description instead of the action.
    renderTile({ artists: ['Mesha'] });

    expect(screen.getByRole('button', { name: /Mesha Stele — mark as seen/ }))
      .toBeInTheDocument();
  });

  it('names the photographer on the picture it draws, as a badge beside the tile’s own control', () => {
    renderTile();

    // A works grid: the credit is the © on the picture (ADR-0182), a button of
    // its own rather than one nested in the tile's.
    const badge = screen.getByRole('button', { name: /^Picture credit: © Mbzt/ });
    expect(screen.getByRole('button', { name: /Mesha Stele — mark as seen/ })).not.toContainElement(badge);
  });

  it('takes the credit away with a picture that did not arrive', () => {
    renderTile();

    fireEvent.error(screen.getByAltText('Mesha Stele'));

    expect(screen.queryByRole('button', { name: /Picture credit/ })).not.toBeInTheDocument();
    // The tile stays, and stays operable: the work is still there to be marked.
    expect(screen.getByRole('button', { name: /Mesha Stele/ })).toBeInTheDocument();
  });

  it('says where a find was dug up, in Map mode\'s words', () => {
    // The Mesha Stele is at the Louvre and was found at Dhiban: a tile naming
    // only the museum tells a traveller the smaller half of what the thing is
    // (ADR-0058). Map mode's row has said so since #581; this is the same
    // sentence on the other surface (#885).
    renderTile({ found_at: { qid: 'Q337376', label: 'Dhiban' } });

    expect(screen.getByText('found at Dhiban')).toBeInTheDocument();
  });

  it('says nothing about a find spot for a work that has none', () => {
    renderTile();

    expect(screen.queryByText(/found at/)).not.toBeInTheDocument();
  });

  it('makes the spot a way to the site where the catalogue holds it, as the map\'s row does', () => {
    render(
      <MemoryRouter initialEntries={['/discover/wv/5/r/6918-attica/e/14551-athens?kind=5']}>
        <ContentTile
          content={work({
            name: 'Mask of Agamemnon', external_id: 'Q1126741',
            found_at: { qid: 'Q131594', label: 'Mycenae' },
            found_at_site: {
              id: 14730, name: 'Mycenae', kind_id: 5,
              regions: [{ id: 6922, name: 'Peloponnese', world_view_id: 5, world_view_name: 'Administrative' }],
            },
          })}
          isViewed={false}
          isAuthenticated={false}
          onToggleViewed={vi.fn()}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText(/found at/)).toHaveTextContent('found at Mycenae');
    expect(screen.getByRole('button', { name: 'Mycenae' })).toBeInTheDocument();
  });
});
