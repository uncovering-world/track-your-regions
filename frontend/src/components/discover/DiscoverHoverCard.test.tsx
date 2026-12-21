/**
 * The treasures-inside chip on Discover's own hover card.
 *
 * `DiscoverHoverCard` renders the same shared `hoverPreview` object as map
 * mode's `HoverPreviewCard` (`useHoverContext.tsx`), so the chip answers to
 * the same rule here: a real count on an ordinary place shows it, and a
 * museum stays silent even with a real count, because every museum row
 * already carries works.
 */

import { describe, it, expect } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { HoverProvider, useHoverActions } from '../../hooks/useHoverContext';
import { DiscoverHoverCard } from './DiscoverHoverCard';

const ART_MUSEUMS = 2;
const PLACES_OF_WORSHIP = 4;

let actions: ReturnType<typeof useHoverActions>;
function GrabActions() {
  actions = useHoverActions();
  return null;
}

function renderCard() {
  return render(
    <HoverProvider>
      <GrabActions />
      <DiscoverHoverCard />
    </HoverProvider>,
  );
}

const basePreview = {
  experienceId: 1,
  experienceName: 'Uffizi Gallery',
  locationId: null,
  locationName: null,
  kindName: 'Art Museums',
  imageUrl: null,
  imageCredit: null,
  longitude: 11.26,
  latitude: 43.77,
};

describe('DiscoverHoverCard treasures-inside chip', () => {
  it('renders nothing at all with no hover', () => {
    const { container } = renderCard();

    expect(container).toBeEmptyDOMElement();
  });

  it('says how many treasures are inside for an ordinary place', () => {
    renderCard();

    act(() => {
      actions.setHoverPreview({ ...basePreview, kindId: PLACES_OF_WORSHIP, treasureCount: 3 });
    });

    expect(screen.getByText('3 treasures inside')).toBeInTheDocument();
  });

  it('stays silent for a museum, even with a real count', () => {
    renderCard();

    act(() => {
      actions.setHoverPreview({ ...basePreview, kindId: ART_MUSEUMS, treasureCount: 55 });
    });

    expect(screen.getByText('Uffizi Gallery')).toBeInTheDocument();
    expect(screen.queryByText(/treasures inside/)).not.toBeInTheDocument();
  });
});

describe('DiscoverHoverCard finds-on-view chip', () => {
  it('says the finds of a site are on view, whatever the treasures chip says', () => {
    // Mycenae: the Mask of Agamemnon and its sibling, both in Athens (#907).
    renderCard();

    act(() => {
      actions.setHoverPreview({
        ...basePreview, experienceName: 'Mycenae', kindName: null, kindId: 5, findsCount: 2,
      });
    });

    expect(screen.getByText('2 finds on view')).toBeInTheDocument();
  });

  it('stays silent for a place with none', () => {
    renderCard();

    act(() => {
      actions.setHoverPreview({ ...basePreview, kindId: PLACES_OF_WORSHIP, findsCount: 0 });
    });

    expect(screen.queryByText(/on view/)).not.toBeInTheDocument();
  });

  it('draws no stray zero when a place has no kind name and nothing to count', () => {
    renderCard();

    act(() => {
      actions.setHoverPreview({
        ...basePreview, kindName: null, kindId: PLACES_OF_WORSHIP, treasureCount: 0, findsCount: 0,
      });
    });

    expect(screen.queryByText('0')).not.toBeInTheDocument();
  });
});

describe("the marks of the place's list row (#3309, ADR-0274 decision 5)", () => {
  const since = (year: number) => ({ since: { year, month: null, day: null, span: null, circa: false } });
  const place = { ...basePreview, kindId: PLACES_OF_WORSHIP };

  it('says the Pergamon Museum is closed, and St. Nicholas in Hamburg in ruins', () => {
    renderCard();
    act(() => actions.setHoverPreview({
      ...place, experienceName: 'Pergamon Museum', marks: { closure: { until: { year: 2027, month: null, day: null }, why: 'renovation' } },
    }));
    expect(screen.getByText('Closed until 2027')).toBeInTheDocument();
    act(() => actions.setHoverPreview({ ...place, experienceName: 'St. Nicholas', marks: { ruin: since(1943) } }));
    expect(screen.getByText('In ruins since 1943')).toBeInTheDocument();
    expect(screen.queryByText('Closed until 2027')).not.toBeInTheDocument();
  });

  it('says the Old Synagogue in Kraków is not in worship', () => {
    renderCard();
    act(() => actions.setHoverPreview({ ...place, experienceName: 'Old Synagogue', marks: { secular: since(1958) } }));
    expect(screen.getByText('Not in worship since 1958')).toBeInTheDocument();
  });

  it('lists the names alone where outlines overlap', () => {
    renderCard();
    act(() => actions.setHoverPreview({
      ...place, marks: { ruin: since(1943) },
      placesHere: [
        { experienceId: 1, name: 'Red Square', kindName: null, color: '#000' },
        { experienceId: 2, name: 'Kremlin', kindName: null, color: '#000' },
      ],
    }));
    expect(screen.queryByText('In ruins since 1943')).not.toBeInTheDocument();
  });
});
