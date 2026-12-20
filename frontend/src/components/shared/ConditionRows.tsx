/**
 * A place's conditions in the curate dialog's Dates section: when it stood in
 * ruins (#3135, ADR-0267), "In ruins · since 22 Nov 1943 (Curators) · Change…
 * · Remove", and "It stood in ruins…", which opens a form: since when, until
 * when or "Still in ruins", how the curator knows, and one button that says
 * what it records. A place of worship's spans not in worship are rows of the
 * same kind (#3254, ADR-0274): "Not in worship · since 1958 (Places of
 * worship)", and "It was not in worship…". A condition is never an end: the
 * place still stands, and a dated ruin that spans a gap in its standing closes
 * it; a place not in worship stays in Places of worship.
 */

import { useState } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  RUIN_ADD_REASON_CODES, RUIN_CHANGE_REASON_CODES, RUIN_REMOVE_REASON_CODES, WORSHIP_REMOVE_REASON_CODES, WORSHIP_SET_REASON_CODES,
  type CurationReasonCode,
} from '@tyr/shared/curationLog';
import {
  changeCondition, fetchCondition, type ConditionChangeBody, type ConditionName, type ConditionPeriod,
} from '../../api/conditions';
import { queryKeys } from '../../api/queryKeys';
import { ApiError } from '../../api/fetchUtils';
import { ReasonedButton, ReasonPick, saveLabel, type PickedReason } from './ReasonPick';
import { chosenDay, DayChoice, NOTHING_TYPED, type DayPick, type TypedDay } from './DayChoice';
import type { PeriodDate } from './periodWords';
import { conditionDays } from './stayWords';

type Why = PickedReason<CurationReasonCode>;

/** What each condition's rows, form and buttons say, and the reasons each act offers. */
const TERMS = {
  ruined: {
    row: 'In ruins', link: 'It stood in ruins…', addTitle: 'It stood in ruins', changeTitle: 'Change the ruin',
    body: 'A ruin still counts as standing: readers see the place on today\'s map, and its card says it is in ruins.',
    shortened: ' Shortening it leaves the place standing in those years.',
    since: 'In ruins since', until: 'In ruins until', still: 'Still in ruins', saves: 'in ruins',
    removeHeading: 'Why? The place stays standing in its years', unread: 'Could not read the ruins.',
    add: RUIN_ADD_REASON_CODES, change: RUIN_CHANGE_REASON_CODES, remove: RUIN_REMOVE_REASON_CODES,
  },
  secular: {
    row: 'Not in worship', link: 'It was not in worship…', addTitle: 'It was not in worship', changeTitle: 'Change when it was not in worship',
    body: 'It stays in Places of worship. Its card and its rows say it is not in worship.', shortened: '',
    since: 'Not in worship since', until: 'Not in worship until', still: 'Still not in worship', saves: 'not in worship',
    removeHeading: 'Why? It stays in Places of worship either way', unread: 'Could not read when it was not in worship.',
    add: WORSHIP_SET_REASON_CODES, change: WORSHIP_SET_REASON_CODES, remove: WORSHIP_REMOVE_REASON_CODES,
  },
} as const;

interface Props {
  /** Which condition the rows list: the place's ruins, or its spans not in worship. */
  condition: ConditionName;
  experienceId: number;
  name: string;
  /** Whether the curator may add a period: a span not in worship only on a place in Places of worship. Rows held are always listed. */
  addable?: boolean;
  /** The region the curator has open, which the log names (#863). */
  regionId?: number | null;
  onAnswered: () => void;
}

/** A held date as the form's typed fields, so *Change…* starts from it. */
const typedOf = (date: PeriodDate | null): TypedDay => (date
  ? { year: String(Math.abs(date.year)), month: date.month ? String(date.month) : '', day: date.day ? String(date.day) : '', era: date.year < 0 ? 'BC' : 'AD' }
  : NOTHING_TYPED);

