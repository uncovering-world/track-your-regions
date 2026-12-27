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

  it("describes the picture as what it shows: the site's own, or the part's", () => {
    renderCard();
    const words = { title: 'See', under: `Part of ${preview.experienceName}`, isPart: true };
    act(() => actions.setHoverPreview({ ...preview, words, pictureOfObject: true }));
    expect(screen.getByRole('img', { name: preview.experienceName })).toBeInTheDocument();
    act(() => actions.setHoverPreview({ ...preview, words, pictureOfObject: false }));
    expect(screen.getByRole('img', { name: 'See' })).toBeInTheDocument();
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
    expect(screen.queryByText('Primary location')).not.toBeInTheDocument();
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

describe("the marks of the place's list row (#3309, ADR-0274 decision 5)", () => {
  const since = (year: number) => ({ since: { year, month: null, day: null, span: null, circa: false } });
  const place = preview;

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
