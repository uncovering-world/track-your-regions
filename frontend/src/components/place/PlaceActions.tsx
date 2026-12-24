import { Box, Button } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import CurateIcon from '@mui/icons-material/Tune';
import UnrejectIcon from '@mui/icons-material/Undo';
import { useLocation } from 'react-router';
import type { REGION_REFUSAL_REASON_CODES } from '@tyr/shared/curationLog';
import type { Experience, ExperienceDetail } from '../../api/experiences';
import { useVisitedExperiences } from '../../hooks/useVisitedExperiences';
import { cardUrl } from '../../utils/appUrl';
import { lazyChunk } from '../../utils/lazyChunk';
import { VisitedStatusButton } from '../ExperienceList/VisitedStatusButton';
import { ChunkBoundary } from '../shared/ChunkBoundary';
import { CountedFromCaption } from '../shared/LiesWithinLines';
import type { Reasoned } from '../shared/reasonList';
import { ShareButton } from '../shared/ShareButton';
import { VISIT_BUTTON_LABEL, offersWholeTick, visitedLabel, type VisitCount } from '../shared/visitWords';
import { WholeVisitButton } from '../shared/WholeVisitButton';

/** A curator's *Remove ▾* on a rejected place, fetched when one is drawn: no visitor's page holds it (#863). */
const RemoveFromRegionMenuChunk = lazyChunk(
  () => import('../ExperienceList/RemoveFromRegionMenu').then(m => ({ default: m.RemoveFromRegionMenu })),
);

interface PlaceActionsProps {
  experience: Experience;
  shownName: string;
  /** A signed-in traveller's, where a visit can be recorded. */
  canTick: boolean;
  /** The page lists the place's parts, which are what is ticked (#2120). */
  listsPlaces: boolean;
  locationsResolved: boolean;
  details: ExperienceDetail | undefined;
  visitCount: VisitCount | null;
  visitWritePending: boolean;
  onTogglePlace: (experienceId: number, tick: boolean) => void;
  onCurate?: () => void;
  onUnreject?: () => void;
  onRemoveFromRegion?: (why: Reasoned<typeof REGION_REFUSAL_REASON_CODES>) => void;
}

/** What can be done with the open place, under its name: the traveller's own first, a curator's last. */
export function PlaceActions({
  experience, shownName, canTick, listsPlaces, locationsResolved, details, visitCount, visitWritePending,
  onTogglePlace, onCurate, onUnreject, onRemoveFromRegion,
}: PlaceActionsProps) {
  const { pathname, search } = useLocation();
  const sharePath = cardUrl(pathname, search, experience);
  const { visitedStatusOf, isWholeTicked, progressOf, countedFromOf } = useVisitedExperiences();
  const visitedStatus = visitedStatusOf(experience.id);
  // Visited only through a place within it (#2125): its own tick is still to give.
  const countedFrom = countedFromOf(experience.id);
  const ownTick = countedFrom ? 'not_visited' : visitedStatus;
  const wholeTicked = isWholeTicked(experience.id);

  return (
    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap', mt: 2 }}>
      {canTick && !listsPlaces && (
        <Button
          variant="contained"
          disabled={visitWritePending}
          aria-pressed={ownTick === 'visited'}
          onClick={() => onTogglePlace(experience.id, ownTick === 'not_visited')}
          startIcon={ownTick === 'visited' ? <CheckIcon /> : null}
          color={ownTick === 'visited' ? 'success' : 'primary'}
        >
          {VISIT_BUTTON_LABEL[ownTick]}
        </Button>
      )}
      {canTick && countedFrom && <CountedFromCaption name={countedFrom} />}
      {/* Only once the batch has settled: a place shown at more than one point is
          counted over them, and a zero read before them is a guess. */}
      {canTick && listsPlaces && locationsResolved && (
        <VisitedStatusButton
          visitedStatus={visitedStatus}
          count={visitCount}
          label={visitedLabel(experience, visitedStatus === 'visited')}
        />
      )}
      {canTick && offersWholeTick(experience, details, { ticked: wholeTicked, progress: progressOf(experience.id) }) && (
        <WholeVisitButton
          experienceId={experience.id}
          disabled={visitWritePending}
          ticked={wholeTicked}
          onToggle={() => onTogglePlace(experience.id, !wholeTicked)}
        />
      )}
      {/* Only where the page's address can name this place (#1192). */}
      {sharePath && <ShareButton url={`${window.location.origin}${sharePath}`} title={shownName} />}
      {onUnreject && (
        <Button variant="outlined" startIcon={<UnrejectIcon />} onClick={onUnreject}>Unreject</Button>
      )}
      {onRemoveFromRegion && <ChunkBoundary><RemoveFromRegionMenuChunk onRemove={onRemoveFromRegion} /></ChunkBoundary>}
      {onCurate && <Button variant="outlined" startIcon={<CurateIcon />} onClick={onCurate}>Curate</Button>}
    </Box>
  );
}
