/**
 * A curator corrects a place from its pin (#2652): the pin names the place,
 * and the correction is written on the stored point of that place the pin
 * stands on, until the correction is keyed to the place.
 */

import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('../../api/curation', () => ({ fetchExperiencePoints: vi.fn() }));
vi.mock('./PointPreviewDialog', () => ({
  PointPreviewDialog: ({ name, correction }: { name: string; correction?: { place: { locationId: number } } }) => (
    <div role="dialog">
      <span>{`opened ${name}`}</span>
      <span>{correction ? `corrects point ${correction.place.locationId}` : 'corrects nothing'}</span>
    </div>
  ),
}));

import { fetchExperiencePoints, type ExperiencePoint } from '../../api/curation';
import { PinCorrectionDialog, pointOfPin, type PinToCorrect } from './PinCorrectionDialog';

const mockedPoints = fetchExperiencePoints as unknown as ReturnType<typeof vi.fn>;

/** A stored point of a place, in the curator's read. */
function point(id: number, objectId: number, placeId: number, latitude: number, longitude: number): ExperiencePoint {
  return {
    id, experience_id: objectId, place_id: placeId, name: null, external_ref: null, ordinal: 0, latitude, longitude, approximate: null,
    created_at: null, curated_fields: [], in_region: true, image_url: null, image_credit: null, wikipedia_url: null,
    curation_state: 'auto', refused_at: null, description: null, wikidata_item: null, is_part: false,
  };
}

// The Monastery of Saint John of Rila, which holds two stored points 131 m
// apart, is one pin, at the place's coordinate.
const RILA: PinToCorrect = { id: 13277, name: 'Monastery of Saint John of Rila', latitude: 42.1344, longitude: 23.3396 };
const AT_THE_PIN = point(16995, 13277, 13277, 42.1344, 23.3396);
const BESIDE_IT = point(13600, 13277, 13277, 42.1333, 23.3403);
// A component of Seville's site, which the site's read lists under the site
// and names by its own place.
const SEVILLE = 2001;
const ALCAZAR = 2002;
const ALCAZAR_PIN: PinToCorrect = { id: ALCAZAR, name: 'Alcázar of Seville', latitude: 37.3833, longitude: -5.9910 };
const ALCAZAR_POINT = point(33, SEVILLE, ALCAZAR, 37.3833, -5.9910);

describe('the point a pin corrects', () => {
  it("is the place's point nearest the pin, never another place's", () => {
    expect(pointOfPin([BESIDE_IT, ALCAZAR_POINT, AT_THE_PIN], RILA)?.id).toBe(16995);
  });

  it("is a component's own point on its site's read, which lists it under the site", () => {
    expect(pointOfPin([AT_THE_PIN, ALCAZAR_POINT], ALCAZAR_PIN)?.id).toBe(33);
  });

  it('is none for a place that holds no stored point', () => {
    expect(pointOfPin([ALCAZAR_POINT], RILA)).toBeNull();
  });

  it("opens the dialog on the pin and corrects the place's point the pin stands on", async () => {
    mockedPoints.mockResolvedValue({ experienceId: 13277, points: [BESIDE_IT, AT_THE_PIN] });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PinCorrectionDialog
          experience={{ id: 13277, name: 'Monastery of Saint John of Rila' }} pin={RILA} onClose={vi.fn()} onDone={vi.fn()}
        />
      </QueryClientProvider>,
    );
    expect(screen.getByText('opened Monastery of Saint John of Rila')).toBeInTheDocument();
    expect(await screen.findByText('corrects point 16995')).toBeInTheDocument();
  });

  it('says a failed read of the points and asks again on Try again, rather than showing nothing to correct', async () => {
    mockedPoints.mockReset();
    mockedPoints.mockRejectedValueOnce(new Error('503')).mockResolvedValueOnce({ experienceId: 13277, points: [AT_THE_PIN] });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PinCorrectionDialog
          experience={{ id: 13277, name: 'Monastery of Saint John of Rila' }} pin={RILA} onClose={vi.fn()} onDone={vi.fn()}
        />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(/could not be read, so it cannot be corrected now/)).toBeInTheDocument();
    expect(screen.queryByText('corrects nothing')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('corrects point 16995')).toBeInTheDocument();
    expect(mockedPoints).toHaveBeenCalledTimes(2);
  });
});
