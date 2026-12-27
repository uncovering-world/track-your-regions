import { memo, useEffect, useRef } from 'react';
import { Box, Button, ButtonBase, Typography, styled } from '@mui/material';
import type { ExperienceLocation } from '../../api/experiences';
import { subscribeToHoverTarget, useHoverActions } from '../../hooks/useHoverContext';
import { useAuth } from '../../hooks/useAuth';
import { usePinVisits, useVisitWritePending } from '../../hooks/useVisitedExperiences';
import { locationLabel, pointOfRow } from '../../utils/locationLabel';
import type { ListedPlace } from '../../utils/personRows';
import { PlaceTitle } from '../shared/PlaceTitle';
import { pinRowKey } from '../shared/visitRemovals';
import { TickButton } from './PlaceTick';

export const partName = (part: ExperienceLocation): string =>
  locationLabel(pointOfRow({ name: part.name, externalRef: part.external_ref, latitude: part.latitude, longitude: part.longitude }));

/** What stands under this head: the parts of one whole, and how many of all it has are in the region. */
export function PartsHead({ whole, here }: { whole: ListedPlace; here: number }) {
  const all = Math.max(whole.leaf_count ?? here, here);
  let words = `The ${here.toLocaleString()} places of ${whole.name}`;
  if (all === 1) words = `The place of ${whole.name}`;
  else if (all > here) words = `${here.toLocaleString()} of the ${all.toLocaleString()} places of ${whole.name} ${here === 1 ? 'is' : 'are'} here`;
  return <Typography component="h3" variant="subtitle2" sx={{ pt: 0.5, pb: 0.5 }}>{words}</Typography>;
}

const Row = styled(Box)(({ theme }) => ({
  display: 'flex', alignItems: 'center', minHeight: 44, paddingLeft: theme.spacing(1.5), borderLeft: '2px solid', borderColor: theme.palette.divider,
  '&:hover, &[data-hovered]': { backgroundColor: theme.palette.action.hover, borderColor: theme.palette.text.primary },
}));

/** One part of an unfolded whole: it answers the pointer with its own dot, opens its own page and has its own tick. */
export const PartRow = memo(function PartRow({ whole, part, onOpen, onTicked }: {
  whole: ListedPlace;
  part: ExperienceLocation;
  onOpen: (whole: ListedPlace, part: ExperienceLocation) => void;
  onTicked: (row: number) => void;
}) {
  const { store, setHoveredFromList } = useHoverActions();
  const { isAuthenticated } = useAuth();
  const { isPinTicked, tickPin, untickPin } = usePinVisits();
  const pending = useVisitWritePending();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => subscribeToHoverTarget(store, ({ hoveredLocationId }) => {
    ref.current?.toggleAttribute('data-hovered', hoveredLocationId === part.id);
  }), [store, part.id]);
  const name = partName(part);
  const visited = isPinTicked(part.id);
  return (
    <Row ref={ref} onMouseEnter={() => setHoveredFromList(whole.id, part.id)} onMouseLeave={() => setHoveredFromList(null)}>
      <ButtonBase data-part={part.id} data-whole={whole.id} onClick={() => onOpen(whole, part)} sx={{ flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'flex-start', textAlign: 'left', typography: 'body2', overflowWrap: 'anywhere' }}>
        <PlaceTitle name={name} />
      </ButtonBase>
      {isAuthenticated && (
        <TickButton
          name={name} visited={visited} disabled={pending}
          onClick={() => {
            if (visited) { untickPin(part.id); return; }
            onTicked(pinRowKey(part.id));
            tickPin(part.id);
          }}
        />
      )}
    </Row>
  );
});

/** The way to every part of a whole that has many, and back to the first of them. */
export function MoreParts({ whole, here, all, onToggle }: { whole: ListedPlace; here: number; all: boolean; onToggle: (id: number) => void }) {
  return (
    <Button size="small" aria-expanded={all} onClick={() => onToggle(whole.id)} sx={{ my: 0.5 }}>
      {all ? 'Show fewer places' : `Show all ${here.toLocaleString()} places`}
    </Button>
  );
}
