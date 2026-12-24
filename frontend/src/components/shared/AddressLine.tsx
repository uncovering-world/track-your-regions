/**
 * A card's address line (ADR-0312): where the place is, as a person says it,
 * "Palais Wilczek, Herrengasse 5", on a line of its own after the chips. Map
 * mode's card and Discover's draw it alike. The credit an address of the map's
 * owes is `PlaceMapCredit`'s, lower on the same card.
 *
 * As of a past year a place that moved since is where it stood then (#2893), and
 * its address is today's, so it is not said there.
 */

import { Typography } from '@mui/material';
import type { Experience, ExperienceDetail } from '../../api/experiences';
import { addressText } from '../../utils/placeAddress';

interface AddressLineProps {
  /** The place as its list shows it, now or as of a past year. */
  place: Pick<Experience, 'stood_at'>;
  /** The place as its own read answers it, or undefined while that read is on its way. */
  details: Pick<ExperienceDetail, 'address'> | undefined;
}

export function AddressLine({ place, details }: AddressLineProps) {
  const text = addressText(details?.address);
  if (text === null || place.stood_at) return null;
  return <Typography variant="body2" sx={{ mb: 1.5, overflowWrap: 'anywhere' }}>{text}</Typography>;
}
