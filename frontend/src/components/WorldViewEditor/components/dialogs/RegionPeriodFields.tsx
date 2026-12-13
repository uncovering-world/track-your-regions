import { useState } from 'react';
import { Box, MenuItem, TextField, Typography } from '@mui/material';
import { daysInMonth } from '@tyr/shared/approximateDates';
import type { RegionPeriod, RegionPeriodEnd } from '../../../../api/regions';
import { monthNames } from '../../../../utils/dateFormat';

/** One end as typed: the year as text, so an emptied box is an end not said. */
interface EndDraft { year: string; month: number | null; day: number | null }

const ANY = '';

function draftOf(end: RegionPeriodEnd | null): EndDraft {
  return end ? { year: String(end.year), month: end.month, day: end.day } : { year: '', month: null, day: null };
}

/**
 * The end a draft says, or null where it says none; `undefined` where it is
 * not a date yet, a month or a day with no year: Save waits for the year.
 */
function endOf(draft: EndDraft): RegionPeriodEnd | null | undefined {
  const year = draft.year.trim() === '' ? null : Number(draft.year);
  if (year === null) return draft.month === null ? null : undefined;
  if (!Number.isInteger(year) || year < 1 || year > 9999) return undefined;
  const day = draft.month !== null && draft.day !== null && draft.day <= daysInMonth(year, draft.month) ? draft.day : null;
  return { year, month: draft.month, day };
}

interface EndRowProps {
  label: string;
  draft: EndDraft;
  onChange: (draft: EndDraft) => void;
}

/** One end's line: a month and a day picked from lists, and the year typed, each left empty where not known. */
function EndRow({ label, draft, onChange }: EndRowProps) {
  const year = Number(draft.year) || 2000;
  const days = draft.month === null ? 0 : daysInMonth(year, draft.month);
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: '56px 140px 90px 100px', gap: 1, alignItems: 'center', mt: 1.5 }}>
      <Typography variant="body2">{label}</Typography>
      <TextField
        select size="small" label="Month" value={draft.month ?? ANY}
        onChange={e => {
          const month = e.target.value === ANY ? null : Number(e.target.value);
          onChange({ ...draft, month, day: month === null ? null : draft.day });
        }}
      >
        <MenuItem value={ANY}>Any month</MenuItem>
        {monthNames().map((name, i) => <MenuItem key={name} value={i + 1}>{name}</MenuItem>)}
      </TextField>
      <TextField
        select size="small" label="Day" value={draft.day !== null && draft.day <= days ? draft.day : ANY}
        disabled={draft.month === null}
        onChange={e => onChange({ ...draft, day: e.target.value === ANY ? null : Number(e.target.value) })}
      >
        <MenuItem value={ANY}>Any day</MenuItem>
        {Array.from({ length: days }, (_, i) => <MenuItem key={i + 1} value={i + 1}>{i + 1}</MenuItem>)}
      </TextField>
      <TextField
        size="small" label="Year" value={draft.year}
        slotProps={{ htmlInput: { inputMode: 'numeric', 'aria-label': `${label} year` } }}
        onChange={e => onChange({ ...draft, year: e.target.value.replace(/\D/g, '').slice(0, 4) })}
      />
    </Box>
  );
}

interface RegionPeriodFieldsProps {
  /** The period the region holds now, which the drafts start from. */
  initial: RegionPeriod;
  /** Whether the region is closed now: its hint says how to open it again. */
  closed: boolean;
  /** Called with the period the drafts say, or `undefined` while one is not a date yet. */
  onChange: (period: RegionPeriod | undefined) => void;
}

/**
 * When a region existed (#2891, ADR-0219 decision 6): a beginning and an end,
 * each to the precision an admin knows it. South Sudan from 9 July 2011;
 * Artsakh until 1 January 2024, an end that closes it.
 */
export function RegionPeriodFields({ initial, closed, onChange }: RegionPeriodFieldsProps) {
  const [from, setFrom] = useState(() => draftOf(initial.from));
  const [until, setUntil] = useState(() => draftOf(initial.until));
  const send = (nextFrom: EndDraft, nextUntil: EndDraft) => {
    const f = endOf(nextFrom);
    const u = endOf(nextUntil);
    onChange(f === undefined || u === undefined ? undefined : { from: f, until: u });
  };
  const unfinished = endOf(from) === undefined || endOf(until) === undefined;
  return (
    <Box sx={{ mt: 2 }}>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>When it existed</Typography>
      <EndRow label="From" draft={from} onChange={next => { setFrom(next); send(next, until); }} />
      <EndRow label="Until" draft={until} onChange={next => { setUntil(next); send(from, next); }} />
      <Typography variant="caption" color={unfinished ? 'error' : 'text.secondary'} sx={{ display: 'block', mt: 0.5, ml: '64px' }}>
        {unfinished && 'A month or a day needs a year.'}
        {!unfinished && (closed ? 'Empty the end to open it again.' : 'Leave a date empty where it is not known.')}
      </Typography>
    </Box>
  );
}
