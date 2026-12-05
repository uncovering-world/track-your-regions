/**
 * A curator's correction of a place from its pin, on a card's list of places
 * (#583): Map mode's card and Discover's panel open it alike.
 *
 * A reader's pin names its place (ADR-0232 decision 3), and a correction is
 * still written on a stored point of it (`editLocation`) until the point
 * correction is keyed to the place (#2652). So the dialog reads the object's
 * points, a curator's read, and corrects the place's point the pin stands on,
 * the nearest of its points where a place holds two (the Monastery of Saint
 * John of Rila). A place with no stored point, standing on an outline alone,
 * is shown and not corrected.
 */

import { useMemo } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { fetchExperiencePoints, type ExperiencePoint } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import { locationLabel, pointOfRow } from '../../utils/locationLabel';
import { PointPreviewDialog } from './PointPreviewDialog';

/** A pin as a card's row carries it: its place's id, name, reference and coordinate. */
export interface PinToCorrect {
  id: number;
  name: string | null;
  externalRef?: string | null;
  latitude: number;
  longitude: number;
}

/** The stored point of the pin's place nearest the pin, or null where the place holds none. */
export function pointOfPin(points: readonly ExperiencePoint[], pin: PinToCorrect): ExperiencePoint | null {
  let best: ExperiencePoint | null = null;
  let bestDistance = Infinity;
  for (const point of points) {
    if (point.place_id !== pin.id) continue;
    const distance = (point.latitude - pin.latitude) ** 2 + (point.longitude - pin.longitude) ** 2;
    if (distance < bestDistance) {
      best = point;
      bestDistance = distance;
    }
  }
  return best;
}

export function PinCorrectionDialog({ experience, pin, regionId, onClose, onDone }: {
  experience: { id: number; name: string };
  pin: PinToCorrect;
  /** The region whose batch drew the pin, where the caller is looking at a region's map. */
  regionId?: number | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: queryKeys.experience.points(experience.id),
    queryFn: () => fetchExperiencePoints(experience.id),
  });
  const point = useMemo(() => (data ? pointOfPin(data.points, pin) : undefined), [data, pin]);
  const name = locationLabel(pointOfRow(pin));

  // A failed read is said, never shown as a place with nothing to correct.
  if (isError && !data) {
    return (
      <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
        <DialogTitle>{name}</DialogTitle>
        <DialogContent>
          <Alert severity="error">
            The place's points could not be read, so it cannot be corrected now. Nothing was changed.
          </Alert>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Close</Button>
          <Button variant="contained" disabled={isFetching} onClick={() => void refetch()}>Try again</Button>
        </DialogActions>
      </Dialog>
    );
  }

  // While the points are read the place is shown, and its correction opens once they are.
  return (
    <PointPreviewDialog
      open
      onClose={onClose}
      name={name}
      latitude={pin.latitude}
      longitude={pin.longitude}
      correction={point ? {
        place: {
          locationId: point.id,
          experienceId: experience.id,
          objectName: experience.name,
          name: point.name,
          latitude: point.latitude,
          longitude: point.longitude,
          regionId,
        },
        onDone,
      } : undefined}
    />
  );
}