export function ConditionRows({ condition, experienceId, name, addable = true, regionId, onAnswered }: Props) {
  const terms = TERMS[condition];
  const queryClient = useQueryClient();
  const held = useQuery({ queryKey: queryKeys.curation.condition(experienceId, condition), queryFn: () => fetchCondition(experienceId, condition) });
  // The period the form changes, or null while it adds one; undefined while it is closed.
  const [editing, setEditing] = useState<ConditionPeriod | null | undefined>(undefined);
  const [fromPick, setFromPick] = useState<DayPick>('other');
  const [fromTyped, setFromTyped] = useState(NOTHING_TYPED);
  const [untilPick, setUntilPick] = useState<DayPick>('unknown');
  const [untilTyped, setUntilTyped] = useState(NOTHING_TYPED);
  const [why, setWhy] = useState<Why | null>(null);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.curation.condition(experienceId, condition) });
    // A ruin that spans a gap closes it: the standing above is the curator's now.
    if (condition === 'ruined') queryClient.invalidateQueries({ queryKey: queryKeys.curation.placeStanding(experienceId) });
  };
  const change = useMutation({
    mutationFn: (body: ConditionChangeBody) => changeCondition(experienceId, condition, body),
    onSuccess: () => {
      refresh();
      setEditing(undefined);
      onAnswered();
    },
    // A refusal can mean the list changed meanwhile: read it again. A 409 names a period no longer there,
    // so the form closes and the curator chooses from the list read again; a 400 keeps what they typed.
    onError: (error) => {
      refresh();
      if (error instanceof ApiError && error.status === 409) setEditing(undefined);
    },
  });

  const periods = held.data?.periods ?? [];
  const from = chosenDay(fromPick, null, fromTyped);
  // No end is a condition that still holds.
  const until = chosenDay(untilPick, null, untilTyped);
  const region = regionId ? { regionId } : {};
  const open = (period: ConditionPeriod | null) => {
    setFromPick(period && !period.period.from ? 'unknown' : 'other');
    setFromTyped(typedOf(period?.period.from ?? null));
    setUntilPick(period?.period.until ? 'other' : 'unknown');
    setUntilTyped(typedOf(period?.period.until ?? null));
    setWhy(null);
    change.reset();
    setEditing(period);
  };
  const save = () => {
    if (from === undefined || until === undefined || !why) return;
    const days = { from, until, reasonCode: why.reasonCode, ...(why.note ? { note: why.note } : {}), ...region };
    // The reason was picked from the act's own list, the one the endpoint takes.
    change.mutate((editing ? { act: 'change', periodId: editing.id, ...days } : { act: 'add', ...days }) as ConditionChangeBody);
  };

  if (held.isError) {
    return (
      <Alert severity="error" sx={{ mt: 1 }} action={<Button size="small" onClick={() => held.refetch()}>Try again</Button>}>
        {terms.unread}
      </Alert>
    );
  }

  return (
    <>
      {periods.length > 0 && (
        <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 2, rowGap: 0.25, m: 0, mt: 0.5 }}>
          {periods.map((period) => (
            <Box key={period.id} sx={{ display: 'contents' }}>
              <Typography component="dt" variant="body2" color="text.secondary">{terms.row}</Typography>
              <Stack component="dd" direction="row" spacing={1} alignItems="center" sx={{ m: 0 }} flexWrap="wrap" useFlexGap>
                <Typography variant="body2">{conditionDays(period.period.from, period.period.until)} ({period.source})</Typography>
                <Button size="small" variant="text" disabled={change.isPending} onClick={() => open(period)}>Change…</Button>
                <ReasonedButton
                  label="Remove" heading={terms.removeHeading} reasons={terms.remove} size="small" variant="text"
                  disabled={change.isPending}
                  onRecord={(reasonCode, note) => change.mutate({
                    act: 'remove', periodId: period.id, reasonCode, ...(note ? { note } : {}), ...region,
                  } as ConditionChangeBody)}
                />
              </Stack>
            </Box>
          ))}
        </Box>
      )}
      {change.isError && editing === undefined && <Alert severity="error" sx={{ mt: 1 }}>Could not change it: {(change.error as Error).message}</Alert>}
      {/* Not while a change is on its way: its answer closes the form, and would close a new one. */}
      {addable && (
        <Button size="small" variant="text" onClick={() => open(null)} disabled={change.isPending} sx={{ mt: 0.5 }}>{terms.link}</Button>
      )}

      <Dialog open={editing !== undefined} onClose={() => setEditing(undefined)} maxWidth="sm" fullWidth>
        <DialogTitle>{editing ? terms.changeTitle : terms.addTitle}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 1 }}>{name}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {terms.body}
            {editing && terms.shortened}
          </Typography>
          <Stack spacing={2}>
            <DayChoice label={terms.since} offer={null} pick={fromPick} onPick={setFromPick} typed={fromTyped} onType={setFromTyped} withEra />
            <DayChoice
              label={terms.until} offer={null} pick={untilPick} onPick={setUntilPick} typed={untilTyped} onType={setUntilTyped}
              withEra unknownLabel={terms.still}
            />
            <ReasonPick
              label="How do you know?" reasons={editing ? terms.change : terms.add}
              value={why} onChange={setWhy} disabled={change.isPending}
            />
            {change.isError && <Alert severity="error">Could not save it: {(change.error as Error).message}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditing(undefined)}>Cancel</Button>
          <Button variant="contained" disabled={change.isPending || from === undefined || until === undefined || !why} onClick={save}>
            {saveLabel(from !== undefined && until !== undefined ? `${terms.saves} ${conditionDays(from, until)}` : null)}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
