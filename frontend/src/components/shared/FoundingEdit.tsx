/**
 * The founding of the institution a place is, in the curate dialog's Dates
 * section (#3174): "Change the founding…" or "Add a founding…" opens a form
 * with the day it was founded, or no founding at all for a place read as an
 * institution that is not one, how the curator knows, and one button that
 * says what it records. The Gemäldegalerie was founded in 1830.
 *
 * The answer goes through the standing's own endpoint (`setExperienceStanding`,
 * `answer: 'founded'`) and is kept as the curator's: a later run that reads
 * another founding, or one taken off, leaves it as the curator set it, and
 * a standing the old founding started moves with it.
 *
 * It is offered where a founding is held, to change or take off, and where
 * the place is an art museum, to add one: a bridge or a square is not founded.
 */

import { useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PERIOD_CORRECTION_REASON_CODES } from '@tyr/shared/curationLog';
import { setExperienceStanding, type PlaceStanding } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import { chosenDay, DayChoice, dayWords, NOTHING_TYPED, type DayPick, type PickedDay } from './DayChoice';
import { ReasonPick, saveLabel, type PickedReason } from './ReasonPick';

type Reason = (typeof PERIOD_CORRECTION_REASON_CODES)[number];

/** The kind whose places are institutions a curator may add a founding to. */
const ART_MUSEUMS_KIND_ID = 2;

interface Props {
  experienceId: number;
  name: string;
  /** The place's standing as the section read it, its founding among it. */
  standing: PlaceStanding;
  /** The kinds the place is offered in. */
  kindIds: readonly number[];
  /** The region the curator has open, which the log names (#863). */
  regionId?: number | null;
  onAnswered: () => void;
}

/** What the one button records: the day, or no founding. */
function recordsWords(founded: PickedDay | null | undefined): string | null {
  if (founded === undefined) return null;
  return founded ? `founded ${dayWords(founded)}` : 'no founding';
}

export function FoundingEdit({ experienceId, name, standing, kindIds, regionId, onAnswered }: Props) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<DayPick>('other');
  const [typed, setTyped] = useState(NOTHING_TYPED);
  const [why, setWhy] = useState<PickedReason<Reason> | null>(null);

  const answer = useMutation({
    mutationFn: (body: Parameters<typeof setExperienceStanding>[1]) => setExperienceStanding(experienceId, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.curation.placeStanding(experienceId) });
      setOpen(false);
      onAnswered();
    },
  });

  const held = standing.founded;
  // A founding a curator took off is offered back on any place, or one mis-click would hold for good.
  if (!held && !standing.foundingByCurator && !kindIds.includes(ART_MUSEUMS_KIND_ID)) return null;
  const founded = chosenDay(pick, null, typed);
  const start = () => {
    setPick('other');
    setTyped(NOTHING_TYPED);
    setWhy(null);
    answer.reset();
    setOpen(true);
  };
  const save = () => why && founded !== undefined && answer.mutate({
    answer: 'founded', founded, reasonCode: why.reasonCode, ...(why.note ? { note: why.note } : {}),
    ...(regionId ? { regionId } : {}),
    expected: {
      gone: standing.gone,
      founded: held && { year: held.year, month: held.month, day: held.day, span: held.span, circa: held.circa },
    },
  });

  return (
    <>
      <Button size="small" variant="text" onClick={start}>{held ? 'Change the founding…' : 'Add a founding…'}</Button>
      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>{held ? 'Change the founding' : 'Add a founding'}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 2 }}>{name}</Typography>
          <Stack spacing={2}>
            <DayChoice
              label="Founded" offer={null} pick={pick} onPick={setPick} typed={typed} onType={setTyped} withEra
              unknownLabel={held ? 'No founding' : null}
            />
            <ReasonPick label="How do you know?" reasons={PERIOD_CORRECTION_REASON_CODES} value={why} onChange={setWhy} disabled={answer.isPending} />
            <Typography variant="caption" color="text.secondary">Later runs keep what you set here.</Typography>
            {answer.isError && <Alert severity="error">Could not change it: {(answer.error as Error).message}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="contained" disabled={answer.isPending || founded === undefined || !why} onClick={save}>
            {saveLabel(recordsWords(founded))}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
