/**
 * A place's uses in the curate dialog's Dates section (#3133, mock panels C
 * and D): "A mosque · from AD 786 until 1236 (Curators) · Change… · Remove" on
 * the Mosque-Cathedral of Córdoba, and "Add a use…", which opens a form: what
 * it was, from the types of the kinds the place is in, from when, until when
 * or *Still in use* or *Ended, date not known*, how the curator knows, and
 * one button that says what it records: "Save: a mosque from 786 until
 * 1236". A use is worded as the card's dates line words it: one that ended on
 * a day not known reads "from 1920", never "since 1920". A use names no kind, so no
 * list moves. The card's dates show a use held since 1900, the first year a
 * visit is recorded in, and the form says where one is not.
 */

import { useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { USE_CHANGE_REASON_CODES } from '@tyr/shared/curationLog';
import { FIRST_VISIT_YEAR } from '@tyr/shared/visits';
import { changeUse, fetchUses, type PlaceUse, type UseChangeBody } from '../../api/uses';
import { queryKeys } from '../../api/queryKeys';
import { ApiError } from '../../api/fetchUtils';
import { ReasonedButton, ReasonPick, saveLabel, type PickedReason } from './ReasonPick';
import { chosenDay, DayChoice, NOTHING_TYPED, typedOf, type DayPick, type PickedDay } from './DayChoice';
import type { PeriodDate } from './periodWords';
import { daysOfUse } from './stayWords';
import { onTheDatesLine, wordsOfUse } from './noLongerWords';

type Why = PickedReason<(typeof USE_CHANGE_REASON_CODES)[number]>;

/** How a use's end is given: a day, still in use, or ended on a day not known. */
type UntilPick = 'other' | 'open' | 'ended';

interface Props {
  experienceId: number;
  name: string;
  regionId?: number | null;
  onAnswered: () => void;
}

/** A use's row word: "A mosque", or "In use" where no source names it. */
const rowWords = (what: string | null): string => (what ? wordsOfUse(what) ?? what : 'In use');

/** How the form's end starts for a use: its day, still in use, or ended on a day not known. */
const untilPickOf = (use: PlaceUse | null): UntilPick => {
  if (use && !use.period.ended) return 'open';
  return use && !use.period.until ? 'ended' : 'other';
};

/** A day the form holds as a dated day, for the dates line's own rule (`onTheDatesLine`). */
const asDate = (day: PickedDay | null): PeriodDate | null => (day ? { ...day, span: null, circa: false, property: null, statement: null } : null);

export function UseRows({ experienceId, name, regionId, onAnswered }: Props) {
  const queryClient = useQueryClient();
  const held = useQuery({ queryKey: queryKeys.curation.uses(experienceId), queryFn: () => fetchUses(experienceId) });
  // The use the form changes, or null while it adds one; undefined while it is closed.
  const [editing, setEditing] = useState<PlaceUse | null | undefined>(undefined);
  const [what, setWhat] = useState('');
  const [fromPick, setFromPick] = useState<DayPick>('other');
  const [fromTyped, setFromTyped] = useState(NOTHING_TYPED);
  const [untilPick, setUntilPick] = useState<UntilPick>('other');
  const [untilTyped, setUntilTyped] = useState(NOTHING_TYPED);
  const [why, setWhy] = useState<Why | null>(null);

  const change = useMutation({
    mutationFn: (body: UseChangeBody) => changeUse(experienceId, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.curation.uses(experienceId) });
      setEditing(undefined);
      onAnswered();
    },
    // A 409 names a use no longer there: the list is read again and the form closes; a 400 keeps what was typed.
    onError: (error) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.curation.uses(experienceId) });
      if (error instanceof ApiError && error.status === 409) setEditing(undefined);
    },
  });

  const uses = held.data?.uses ?? [];
  const choices = held.data?.choices ?? [];
  // A held use keeps its own name in the menu, though no kind of the place offers it now (a museum the place left).
  const offered = editing?.what && !choices.some((choice) => choice.value === editing.what)
    ? [...choices, { value: editing.what, label: editing.what.charAt(0).toUpperCase() + editing.what.slice(1) }] : choices;
  const from = chosenDay(fromPick, null, fromTyped);
  const until = untilPick === 'other' ? chosenDay('other', null, untilTyped) : null;
  const ended = untilPick !== 'open';
  const region = regionId ? { regionId } : {};
  const ready = what !== '' && from !== undefined && until !== undefined && !!why;
  const named = what ? rowWords(what) : '';
  const open = (use: PlaceUse | null) => {
    setWhat(use?.what ?? '');
    setFromPick(use && !use.period.from ? 'unknown' : 'other');
    setFromTyped(typedOf(use?.period.from ?? null));
    setUntilPick(untilPickOf(use));
    setUntilTyped(typedOf(use?.period.until ?? null));
    setWhy(null);
    change.reset();
    setEditing(use);
  };
  const save = () => {
    if (!ready || from === undefined || until === undefined || !why) return;
    const said = { what, from, until, ended, reasonCode: why.reasonCode, ...(why.note ? { note: why.note } : {}), ...region };
    change.mutate(editing ? { act: 'change', use: editing.use, ...said } : { act: 'add', ...said });
  };

  if (held.isError) {
    return (
      <Alert severity="error" sx={{ mt: 1 }} action={<Button size="small" onClick={() => held.refetch()}>Try again</Button>}>
        Could not read its uses.
      </Alert>
    );
  }

  return (
    <>
      {uses.length > 0 && (
        <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 2, rowGap: 0.25, m: 0, mt: 0.5 }}>
          {uses.map((use) => (
            <Box key={use.use} sx={{ display: 'contents' }}>
              <Typography component="dt" variant="body2" color="text.secondary">{rowWords(use.what)}</Typography>
              <Stack component="dd" direction="row" spacing={1} alignItems="center" sx={{ m: 0 }} flexWrap="wrap" useFlexGap>
                <Typography variant="body2">
                  {daysOfUse(use.period.from, use.period.ended, use.period.until)}{held.data?.source ? ` (${held.data.source})` : ''}
                </Typography>
                {/* A held use is dated by its own name, though no kind of the place offers it now. */}
                <Button size="small" variant="text" disabled={change.isPending || (choices.length === 0 && !use.what)} onClick={() => open(use)}>Change…</Button>
                <ReasonedButton
                  label="Remove" heading="Why? Its lists stay as they are" reasons={USE_CHANGE_REASON_CODES} size="small" variant="text"
                  disabled={change.isPending}
                  onRecord={(reasonCode, note) => change.mutate({ act: 'remove', use: use.use, reasonCode, ...(note ? { note } : {}), ...region })}
                />
              </Stack>
            </Box>
          ))}
        </Box>
      )}
      {change.isError && editing === undefined && <Alert severity="error" sx={{ mt: 1 }}>Could not change it: {(change.error as Error).message}</Alert>}
      {choices.length > 0 && (
        <Button size="small" variant="text" onClick={() => open(null)} disabled={change.isPending} sx={{ mt: 0.5 }}>Add a use…</Button>
      )}

      <Dialog open={editing !== undefined} onClose={() => setEditing(undefined)} maxWidth="sm" fullWidth>
        <DialogTitle>{editing ? 'Change the use' : 'Add a use'}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 1 }}>{name}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {from === undefined || until === undefined || onTheDatesLine({ from: asDate(from), ended, until: asDate(until) })
              ? 'Readers see it in the card\'s dates. Its lists do not change.'
              : `The card's dates show uses held since ${FIRST_VISIT_YEAR}, so readers do not see this one. Its lists do not change.`}
          </Typography>
          <Stack spacing={2}>
            <TextField select size="small" label="What it was" value={what} sx={{ maxWidth: 320 }} onChange={(e) => setWhat(e.target.value)}>
              {offered.map((choice) => <MenuItem key={choice.value} value={choice.value}>{choice.label}</MenuItem>)}
            </TextField>
            <DayChoice label="From" offer={null} pick={fromPick} onPick={setFromPick} typed={fromTyped} onType={setFromTyped} withEra />
            <Stack spacing={1}>
              <TextField
                select size="small" label="Until" value={untilPick} sx={{ maxWidth: 320 }}
                onChange={(e) => setUntilPick(e.target.value as UntilPick)}
              >
                <MenuItem value="other">Another date…</MenuItem>
                <MenuItem value="open">Still in use</MenuItem>
                <MenuItem value="ended">Ended, date not known</MenuItem>
              </TextField>
              {untilPick === 'other' && (
                <DayChoice label="Until" offer={null} pick="other" onPick={() => {}} typed={untilTyped} onType={setUntilTyped} withEra listed={false} />
              )}
            </Stack>
            <ReasonPick label="How do you know?" reasons={USE_CHANGE_REASON_CODES} value={why} onChange={setWhy} disabled={change.isPending} />
            {change.isError && <Alert severity="error">Could not save it: {(change.error as Error).message}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditing(undefined)}>Cancel</Button>
          <Button variant="contained" disabled={change.isPending || !ready} onClick={save}>
            {saveLabel(named && from !== undefined && until !== undefined ? `${named.charAt(0).toLowerCase()}${named.slice(1)} ${daysOfUse(from, ended, until)}` : null)}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
