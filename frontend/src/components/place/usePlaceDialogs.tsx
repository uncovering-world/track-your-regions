import { useCallback, useState, type ReactNode } from 'react';
import { Alert, Snackbar } from '@mui/material';
import type { Experience, ExperienceTreasure } from '../../api/experiences';
import { useExperienceContext } from '../../hooks/useExperienceContext';
import type { LocationRowData } from '../ExperienceList/LocationRow';
import { LazyCurationDialog, LazyPinCorrectionDialog, LazyWorkPreviewDialog } from '../shared/lazyCurationDialogs';
import { useGoToMovedPlace } from './useGoToMovedPlace';
import { workToCorrect, type WorkToCorrect } from '../shared/workToCorrect';

/** A curator's three dialogs on the open place: the place itself, one of its parts, and one of its works. */
export function usePlaceDialogs(): {
  curate: (place: Experience) => void;
  correctPart: (place: Experience, part: LocationRowData) => void;
  correctWork: (place: Experience, work: ExperienceTreasure) => void;
  dialogs: ReactNode;
} {
  const { regionId, curatesRegion } = useExperienceContext();
  const goToMoved = useGoToMovedPlace();
  const [curated, setCurated] = useState<Experience | null>(null);
  const [part, setPart] = useState<{ place: Experience; part: LocationRowData } | null>(null);
  const [work, setWork] = useState<WorkToCorrect | null>(null);
  // What the last correction did: the page has no other line for it.
  const [notice, setNotice] = useState<string | null>(null);

  const correctPart = useCallback((place: Experience, corrected: LocationRowData) => setPart({ place, part: corrected }), []);
  const correctWork = useCallback(
    (place: Experience, corrected: ExperienceTreasure) => setWork(workToCorrect(place, corrected, regionId)), [regionId],
  );

  const dialogs = (
    <>
      <LazyCurationDialog
        experience={curated} regionId={regionId} curatesRegion={curatesRegion} onClose={() => setCurated(null)}
        onMoved={curated ? () => goToMoved(curated.id) : undefined}
      />
      {/* The region is named, so the read that draws the pin is asked again and the marker moves (#583). */}
      {part && (
        <LazyPinCorrectionDialog
          experience={part.place} pin={part.part} regionId={regionId} onClose={() => setPart(null)} onDone={setNotice}
        />
      )}
      <LazyWorkPreviewDialog work={work} onClose={() => setWork(null)} onDone={setNotice} />
      <Snackbar
        open={notice !== null}
        autoHideDuration={12000}
        onClose={() => setNotice(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      >
        <Alert severity="info" onClose={() => setNotice(null)} sx={{ maxWidth: 480 }}>{notice}</Alert>
      </Snackbar>
    </>
  );
  return { curate: setCurated, correctPart, correctWork, dialogs };
}
