/**
 * A curator's correction of a place from its pin, on a card's list of places
 * (#583): Map mode's card and Discover's panel open it alike.
 *
 * A reader's pin names its place (ADR-0232 decision 3), and a place holds one
 * coordinate, so the correction is written on the place the pin names
 * (`correctPlace`): the object itself, or one of its parts.
 */

import { pointOfRow, locationLabel } from '../../utils/locationLabel';
import { PointPreviewDialog } from './PointPreviewDialog';

/** A pin as a card's row carries it: its place's id, name, reference and coordinate. */
export interface PinToCorrect {
  id: number;
  name: string | null;
  externalRef?: string | null;
  latitude: number;
  longitude: number;
}

export function PinCorrectionDialog({ experience, pin, regionId, onClose, onDone }: {
  experience: { id: number; name: string };
  pin: PinToCorrect;
  /** The region whose batch drew the pin, where the caller is looking at a region's map. */
  regionId?: number | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  return (
    <PointPreviewDialog
      open
      onClose={onClose}
      name={locationLabel(pointOfRow(pin))}
      latitude={pin.latitude}
      longitude={pin.longitude}
      correction={{
        place: {
          placeId: pin.id,
          experienceId: experience.id,
          objectName: experience.name,
          name: pin.name,
          latitude: pin.latitude,
          longitude: pin.longitude,
          regionId,
        },
        onDone,
      }}
    />
  );
}
