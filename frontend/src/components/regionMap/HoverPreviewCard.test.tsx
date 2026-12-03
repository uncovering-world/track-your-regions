/**
 * The map's hover card over one part of a serial site (#1270): the part's own
 * picture where it has one, and the whole site's otherwise, said beside the
 * credit — Prehistoric Pile Dwellings around the Alps, whose parts "See" and
 * "Riesi" are different villages on different lakes.
 */

import { describe, it, expect, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { HoverProvider, useHoverActions } from '../../hooks/useHoverContext';
import { HoverPreviewCard } from './HoverPreviewCard';

// The traveller has seen Maman (1581), at its cast in Bilbao, and nothing else.
vi.mock('../../hooks/useVisitedExperiences', () => ({
  useVisitedExperiences: () => ({ visitedStatusOf: (id: number) => (id === 1581 ? 'visited' : 'not_visited') }),
}));

let actions: ReturnType<typeof useHoverActions>;
function GrabActions() {
  actions = useHoverActions();
  return null;
}

function renderCard() {
  return render(
    <HoverProvider>
      <GrabActions />
      <HoverPreviewCard mapRef={{ current: null }} mapLoaded={false} />
    </HoverProvider>,
  );
}

const preview = {
  experienceId: 418,
  experienceName: 'Prehistoric Pile Dwellings around the Alps',
  locationId: 9001,
  locationName: 'See (1363-061)',
  kindName: 'World Heritage Sites',
  kindId: 1,
  imageUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Pfahlbauten.jpg',
  imageCredit: null,
  longitude: 9.0,
  latitude: 47.5,
};
const NOTE = "The whole site's picture; this part has none of its own";

describe('HoverPreviewCard over a part of a serial site', () => {
  it("says the picture is the whole site's where the part has none", () => {
    renderCard();
    act(() => actions.setHoverPreview({ ...preview, pictureOfObject: true }));
    expect(screen.getByText(NOTE)).toBeInTheDocument();
  });

  it('says nothing over a part showing its own picture', () => {
    renderCard();
    act(() => actions.setHoverPreview({ ...preview, pictureOfObject: false }));
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });

  it('says nothing where no part is named, as over a museum', () => {
    renderCard();
    act(() => actions.setHoverPreview({ ...preview, locationName: null, pictureOfObject: true }));
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();
  });
});

describe("a cast's pin of a work cast more than once (ADR-0232 decision 4)", () => {
  const minato = {
    ...preview, experienceId: 1581, experienceName: 'Maman', locationName: 'Minato', kindName: 'Public art', kindId: 3,
    imageUrl: null, castGroup: true,
  };

  it('carries the work\'s name, the place it stands at under it, and that the traveller has seen it', () => {
    renderCard();
    act(() => actions.setHoverPreview(minato));
    expect(screen.getByText('Maman')).toBeTruthy();
    expect(screen.getByText('Minato')).toBeTruthy();
    expect(screen.getByText('You have seen it')).toBeTruthy();
  });

  it('says nothing of a visit on a work not seen, nor on a place that is no cast', () => {
    renderCard();
    act(() => actions.setHoverPreview({ ...minato, experienceId: 978 }));
    expect(screen.queryByText('You have seen it')).toBeNull();
    act(() => actions.setHoverPreview({ ...preview, experienceId: 1581 }));
    expect(screen.queryByText('You have seen it')).toBeNull();
  });
});
