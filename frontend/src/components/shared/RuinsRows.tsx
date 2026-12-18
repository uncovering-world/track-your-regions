/**
 * When a place stood in ruins, in the curate dialog's Dates section (#3135,
 * ADR-0267): "In ruins · since 22 Nov 1943 (Curators) · Change… · Remove",
 * and "It stood in ruins…", which opens a form: since when, until when or
 * "Still in ruins", how the curator knows, and one button that says what it
 * records. A ruin is a condition, never an end: the place still stands, and a
 * dated ruin that spans a gap in its standing closes it.
 */

import { useState } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RUIN_ADD_REASON_CODES, RUIN_CHANGE_REASON_CODES, RUIN_REMOVE_REASON_CODES } from '@tyr/shared/curationLog';
import { changeRuin, fetchRuins, type Ruin, type RuinChangeBody } from '../../api/ruins';
import { queryKeys } from '../../api/queryKeys';
import { ApiError } from '../../api/fetchUtils';
import { ReasonedButton, ReasonPick, saveLabel, type PickedReason } from './ReasonPick';
import { chosenDay, DayChoice, NOTHING_TYPED, type DayPick, type TypedDay } from './DayChoice';
import type { PeriodDate } from './periodWords';
import { ruinDays } from './stayWords';

type Why = PickedReason<(typeof RUIN_CHANGE_REASON_CODES)[number]>;

interface Props {
  experienceId: number;
  name: string;
  /** The region the curator has open, which the log names (#863). */
  regionId?: number | null;
  onAnswered: () => void;
}

/** A held date as the form's typed fields, so *Change…* starts from it. */
const typedOf = (date: PeriodDate | null): TypedDay => (date
  ? { year: String(Math.abs(date.year)), month: date.month ? String(date.month) : '', day: date.day ? String(date.day) : '', era: date.year < 0 ? 'BC' : 'AD' }
  : NOTHING_TYPED);

export function RuinsRows({ experienceId, name, regionId, onAnswered }: Props) {
  const queryClient = useQueryClient();
  const held = useQuery({ queryKey: queryKeys.curation.ruins(experienceId), queryFn: () => fetchRuins(experienceId) });
  // The ruin the form changes, or null while it adds one; undefined while it is closed.
  const [editing, setEditing] = useState<Ruin | null | undefined>(undefined);
  const [fromPick, setFromPick] = useState<DayPick>('other');
  const [fromTyped, setFromTyped] = useState(NOTHING_TYPED);
  const [untilPick, setUntilPick] = useState<DayPick>('unknown');
  const [untilTyped, setUntilTyped] = useState(NOTHING_TYPED);
  const [why, setWhy] = useState<Why | null>(null);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.curation.ruins(experienceId) });
    // A ruin that spans a gap closes it: the standing above is the curator's now.
    queryClient.invalidateQueries({ queryKey: queryKeys.curation.placeStanding(experienceId) });
  };
  const change = useMutation({
    mutationFn: (body: RuinChangeBody) => changeRuin(experienceId, body),
    onSuccess: () => {
      refresh();
      setEditing(undefined);
      onAnswered();
    },
    // A refusal can mean the list changed meanwhile: read it again. A 409 names a ruin no longer there,
    // so the form closes and the curator chooses from the list read again; a 400 keeps what they typed.
    onError: (error) => {
      refresh();
      if (error instanceof ApiError && error.status === 409) setEditing(undefined);
    },
  });

  const ruins = held.data?.ruins ?? [];
  const from = chosenDay(fromPick, null, fromTyped);
  // No end is a ruin that still stands as one.
  const until = chosenDay(untilPick, null, untilTyped);
  const region = regionId ? { regionId } : {};
  const open = (ruin: Ruin | null) => {
    setFromPick(ruin && !ruin.period.from ? 'unknown' : 'other');
    setFromTyped(typedOf(ruin?.period.from ?? null));
    setUntilPick(ruin?.period.until ? 'other' : 'unknown');
    setUntilTyped(typedOf(ruin?.period.until ?? null));
    setWhy(null);
    change.reset();
    setEditing(ruin);
  };
  const save = () => {
    if (from === undefined || until === undefined || !why) return;
    const days = { from, until, reasonCode: why.reasonCode, ...(why.note ? { note: why.note } : {}), ...region };
    if (editing) change.mutate({ act: 'change', ruinId: editing.id, ...days });
    else if (why.reasonCode !== 'rebuilt') change.mutate({ act: 'add', ...days, reasonCode: why.reasonCode });
  };

  if (held.isError) {
    return (
      <Alert severity="error" sx={{ mt: 1 }} action={<Button size="small" onClick={() => held.refetch()}>Try again</Button>}>
        Could not read the ruins.
      </Alert>
    );
  }

  return (
    <>
      {ruins.length > 0 && (
        <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 2, rowGap: 0.25, m: 0, mt: 0.5 }}>
          {ruins.map((ruin) => (
            <Box key={ruin.id} sx={{ display: 'contents' }}>
              <Typography component="dt" variant="body2" color="text.secondary">In ruins</Typography>
              <Stack component="dd" direction="row" spacing={1} alignItems="center" sx={{ m: 0 }} flexWrap="wrap" useFlexGap>
                <Typography variant="body2">{ruinDays(ruin.period.from, ruin.period.until)} ({ruin.source})</Typography>
                <Button size="small" variant="text" disabled={change.isPending} onClick={() => open(ruin)}>Change…</Button>
                <ReasonedButton
                  label="Remove" heading="Why? The place stays standing in its years" reasons={RUIN_REMOVE_REASON_CODES} size="small" variant="text"
                  disabled={change.isPending}
                  onRecord={(reasonCode, note) => change.mutate({ act: 'remove', ruinId: ruin.id, reasonCode, ...(note ? { note } : {}), ...region })}
                />
              </Stack>
            </Box>
          ))}
        </Box>
      )}
      {change.isError && editing === undefined && <Alert severity="error" sx={{ mt: 1 }}>Could not change it: {(change.error as Error).message}</Alert>}
      {/* Not while a change is on its way: its answer closes the form, and would close a new one. */}
      <Button size="small" variant="text" onClick={() => open(null)} disabled={change.isPending} sx={{ mt: 0.5 }}>It stood in ruins…</Button>

      <Dialog open={editing !== undefined} onClose={() => setEditing(undefined)} maxWidth="sm" fullWidth>
        <DialogTitle>{editing ? 'Change the ruin' : 'It stood in ruins'}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 1 }}>{name}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            A ruin still counts as standing: readers see the place on today's map, and its card says it is in ruins.
            {editing && ' Shortening it leaves the place standing in those years.'}
          </Typography>
          <Stack spacing={2}>
            <DayChoice label="In ruins since" offer={null} pick={fromPick} onPick={setFromPick} typed={fromTyped} onType={setFromTyped} withEra />
            <DayChoice
              label="In ruins until" offer={null} pick={untilPick} onPick={setUntilPick} typed={untilTyped} onType={setUntilTyped}
              withEra unknownLabel="Still in ruins"
            />
            <ReasonPick
              label="How do you know?" reasons={editing ? RUIN_CHANGE_REASON_CODES : RUIN_ADD_REASON_CODES}
              value={why} onChange={setWhy} disabled={change.isPending}
            />
            {change.isError && <Alert severity="error">Could not save it: {(change.error as Error).message}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditing(undefined)}>Cancel</Button>
          <Button variant="contained" disabled={change.isPending || from === undefined || until === undefined || !why} onClick={save}>
            {saveLabel(from !== undefined && until !== undefined ? `in ruins ${ruinDays(from, until)}` : null)}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
