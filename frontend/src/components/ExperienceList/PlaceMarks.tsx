import { Box } from '@mui/material';
import type { ListedPlace } from '../../utils/personRows';
import { inDangerLabel } from '../../utils/dangerLabel';
import { plural } from '../../utils/plural';
import { useVisitedExperiences } from '../../hooks/useVisitedExperiences';
import { useAuth } from '../../hooks/useAuth';
import { NewChip } from '../shared/NewChip';
import { NoLongerChip } from '../shared/NoLongerChip';
import { OpeningMarks } from '../shared/OpeningMarks';
import { KnownWorldwideChip } from '../shared/KnownWorldwideChip';
import type { SectionMark } from '../shared/sectionMarks';
import { castGroupCount, placesCount, wholeCountLabel } from '../shared/visitWords';

/** What ended, where the place is held by its kind's section alone. */
export const endingOf = (place: object): SectionMark | undefined =>
  ('no_longer' in place ? place.no_longer as SectionMark : undefined);

interface PlaceMarksProps {
  place: ListedPlace;
  /** Every place on the list is of somebody known worldwide, or their name above says it. */
  worldwideSaid: boolean;
}

/** What a reader should know of a place before opening it: what is new, closed or gone, and how much there is to see. */
export function PlaceMarks({ place, worldwideSaid }: PlaceMarksProps) {
  const { isAuthenticated } = useAuth();
  const { progressOf } = useVisitedExperiences();
  const ending = endingOf(place);
  const holds = [
    place.in_danger ? inDangerLabel(place.danger_since) : null,
    place.treasure_count ? plural(place.treasure_count, 'work') : null,
    place.finds_count ? `${plural(place.finds_count, 'find')} in museums` : null,
    partsWords(place, isAuthenticated, progressOf),
  ].filter(Boolean);
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 0.75, rowGap: 0.25, mt: 0.25, '&:empty': { display: 'none' } }}>
      {place.is_new && <NewChip />}
      {ending && <NoLongerChip mark={ending} kindId={place.kind_id} kindName={place.kind_name} />}
      <OpeningMarks closure={place.closure} season={place.season} ruin={place.ruin} secular={place.secular} />
      {!worldwideSaid && <KnownWorldwideChip place={place} on="row" />}
      {holds.length > 0 && <Box component="span" sx={{ typography: 'caption', color: 'text.secondary' }}>{holds.join(', ')}</Box>}
    </Box>
  );
}

/** How many parts a place has, or how many of them the traveller saw: "34 places", "1 of 34" (ADR-0206). */
function partsWords(
  place: ListedPlace, isAuthenticated: boolean, progressOf: ReturnType<typeof useVisitedExperiences>['progressOf'],
): string | null {
  if (place.cast_group) return castGroupCount(place.leaf_count)?.text ?? null;
  if (place.has_parts) return wholeCountLabel(place.leaf_count, progressOf(place.id), isAuthenticated)?.text ?? null;
  return (place.location_count ?? 0) > 1 ? placesCount(place.location_count).text : null;
}
