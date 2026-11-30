/**
 * The pop-up lists a curator gives a closure and a season with (#2649, mocks
 * C6 and C7): why it is closed, until which year and month, and the months a
 * season opens and closes. The proposal card and the curate dialog draw the
 * same lists, so an answer means the same on both.
 */

import { MenuItem, Stack, TextField } from '@mui/material';
import { CLOSURE_REASONS, CLOSURE_REASON_WORDS, type ClosureReason } from '@tyr/shared/lifetime';
import { monthNames } from '../../utils/dateFormat';

/** A closure's end as picked: a year, and a month where one is picked; '' while none is. */
export interface PickedEnd { year: number | ''; month: number | '' }

/** The end the pick stands for, or undefined while no year is picked. */
export function endOf(pick: PickedEnd): { year: number; month: number | null; day: null } | undefined {
  return pick.year === '' ? undefined : { year: pick.year, month: pick.month === '' ? null : pick.month, day: null };
}

/** The years a closure's end is picked from: this year and the ten after it, and the one already held. */
function endYears(held: number | ''): number[] {
  const year = new Date().getFullYear();
  const years = Array.from({ length: 11 }, (_, i) => year + i);
  return held === '' || years.includes(held) ? years : [held, ...years];
}

/** Why it is closed, or not known (''); the proposal card labels it "Why closed". */
export function ClosureReasonField({ value, onChange, label = 'Reason' }: {
  value: ClosureReason | ''; onChange: (why: ClosureReason | '') => void; label?: string;
}) {
  return (
    <TextField select size="small" label={label} value={value} onChange={(e) => onChange(e.target.value as ClosureReason | '')} sx={{ minWidth: 200 }}>
      <MenuItem value="">Not known</MenuItem>
      {CLOSURE_REASONS.map((code) => <MenuItem key={code} value={code}>{CLOSURE_REASON_WORDS[code]}</MenuItem>)}
    </TextField>
  );
}

/**
 * Until which year, and which month of it. The proposal card asks "Until
 * when?" above them, so labels them "Year" and "Month", and disables them
 * where the curator says no end is known.
 */
export function ClosureEndFields({ value, onChange, yearLabel = 'Until', disabled = false }: {
  value: PickedEnd; onChange: (end: PickedEnd) => void; yearLabel?: string; disabled?: boolean;
}) {
  return (
    <Stack direction="row" spacing={1}>
      <TextField
        select size="small" label={yearLabel} value={value.year} disabled={disabled} sx={{ minWidth: 110 }}
        onChange={(e) => onChange({ year: e.target.value === '' ? '' : Number(e.target.value), month: value.month })}
      >
        <MenuItem value="">Year</MenuItem>
        {endYears(value.year).map((y) => <MenuItem key={y} value={y}>{y}</MenuItem>)}
      </TextField>
      <TextField
        select size="small" label="Month" value={value.month} disabled={disabled || value.year === ''} sx={{ minWidth: 140 }}
        onChange={(e) => onChange({ year: value.year, month: e.target.value === '' ? '' : Number(e.target.value) })}
      >
        <MenuItem value="">Any month</MenuItem>
        {monthNames().map((name, i) => <MenuItem key={name} value={i + 1}>{name}</MenuItem>)}
      </TextField>
    </Stack>
  );
}

/** The months a season opens from and closes after. */
export function SeasonMonthsFields({ from, until, onChange }: {
  from: number; until: number; onChange: (months: { from: number; until: number }) => void;
}) {
  const months = monthNames();
  return (
    <Stack direction="row" spacing={1}>
      <TextField select size="small" label="Open from" value={from} sx={{ minWidth: 140 }}
        onChange={(e) => onChange({ from: Number(e.target.value), until })}>
        {months.map((name, i) => <MenuItem key={name} value={i + 1}>{name}</MenuItem>)}
      </TextField>
      <TextField select size="small" label="To" value={until} sx={{ minWidth: 140 }}
        onChange={(e) => onChange({ from, until: Number(e.target.value) })}>
        {months.map((name, i) => <MenuItem key={name} value={i + 1}>{name}</MenuItem>)}
      </TextField>
    </Stack>
  );
}
