/**
 * One dated fact of a place in the curate dialog's Dates section (#3353,
 * ADR-0302): "In ruins · since 22 Nov 1943 (Curators) · Change… · Remove" and
 * "It stood in ruins…", which opens the form (`PeriodDialog`). Its ruins
 * (#3135, ADR-0267), a place of worship's spans not in worship (#3254,
 * ADR-0274) and its uses (#3133) are rows of the same kind, each in its own
 * words (`DATED_FACT_WORDS`). Every fact is read in one request, which says
 * whether a period may be added here; a period held is always listed.
 */

import { useState } from 'react';
import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DATED_FACTS, datedFactReasons, type DatedFact, type DatedFactReason } from '@tyr/shared/datedFacts';
import { keyOfUse } from '@tyr/shared/lifetime';
import { changeDatedFact, fetchDatedFacts, type DatedFactChangeBody, type Period } from '../../api/datedFacts';
import { queryKeys } from '../../api/queryKeys';
import { ApiError } from '../../api/fetchUtils';
import { ReasonedButton, type PickedReason } from './ReasonPick';
import { DATED_FACT_WORDS } from './datedFactWords';
import { PeriodDialog, type SaidPeriod } from './PeriodDialog';
import { periodDays } from './stayWords';

interface Props {
  fact: DatedFact;
  experienceId: number;
  name: string;
  /** The region the curator has open, which the log names (#863). */
  regionId?: number | null;
  onAnswered: () => void;
}

export function DatedFactRows({ fact, experienceId, name, regionId, onAnswered }: Props) {
  const words = DATED_FACT_WORDS[fact];
  const queryClient = useQueryClient();
  const facts = useQuery({ queryKey: queryKeys.curation.datedFacts(experienceId), queryFn: () => fetchDatedFacts(experienceId) });
  // The period the form changes, or null while it adds one; undefined while it is closed.
  const [editing, setEditing] = useState<Period | null | undefined>(undefined);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.curation.datedFacts(experienceId) });
    // A ruin that spans a gap closes it: the standing above is the curator's now.
    queryClient.invalidateQueries({ queryKey: queryKeys.curation.placeStanding(experienceId) });
  };
  const change = useMutation({
    mutationFn: (body: DatedFactChangeBody) => changeDatedFact(experienceId, body),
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

  const reason = (why: PickedReason<DatedFactReason>) =>
    ({ reasonCode: why.reasonCode, ...(why.note ? { note: why.note } : {}), ...(regionId ? { regionId } : {}) });
  const open = (period: Period | null) => {
    change.reset();
    setEditing(period);
  };
  const save = (period: SaidPeriod, why: PickedReason<DatedFactReason>) => change.mutate(
    editing ? { act: 'change', fact, seen: editing, period, ...reason(why) } : { act: 'add', fact, period, ...reason(why) },
  );

  // An open form keeps what was typed through a read that failed.
  if (facts.isError && editing === undefined) {
    return (
      <Alert severity="error" sx={{ mt: 1 }} action={<Button size="small" onClick={() => facts.refetch()}>Try again</Button>}>
        {words.unread}
      </Alert>
    );
  }
  const held = facts.data?.facts.find((one) => one.fact === fact);
  if (!held) return null;
  // A period with a name is dated by its own, though no kind of the place offers it now; one with none needs a name to pick.
  const nameable = (period: Period) => !DATED_FACTS[fact].named || held.choices.length > 0 || !!period.what;

  return (
    <>
      {held.periods.length > 0 && (
        <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 2, rowGap: 0.25, m: 0, mt: 0.5 }}>
          {/* Two spans of days not known are alike in every word, so the row's place tells them apart. */}
          {held.periods.map((period, row) => (
            <Box key={`${row}:${keyOfUse(period)}`} sx={{ display: 'contents' }}>
              <Typography component="dt" variant="body2" color="text.secondary">{words.row(period.what)}</Typography>
              <Stack component="dd" direction="row" spacing={1} alignItems="center" sx={{ m: 0 }} flexWrap="wrap" useFlexGap>
                <Typography variant="body2">
                  {periodDays(period.from, period.ended, period.until)}{held.source ? ` (${held.source})` : ''}
                </Typography>
                <Button size="small" variant="text" disabled={change.isPending || !nameable(period)} onClick={() => open(period)}>Change…</Button>
                <ReasonedButton
                  label="Remove" heading={words.removeHeading} reasons={datedFactReasons(fact, 'remove')} size="small" variant="text"
                  disabled={change.isPending}
                  onRecord={(reasonCode, note) => change.mutate({ act: 'remove', fact, seen: period, ...reason({ reasonCode, note }) })}
                />
              </Stack>
            </Box>
          ))}
        </Box>
      )}
      {change.isError && editing === undefined && <Alert severity="error" sx={{ mt: 1 }}>Could not change it: {change.error.message}</Alert>}
      {/* Not while a change is on its way: its answer closes the form, and would close a new one. */}
      {held.addable && (
        <Button size="small" variant="text" onClick={() => open(null)} disabled={change.isPending} sx={{ mt: 0.5 }}>{words.link}</Button>
      )}
      {editing !== undefined && (
        <PeriodDialog
          held={held} name={name} editing={editing} busy={change.isPending} error={change.error}
          onSave={save} onClose={() => setEditing(undefined)}
        />
      )}
    </>
  );
}
