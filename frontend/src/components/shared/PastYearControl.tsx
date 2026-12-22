/**
 * "Places as of: Today ▾" (#2653, mock V4): the control that reads the lists
 * as of a past year and returns them to today, at the head of Map mode's
 * Experiences panel and of Discover's kind list. One setting for the tab
 * (`pastYear.ts`): both lists, their counts, Discover's tree counts and the
 * map follow it; the traveller's visits do not change.
 *
 * The menu holds Today, the years the traveller gave in this tab, each with
 * the place it was given for, and "Another year…", which opens a year field
 * from 1900 to this year. A past year tints the strip and shows "Back to
 * today". Shown to a signed-in traveller only, since only
 * their own read takes a year.
 */

import { useState, type FormEvent } from 'react';
import { Box, Button, ListItemIcon, ListItemText, Menu, MenuItem, TextField, Tooltip } from '@mui/material';
import { alpha } from '@mui/material/styles';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import CheckIcon from '@mui/icons-material/Check';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import { FIRST_VISIT_YEAR } from '@tyr/shared/visits';
import { isListYear, thisListYear } from '@tyr/shared/visits';
import { showYear, useGivenYears, usePastYear } from './pastYear';
import { placeInSentence } from '@tyr/shared/commemorates';

/** What the strip's ⓘ says while a past year is set. */
export const pastYearInfo = (year: number): string =>
  `Lists show what stood and was listed in ${year}. Your visits do not change.`;

export function PastYearControl() {
  const year = usePastYear();
  const given = useGivenYears();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [asking, setAsking] = useState(false);
  const [typed, setTyped] = useState('');
  const thisYear = thisListYear();
  const typedYear = Number(typed);
  const typedValid = typed.trim() !== '' && isListYear(typedYear);

  const choose = (next: number | null) => {
    setAnchor(null);
    setAsking(false);
    showYear(next);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (typedValid) choose(typedYear);
  };

  return (
    <Box
      sx={theme => ({
        px: 1.5, py: 0.5, borderBottom: 1, flexShrink: 0,
        borderColor: year === null ? 'divider' : alpha(theme.palette.primary.main, 0.3),
        bgcolor: year === null ? 'transparent' : alpha(theme.palette.primary.main, 0.08),
      })}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <Button
          size="small"
          color="inherit"
          variant={year === null ? 'text' : 'outlined'}
          endIcon={<ArrowDropDownIcon />}
          onClick={event => setAnchor(event.currentTarget)}
          aria-haspopup="menu"
          aria-expanded={anchor !== null}
          sx={{ textTransform: 'none', fontWeight: 400 }}
        >
          Places as of:&nbsp;<strong>{year ?? 'Today'}</strong>
        </Button>
        {year !== null && (
          <Tooltip title={pastYearInfo(year)} describeChild>
            <InfoOutlined aria-label={pastYearInfo(year)} sx={{ fontSize: 16, color: 'text.secondary' }} />
          </Tooltip>
        )}
        <Box sx={{ flex: 1 }} />
        {year !== null && (
          <Button size="small" onClick={() => choose(null)}>Back to today</Button>
        )}
      </Box>
      <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)}>
        <MenuItem selected={year === null} onClick={() => choose(null)}>
          <ListItemIcon>{year === null && <CheckIcon fontSize="small" />}</ListItemIcon>
          <ListItemText>Today</ListItemText>
        </MenuItem>
        {given.map(entry => (
          <MenuItem key={entry.year} selected={year === entry.year} onClick={() => choose(entry.year)}>
            <ListItemIcon>{year === entry.year && <CheckIcon fontSize="small" />}</ListItemIcon>
            <ListItemText primary={entry.year} secondary={`The year you gave for ${placeInSentence(entry.label)}`} />
          </MenuItem>
        ))}
        <MenuItem onClick={() => { setAnchor(null); setTyped(''); setAsking(true); }}>
          <ListItemIcon />
          <ListItemText>Another year…</ListItemText>
        </MenuItem>
      </Menu>
      {asking && (
        <Box component="form" onSubmit={submit} sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, py: 0.5 }}>
          <TextField
            size="small"
            label="Year"
            value={typed}
            onChange={event => setTyped(event.target.value.replace(/\D/g, '').slice(0, 4))}
            autoFocus
            slotProps={{ htmlInput: { inputMode: 'numeric' } }}
            helperText={`From ${FIRST_VISIT_YEAR} to ${thisYear}`}
            error={typed.length === 4 && !typedValid}
            sx={{ width: 120 }}
          />
          <Button type="submit" size="small" variant="contained" disabled={!typedValid} sx={{ mt: 0.5 }}>Show</Button>
          <Button size="small" onClick={() => setAsking(false)} sx={{ mt: 0.5 }}>Cancel</Button>
        </Box>
      )}
    </Box>
  );
}
