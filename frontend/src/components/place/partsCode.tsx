import { Box, Button, Skeleton } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { codeAhead } from '../../utils/codeAhead';
import { ChunkBoundary } from '../shared/ChunkBoundary';
import type { CardLocationListProps } from '../ExperienceList/CardLocationList';
import type { PointCardProps } from '../shared/PointCard';

/** The list of a place's parts and the card of one of them: most places have none, and their pages load neither. */
export const partsCode = codeAhead(() => import('./parts'));

/** A list that could not be fetched leaves the rest of the place's page as it is. */
export function PartsList(props: CardLocationListProps) {
  return <ChunkBoundary><FetchedList {...props} /></ChunkBoundary>;
}

function FetchedList(props: CardLocationListProps) {
  const parts = partsCode.use(true);
  return parts && <parts.CardLocationList {...props} />;
}

/** Another part asks for the code again where it could not be fetched. */
export function PartCard(props: PointCardProps) {
  const wayBack = <Button color="inherit" startIcon={<ArrowBackIcon />} onClick={props.onBack} sx={{ mx: 1 }}>{props.object.name}</Button>;
  return <ChunkBoundary askedFor={props.pointId} isPage wayBack={wayBack}><FetchedCard {...props} /></ChunkBoundary>;
}

function FetchedCard(props: PointCardProps) {
  const parts = partsCode.use(true);
  return parts ? <parts.PointCard {...props} /> : <BodyOnItsWay />;
}

/** The picture and the text while the place's reads are on their way. */
export function BodyOnItsWay() {
  return (
    <Box aria-busy data-testid="place-on-its-way" sx={{ mt: 2.5 }}>
      <Skeleton variant="rounded" height={260} sx={{ mb: 2 }} />
      <Skeleton width="80%" />
      <Skeleton width="60%" />
    </Box>
  );
}
