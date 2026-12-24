/**
 * The curate dialog's two forms for a closure and a season (#2649, #3378): one
 * to add either by hand and to correct the one held. Each asks first what it is
 * of, the whole place or a part of it named in words, since a closed part does
 * not close the place (ADR-0321): the inside of the Pyramid of Menkaure. The
 * last field is how the curator knows, and one *Save* records it all.
 */

import { useState, type ReactNode } from 'react';
import {
  Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, Typography,
} from '@mui/material';
import { CLOSURE_CONFIRM_REASON_CODES, SEASON_CONFIRM_REASON_CODES } from '@tyr/shared/curationLog';
import { isSeason, type ClosureReason } from '@tyr/shared/lifetime';
import type { ClosureChangeBody, PlaceClosure, PlaceSeason, SeasonChangeBody } from '../../api/closures';
import {
  ClosureEndFields, ClosureReasonField, ClosureStartFields, endOf, partOf, PartQuestion, pickedPart, SeasonMonthsFields,
  type PickedEnd,
} from './ClosureFields';
import { ReasonPick, type PickedReason } from './ReasonPick';

/** What the last field of both forms asks. */
const KNOW = 'How do you know?';

type Day = { year: number; month: number | null; day: number | null } | null;

/** A held day as its fields pick it. */
const pickedOf = (day: Day): PickedEnd => ({ year: day?.year ?? '', month: day?.month ?? '' });

/** Whether the fields still say the held day, to its month. */
const asHeld = (held: Day, pick: PickedEnd): boolean => {
  const was = pickedOf(held);
  return was.year === pick.year && was.month === pick.month;
};

/** The end the curator picked, keeping the held one's day where they left its year and month as they were. */
function endGiven(held: Day, pick: PickedEnd): Day {
  if (held && asHeld(held, pick)) return { year: held.year, month: held.month, day: held.day };
  return endOf(pick) ?? null;
}

/** The dialog both forms stand in: their fields, the refusal under them, and the one button that records. */
function FormDialog({ title, adding, error, ready, onClose, onSave, children }: {
  title: string; adding: boolean; error: Error | null; ready: boolean; onClose: () => void; onSave: () => void; children: ReactNode;
}) {
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {children}
          {error && <Alert severity="error">Could not {adding ? 'add' : 'change'} it: {error.message}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={!ready} onClick={onSave}>Save</Button>
      </DialogActions>
    </Dialog>
  );
}

interface FormProps<Row, Body> {
  /** The one it corrects, or null to add one. */
  row: Row | null;
  busy: boolean; error: Error | null; onClose: () => void; onSave: (body: Body) => void;
}

/** Add a closure, or correct one: what is closed, since when and until when, why, and how the curator knows. */
export function ClosureForm({ row, busy, error, onClose, onSave }: FormProps<PlaceClosure, ClosureChangeBody>) {
  const [picked, setPicked] = useState(() => pickedPart(row));
  const [start, setStart] = useState<PickedEnd>(() => pickedOf(row?.from ?? null));
  const [end, setEnd] = useState<PickedEnd>(() => pickedOf(row?.until ?? null));
  const [why, setWhy] = useState<ClosureReason | ''>(row?.why ?? '');
  const [known, setKnown] = useState<PickedReason<(typeof CLOSURE_CONFIRM_REASON_CODES)[number]> | null>(null);
  const part = partOf(picked);
  const save = () => {
    if (part === undefined || !known) return;
    const said = {
      why: why === '' ? null : why, reasonCode: known.reasonCode, ...(known.note ? { note: known.note } : {}),
    };
    if (!row) onSave({ act: 'add', part, from: endOf(start) ?? null, until: endOf(end) ?? null, ...said });
    else {
      onSave({
        act: 'correct', closureId: row.id, until: endGiven(row.until, end), ...said,
        ...(part === row.part ? {} : { part }),
        // Left as it was, the start keeps the day and the words it is held with.
        ...(asHeld(row.from, start) ? {} : { from: endOf(start) ?? null }),
      });
    }
  };
  return (
    <FormDialog title={row ? 'Correct the closure' : 'Add a closure'} adding={!row} error={error}
      ready={!busy && part !== undefined && !!known} onClose={onClose} onSave={save}>
      <PartQuestion question="What is closed?" example="For example, the inside of the pyramid."
        value={picked} onChange={setPicked} disabled={busy} />
      <ClosureStartFields value={start} onChange={setStart} />
      <ClosureEndFields value={end} onChange={setEnd} />
      <Typography variant="caption" color="text.secondary">Leave a year empty where it is not known.</Typography>
      <ClosureReasonField value={why} onChange={setWhy} label="Why closed" />
      <ReasonPick label={KNOW} reasons={CLOSURE_CONFIRM_REASON_CODES} value={known} onChange={setKnown} disabled={busy} />
    </FormDialog>
  );
}

/** Add a season, or correct one: what opens only in some months, which months, whether they shift, and how the curator knows. */
export function SeasonForm({ row, busy, error, onClose, onSave }: FormProps<PlaceSeason, SeasonChangeBody>) {
  const [picked, setPicked] = useState(() => pickedPart(row));
  const [months, setMonths] = useState<{ from: number | ''; until: number | '' }>({ from: row?.fromMonth ?? '', until: row?.untilMonth ?? '' });
  const [shifts, setShifts] = useState(row?.shifts ?? false);
  const [known, setKnown] = useState<PickedReason<(typeof SEASON_CONFIRM_REASON_CODES)[number]> | null>(null);
  const part = partOf(picked);
  const { from, until } = months;
  const season = from !== '' && until !== '' && isSeason(from, until) ? { fromMonth: from, untilMonth: until, shifts } : null;
  const save = () => {
    if (part === undefined || !season || !known) return;
    const said = { ...season, reasonCode: known.reasonCode, ...(known.note ? { note: known.note } : {}) };
    if (!row) onSave({ act: 'add', part, ...said });
    else onSave({ act: 'correct', seasonId: row.id, ...said, ...(part === row.part ? {} : { part }) });
  };
  return (
    <FormDialog title={row ? 'Correct the season' : 'Add a season'} adding={!row} error={error}
      ready={!busy && part !== undefined && !!season && !!known} onClose={onClose} onSave={save}>
      <PartQuestion question="What opens only in some months?" example="For example, the palace in a park that is open all year."
        value={picked} onChange={setPicked} disabled={busy} />
      <SeasonMonthsFields<number | ''> from={from} until={until} onChange={setMonths} />
      <FormControlLabel
        control={<Checkbox size="small" checked={shifts} onChange={(e) => setShifts(e.target.checked)} />}
        label="The months shift from year to year"
      />
      <ReasonPick label={KNOW} reasons={SEASON_CONFIRM_REASON_CODES} value={known} onChange={setKnown} disabled={busy} />
    </FormDialog>
  );
}
