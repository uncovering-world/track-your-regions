/**
 * The one form a curator dates a period in (#3353, ADR-0302), whatever the
 * fact: a ruin, a span not in worship. It says the place and what the fact
 * means for a reader, asks since when, until when or that it still holds, and
 * how the curator knows, and has one button that says what it records: "Save:
 * in ruins from 1945 until 2005". On a change it opens on the period as it is
 * held. Rendered while it is open, so each opening starts anew.
 */

import { useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { datedFactReasons, type DatedFact, type DatedFactReason } from '@tyr/shared/datedFacts';
import type { DatedFactChangeBody, Period } from '../../api/datedFacts';
import { DATED_FACT_WORDS } from './datedFactWords';
import { chosenDay, DayChoice, typedOf, type DayPick } from './DayChoice';
import { ReasonPick, saveLabel, type PickedReason } from './ReasonPick';
import { conditionDays } from './stayWords';

/** The period as the form sends it. */
export type SaidPeriod = Extract<DatedFactChangeBody, { act: 'add' }>['period'];

interface Props {
  fact: DatedFact;
  /** The place's name. */
  name: string;
  /** The period the form changes; null while it adds one. */
  editing: Period | null;
  busy: boolean;
  /** Why the last save was refused, where it was. */
  error: Error | null;
  onSave: (period: SaidPeriod, why: PickedReason<DatedFactReason>) => void;
  onClose: () => void;
}

export function PeriodDialog({ fact, name, editing, busy, error, onSave, onClose }: Props) {
  const words = DATED_FACT_WORDS[fact];
  const [fromPick, setFromPick] = useState<DayPick>(editing && !editing.from ? 'unknown' : 'other');
  const [fromTyped, setFromTyped] = useState(typedOf(editing?.from ?? null));
  // No end is a period that still holds.
  const [untilPick, setUntilPick] = useState<DayPick>(editing?.until ? 'other' : 'unknown');
  const [untilTyped, setUntilTyped] = useState(typedOf(editing?.until ?? null));
  const [why, setWhy] = useState<PickedReason<DatedFactReason> | null>(null);

  const from = chosenDay(fromPick, null, fromTyped);
  const until = chosenDay(untilPick, null, untilTyped);
  const said: SaidPeriod | null = from === undefined || until === undefined ? null : { from, ended: until !== null, until };

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{editing ? words.changeTitle : words.addTitle}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ mb: 1 }}>{name}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{words.meaning(editing !== null)}</Typography>
        <Stack spacing={2}>
          <DayChoice label={words.since} offer={null} pick={fromPick} onPick={setFromPick} typed={fromTyped} onType={setFromTyped} withEra />
          <DayChoice
            label={words.until} offer={null} pick={untilPick} onPick={setUntilPick} typed={untilTyped} onType={setUntilTyped}
            withEra unknownLabel={words.still}
          />
          <ReasonPick
            label="How do you know?" reasons={datedFactReasons(fact, editing ? 'change' : 'add')} value={why} onChange={setWhy} disabled={busy}
          />
          {error && <Alert severity="error">Could not save it: {error.message}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={busy || !said || !why} onClick={() => said && why && onSave(said, why)}>
          {saveLabel(said && `${words.row.charAt(0).toLowerCase()}${words.row.slice(1)} ${conditionDays(said.from, said.until)}`)}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
