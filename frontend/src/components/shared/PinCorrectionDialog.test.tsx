/**
 * A curator corrects a place from its pin (#2652): the pin names the place, and
 * the correction is written on that place, with nothing to read first.
 */

import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('./PointPreviewDialog', () => ({
  PointPreviewDialog: ({ name, correction }: {
    name: string;
    correction?: { place: { placeId: number; experienceId: number; latitude: number; longitude: number } };
  }) => (
    <div role="dialog">
      <span>{`opened ${name}`}</span>
      <span>
        {correction
          ? `corrects place ${correction.place.placeId} of ${correction.place.experienceId} at ${correction.place.latitude}, ${correction.place.longitude}`
          : 'corrects nothing'}
      </span>
    </div>
  ),
}));

import { PinCorrectionDialog, type PinToCorrect } from './PinCorrectionDialog';

// A component of Seville's site: its pin names its own place, not the site.
const SEVILLE = 2001;
const ALCAZAR_PIN: PinToCorrect = { id: 2002, name: 'Alcázar of Seville', latitude: 37.3833, longitude: -5.991 };

describe('a correction from a pin', () => {
  it('opens on the pin and corrects the place the pin names, at its coordinate', () => {
    render(
      <PinCorrectionDialog
        experience={{ id: SEVILLE, name: 'Cathedral, Alcázar and Archivo de Indias in Seville' }}
        pin={ALCAZAR_PIN} onClose={vi.fn()} onDone={vi.fn()}
      />,
    );
    expect(screen.getByText('opened Alcázar of Seville')).toBeInTheDocument();
    expect(screen.getByText('corrects place 2002 of 2001 at 37.3833, -5.991')).toBeInTheDocument();
  });
});
