import { REGION_REFUSAL_REASON_CODES } from '@tyr/shared/curationLog';
import type { Reasoned } from '../shared/reasonList';
import { ReasonedButton } from '../shared/ReasonPick';

/**
 * A curator's *Remove ▾* on a rejected row of a region's list (#863): the
 * place leaves the region with the reason picked from its list, once the
 * button that says so is pressed (#2676). Its caller holds the clicks that
 * bubble from the list's portal, so a pick does not toggle the card.
 */
export function RemoveFromRegionMenu({ onRemove }: {
  onRemove: (why: Reasoned<typeof REGION_REFUSAL_REASON_CODES>) => void;
}) {
  return (
    <ReasonedButton
      label="Remove"
      heading="Remove from this region entirely"
      reasons={REGION_REFUSAL_REASON_CODES}
      size="small"
      variant="text"
      color="error"
      onRecord={(reasonCode, note) => onRemove({ reasonCode, note })}
    />
  );
}
