/**
 * A card's address line (ADR-0312): where the place is, as a person says it,
 * "Palais Wilczek, Herrengasse 5", on a line of its own, with the button that
 * copies the line as it is shown. The place's page and
 * Discover's panel draw it alike. The credit an address of the map's
 * owes is `PlaceMapCredit`'s, lower on the same card.
 *
 * As of a past year a place that moved since is where it stood then (#2893), and
 * its address is today's, so it is not said there.
 */

import { Typography } from '@mui/material';
import type { Experience, ExperienceDetail } from '../../api/experiences';
import { addressText } from '../../utils/placeAddress';
import { CopyButton } from './CopyButton';

interface AddressLineProps {
  /** The place as its list shows it, now or as of a past year. */
  place: Pick<Experience, 'stood_at'>;
  /** The place as its own read answers it, or undefined while that read is on its way. */
  details: Pick<ExperienceDetail, 'address' | 'address_typed'> | undefined;
}

export function AddressLine({ place, details }: AddressLineProps) {
  const text = addressText(details ?? {});
  if (text === null || place.stood_at) return null;
  return (
    // The button follows the last word of a line that wraps, and makes the line no taller than its text.
    <Typography variant="body2" sx={{ mb: 1.5, overflowWrap: 'anywhere', '& .MuiIconButton-root': { ml: 0.5, my: -0.75 } }}>
      {text}
      <CopyButton text={text} label={`Copy the address ${text}`} tooltip={`Copy “${text}”`} />
    </Typography>
  );
}
