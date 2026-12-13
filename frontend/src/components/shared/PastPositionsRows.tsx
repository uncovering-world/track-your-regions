/**
 * The sites a place stood at before, in the curate dialog's Dates section
 * (#2893, the mock's frame 4): "Stood earlier at 37.9369, 58.3800, Ashgabat ·
 * 12 Dec 1998 – 2010 · Remove", and "Add an earlier site…", which opens a
 * form: the point, picked on the map with the site today drawn grey, the days
 * it stood there, how the curator knows, and one button that says what it
 * records. Lists of past years draw the place at that site on those days.
 */

import { useState } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PAST_POSITION_CONFIRM_REASON_CODES, PAST_POSITION_REFUSE_REASON_CODES } from '@tyr/shared/curationLog';
import { changePastPosition, fetchPastPositions, type PastPositionChangeBody } from '../../api/pastPositions';
import { queryKeys } from '../../api/queryKeys';
import { LocationPicker } from './LocationPicker';
import { ReasonedButton, ReasonPick, saveLabel, type PickedReason } from './ReasonPick';
import { chosenDay, DayChoice, NOTHING_TYPED, type DayPick } from './DayChoice';
import { stayWords } from './stayWords';

type Confirm = (typeof PAST_POSITION_CONFIRM_REASON_CODES)[number];

interface Props {
  experienceId: number;
  name: string;
  /** The region the curator has open, which the log names (#863). */
  regionId?: number | null;
  onAnswered: () => void;
}

export function PastPositionsRows({ experienceId, name, regionId, onAnswered }: Props) {
  const queryClient = useQueryClient();
  const held = useQuery({
    queryKey: queryKeys.curation.pastPositions(experienceId),
    queryFn: () => fetchPastPositions(experienceId),
  });
  const [adding, setAdding] = useState(false);
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [fromPick, setFromPick] = useState<DayPick>('unknown');
  const [fromTyped, setFromTyped] = useState(NOTHING_TYPED);
  const [untilPick, setUntilPick] = useState<DayPick>('other');
  const [untilTyped, setUntilTyped] = useState(NOTHING_TYPED);
  const [why, setWhy] = useState<PickedReason<Confirm> | null>(null);

  const change = useMutation({
    mutationFn: (body: PastPositionChangeBody) => changePastPosition(experienceId, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.curation.pastPositions(experienceId) });
      setAdding(false);
      onAnswered();
    },
    // A refusal can mean the list changed meanwhile (a site taken off elsewhere): read it again, and let the
    // curator choose again rather than resending.
    onError: () => queryClient.invalidateQueries({ queryKey: queryKeys.curation.pastPositions(experienceId) }),
  });

  const positions = held.data?.positions ?? [];
  const from = chosenDay(fromPick, null, fromTyped);
  // A past position ends on a known day: "not known" leaves the button off.
  const until = chosenDay(untilPick, null, untilTyped);
  const here = held.data?.today;
  const today = here ? { lat: here.latitude, lng: here.longitude } : null;
  const region = regionId ? { regionId } : {};
  const open = () => {
    setPoint(null);
    setFromPick('unknown');
    setFromTyped(NOTHING_TYPED);
    setUntilPick('other');
    setUntilTyped(NOTHING_TYPED);
    setWhy(null);
    change.reset();
    setAdding(true);
  };

  if (held.isError) {
    return (
      <Alert severity="error" sx={{ mt: 1 }} action={<Button size="small" onClick={() => held.refetch()}>Try again</Button>}>
        Could not read the earlier sites.
      </Alert>
    );
  }

  return (
    <>
      {positions.length > 0 && (
        <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 2, rowGap: 0.25, m: 0, mt: 0.5 }}>
          {positions.map(({ id, period, source }) => (
            <Box key={id} sx={{ display: 'contents' }}>
              <Typography component="dt" variant="body2" color="text.secondary">Stood earlier at</Typography>
              <Stack component="dd" direction="row" spacing={1} alignItems="center" sx={{ m: 0 }} flexWrap="wrap" useFlexGap>
                <Typography variant="body2">
                  {period.at ? `${period.at.latitude.toFixed(4)}, ${period.at.longitude.toFixed(4)}` : ''}
                  {period.at?.region ? `, ${period.at.region}` : ''} · {stayWords(period.from, period.until)} ({source})
                </Typography>
                <ReasonedButton
                  label="Remove" heading="Why?" reasons={PAST_POSITION_REFUSE_REASON_CODES} size="small" variant="text"
                  disabled={change.isPending}
                  onRecord={(reasonCode, note) => change.mutate({ act: 'remove', positionId: id, reasonCode, ...(note ? { note } : {}), ...region })}
                />
              </Stack>
            </Box>
          ))}
        </Box>
      )}
      {change.isError && !adding && <Alert severity="error" sx={{ mt: 1 }}>Could not change it: {(change.error as Error).message}</Alert>}
      {/* Not while a change is on its way: its answer closes the form, and would close a new one. */}
      <Button size="small" variant="text" onClick={open} disabled={change.isPending} sx={{ mt: 0.5 }}>Add an earlier site…</Button>

      <Dialog open={adding} onClose={() => setAdding(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Add an earlier site</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 1 }}>{name}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            Click the map where it stood.{today ? ' The grey pin is its site today.' : ''}
          </Typography>
          <Stack spacing={2}>
            <LocationPicker value={point} onChange={setPoint} name={name} initialZoom={12} origin={today} />
            <DayChoice label="From" offer={null} pick={fromPick} onPick={setFromPick} typed={fromTyped} onType={setFromTyped} withEra />
            <DayChoice label="Until" offer={null} pick={untilPick} onPick={setUntilPick} typed={untilTyped} onType={setUntilTyped} withEra />
            <ReasonPick label="How do you know?" reasons={PAST_POSITION_CONFIRM_REASON_CODES} value={why} onChange={setWhy} disabled={change.isPending} />
            {change.isError && <Alert severity="error">Could not add it: {(change.error as Error).message}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAdding(false)}>Cancel</Button>
          <Button
            variant="contained" disabled={change.isPending || !point || from === undefined || !until || !why}
            onClick={() => point && until && why && change.mutate({
              act: 'add', latitude: point.lat, longitude: point.lng, from: from ?? null, until,
              reasonCode: why.reasonCode, ...(why.note ? { note: why.note } : {}), ...region,
            })}
          >
            {saveLabel(until ? `stood there ${stayWords(from ?? null, until)}` : null)}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
