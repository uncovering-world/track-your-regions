import { useEffect, useRef, useState } from 'react';
import { Box, Button, Skeleton } from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import { useExperienceContext } from '../../hooks/useExperienceContext';
import { useNavigation } from '../../hooks/useNavigation';
import { lazyChunk } from '../../utils/lazyChunk';
import { ChunkBoundary } from '../shared/ChunkBoundary';
import { LazyVisitRemovedLine } from '../shared/lazyVisitTrips';
import { partsCode } from './partsCode';
import { fetchOpenPlace, openPlaceHere } from './placePageAhead';

const LazyOpenPlace = lazyChunk(fetchOpenPlace);

/**
 * The open place over the region it was opened from (ADR-0314). The region stays under it as it
 * was left, so the way back lands on the same tile of the same list.
 */
export function PlaceView() {
  const { regionId, selectedExperienceId, setSelectedExperienceId, selectedPointId, getExperienceById } = useExperienceContext();
  const { selectedRegion } = useNavigation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [OpenPlace] = useState(() => openPlaceHere() ?? LazyOpenPlace);
  const place = selectedExperienceId === null ? undefined : getExperienceById(selectedExperienceId);

  // Beside the page's own code, not after it.
  const asksForParts = selectedPointId !== null || place?.has_parts === true;
  useEffect(() => { if (asksForParts) partsCode.ask(); }, [asksForParts]);

  // Another place, or one part of it, is read from its top.
  useEffect(() => { scrollRef.current?.scrollTo({ top: 0 }); }, [selectedExperienceId, selectedPointId]);

  return (
    <Box
      data-experience-panel=""
      sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', bgcolor: 'background.paper' }}
    >
      <Box sx={{ px: { xs: 1, sm: 2 }, py: 0.5, flexShrink: 0 }}>
        <Button color="inherit" startIcon={<ChevronLeftIcon />} onClick={() => setSelectedExperienceId(null)} sx={{ color: 'text.secondary' }}>
          {selectedRegion?.name ?? 'Back'}
        </Button>
      </Box>
      {/* The Undo of an untick that took trips with it (#2120): the list's own is hidden under the place. */}
      <LazyVisitRemovedLine scope={regionId} />
      <Box ref={scrollRef} sx={{ flex: 1, minHeight: 0, overflowY: 'auto', position: 'relative' }}>
        {place
          ? <ChunkBoundary isPage fallback={<PlaceOnItsWay />}><OpenPlace key={place.id} place={place} scrollRef={scrollRef} /></ChunkBoundary>
          : <PlaceOnItsWay />}
      </Box>
    </Box>
  );
}

function PlaceOnItsWay() {
  return (
    <Box aria-busy sx={{ px: { xs: 2, sm: 3 } }}>
      <Skeleton width="70%" height={48} />
      <Skeleton width="40%" />
    </Box>
  );
}
