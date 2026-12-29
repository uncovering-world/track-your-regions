/**
 * What stands where a place stood, on both places' cards (#3022): Nelson's
 * Pillar reads "Replaced by Spire of Dublin (2003)", and the Spire "Stands
 * where Nelson's Pillar stood (1809–1966)". They are two places, so a visit to
 * one is none to the other, and neither card offers the other's tick.
 */

import { Typography } from '@mui/material';
import type { ExperienceDetail } from '../../api/experiences';
import { sinceYear, stoodYears } from './noLongerWords';
import { PlaceLink } from './PlaceLink';

type Details = Pick<ExperienceDetail, 'replaced_by' | 'replaces' | 'gone'>;

const inBrackets = (words: string | null): string => (words ? ` (${words})` : '');

export function ReplacementLines({ details, mb = 1.5 }: { details: Details | undefined; mb?: number }) {
  if (!details) return null;
  return (
    <>
      {details.replaced_by.map(place => (
        <Typography key={`by-${place.id}`} variant="body2" sx={{ mb }}>
          Replaced by <PlaceLink place={place} />{inBrackets(sinceYear(place))}
        </Typography>
      ))}
      {details.replaces.map(place => (
        <Typography key={`of-${place.id}`} variant="body2" sx={{ mb }}>
          {/* A place gone in its turn, as the second of three theatres on one site, stood there too. */}
          {details.gone ? 'Stood' : 'Stands'} where <PlaceLink place={place} /> stood{inBrackets(stoodYears(place))}
        </Typography>
      ))}
    </>
  );
}
