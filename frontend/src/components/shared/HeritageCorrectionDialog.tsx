/**
 * Correct the World Heritage facts (#2648): the criteria as ten ticks, the
 * cultural six apart from the natural four, each with its label and its
 * meaning; the inscribed area in hectares; and the stays on the List of World
 * Heritage in Danger, as rows of from and until.
 *
 * Saving asks why the facts differ from UNESCO's data, from a pop-up list, and
 * claims each fact it changed: a later run leaves it as it stands and asks on
 * the review page where it reads otherwise. Seville is the case: UNESCO's
 * dataset leaves out its (vi), "Tied to events or ideas", which the List's own
 * page gives.
 */

import { useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton,
  MenuItem, Stack, TextField, Typography,
} from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { useMutation } from '@tanstack/react-query';
import { HERITAGE_CORRECTION_REASON_CODES } from '@tyr/shared/curationLog';
import { HERITAGE_CRITERIA } from '@tyr/shared/heritage';
import { correctPlaceHeritage, type HeritageCorrected, type HeritageRecord } from '../../api/heritage';
import { monthNames } from '../../utils/dateFormat';
import { unescoCriterion } from '../../utils/unescoCriteria';
import { ReasonPick, type PickedReason } from './ReasonPick';
import { correctionOf, emptyStay, formOf, type HeritageForm, type StayRow, type TypedDay } from './heritageForm';

/** The reasons, in this dialog's words: the codes a query groups by stay the shared ones. */
export const HERITAGE_CORRECTION_WORDS = {
  'source-page': 'UNESCO’s own page says otherwise',
  'source-text': 'UNESCO’s data can’t be used as written',
} as const;

/** Ten ticks, each with its label and its meaning, one group of a kind. */
function CriteriaTicks({ legend, codes, ticked, onToggle, disabled }: {
  legend: string; codes: readonly string[]; ticked: readonly string[]; onToggle: (code: string) => void; disabled: boolean;
}) {
  return (
    <Box component="fieldset" sx={{ border: 0, m: 0, p: 0 }}>
      <Typography component="legend" variant="caption" color="text.secondary">{legend}</Typography>
      {codes.map((code) => {
        const criterion = unescoCriterion(code.replace(/[()]/g, ''));
        return (
          <FormControlLabel
            key={code}
            sx={{ alignItems: 'flex-start', display: 'flex', mr: 0, my: 0.25 }}
            control={<Checkbox size="small" sx={{ pt: 0.25 }} checked={ticked.includes(code)} disabled={disabled} onChange={() => onToggle(code)} />}
            label={(
              <span>
                <Typography component="span" variant="body2" sx={{ display: 'block', fontWeight: 500 }}>{criterion?.label}</Typography>
                <Typography component="span" variant="caption" color="text.secondary" sx={{ display: 'block' }}>{criterion?.meaning}</Typography>
              </span>
            )}
          />
        );
      })}
    </Box>
  );
}

/** One day of a stay: a year, a month from the list, a day. */
function DayFields({ label, value, onChange, disabled }: {
  label: string; value: TypedDay; onChange: (day: TypedDay) => void; disabled: boolean;
}) {
  return (
    <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap">
      <Typography variant="caption" color="text.secondary" sx={{ width: 40 }}>{label}</Typography>
      <TextField
        size="small" label="Year" value={value.year} sx={{ width: 90 }} disabled={disabled}
        slotProps={{ htmlInput: { inputMode: 'numeric', 'aria-label': `${label} year` } }}
        // A month or day without its year is no day: cleared with the year, as the month clears the day.
        onChange={(e) => onChange(e.target.value.trim() === '' ? { year: '', month: '', day: '' } : { ...value, year: e.target.value })}
      />
      <TextField
        select size="small" label="Month" value={value.month} sx={{ width: 140 }} disabled={disabled || value.year.trim() === ''}
        onChange={(e) => onChange({ ...value, month: e.target.value, day: e.target.value === '' ? '' : value.day })}
      >
        <MenuItem value="">Not known</MenuItem>
        {monthNames().map((name, index) => <MenuItem key={name} value={String(index + 1)}>{name}</MenuItem>)}
      </TextField>
      <TextField
        size="small" label="Day" value={value.day} sx={{ width: 72 }} disabled={disabled || value.month === ''}
        slotProps={{ htmlInput: { inputMode: 'numeric', 'aria-label': `${label} day` } }}
        onChange={(e) => onChange({ ...value, day: e.target.value })}
      />
    </Stack>
  );
}

/**
 * The stays as rows of from and until; an empty until is the stay the site is
 * on today, unless *Ended, day not known* says it ended on a day no one states.
 */
function StayRows({ rows, errors, onChange, disabled }: {
  rows: readonly StayRow[]; errors: Record<number, string>; onChange: (rows: StayRow[]) => void; disabled: boolean;
}) {
  const update = (key: number, patch: Partial<StayRow>) => onChange(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  return (
    <Box>
      <Typography variant="caption" color="text.secondary" component="p">Danger List stays</Typography>
      {rows.length === 0 && <Typography variant="body2" color="text.secondary">None recorded.</Typography>}
      {rows.map((row, index) => (
        <Stack key={row.key} direction="row" spacing={1} alignItems="flex-start" sx={{ my: 1 }}>
          <Stack spacing={1} sx={{ flex: 1 }}>
            <DayFields label="From" value={row.from} disabled={disabled} onChange={(from) => update(row.key, { from })} />
            <DayFields label="Until" value={row.until} disabled={disabled || row.endedUnknown} onChange={(until) => update(row.key, { until })} />
            <FormControlLabel
              sx={{ mt: -0.5 }}
              control={(
                <Checkbox
                  size="small" checked={row.endedUnknown} disabled={disabled}
                  onChange={(event) => update(row.key, { endedUnknown: event.target.checked, until: { year: '', month: '', day: '' } })}
                />
              )}
              label={<Typography variant="body2">Ended, day not known</Typography>}
            />
            <Typography variant="caption" color={errors[row.key] ? 'error' : 'text.secondary'}>
              {errors[row.key] ?? (row.until.year === '' && !row.endedUnknown ? 'No until: on the list today.' : '')}
            </Typography>
          </Stack>
          <IconButton aria-label={`Remove stay ${index + 1}`} size="small" disabled={disabled} onClick={() => onChange(rows.filter((other) => other.key !== row.key))}>
            <DeleteOutlineIcon fontSize="small" />
          </IconButton>
        </Stack>
      ))}
      <Button size="small" sx={{ pl: 0 }} disabled={disabled} onClick={() => onChange([...rows, emptyStay()])}>+ Add a stay</Button>
    </Box>
  );
}

export function HeritageCorrectionDialog({ experienceId, record, regionId, onClose, onSaved }: {
  experienceId: number;
  record: HeritageRecord;
  /** The region the curator has open, which the history names. */
  regionId?: number | null;
  onClose: () => void;
  onSaved: (result: HeritageCorrected) => void;
}) {
  // The record as the dialog opened on it: a refetch while it is open must not turn an untouched fact into a change.
  const [opened] = useState(record);
  const [form, setForm] = useState<HeritageForm>(() => formOf(opened));
  const [why, setWhy] = useState<PickedReason<(typeof HERITAGE_CORRECTION_REASON_CODES)[number]> | null>(null);
  const { changes, errors } = correctionOf(form, opened);
  const blocked = errors.area !== undefined || errors.criteria !== undefined || Object.keys(errors.stays).length > 0;
  const nothing = Object.keys(changes).length === 0;
  const save = useMutation({
    mutationFn: ({ reasonCode, note }: { reasonCode: (typeof HERITAGE_CORRECTION_REASON_CODES)[number]; note?: string }) =>
      correctPlaceHeritage(experienceId, { ...changes, reasonCode, ...(note ? { note } : {}), ...(regionId ? { regionId } : {}) }),
    onSuccess: (result) => onSaved(result),
  });
  // What a pending save sends is fixed: an edit made meanwhile would be closed away unsent.
  const saving = save.isPending;
  const toggle = (code: string) => setForm((current) => ({
    ...current,
    criteria: current.criteria.includes(code) ? current.criteria.filter((c) => c !== code) : [...current.criteria, code],
  }));

  // Not dismissed while a save is in flight: its answer would close a dialog reopened meanwhile, edits and all.
  return (
    <Dialog open onClose={saving ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Correct the World Heritage facts</DialogTitle>
      <DialogContent>
        <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 1.5 }}>
          Your values stay. If a later run reads otherwise, you’re asked on the review page.
        </Typography>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, columnGap: 3 }}>
          <CriteriaTicks legend="Cultural criteria" codes={HERITAGE_CRITERIA.slice(0, 6)} ticked={form.criteria} onToggle={toggle} disabled={saving} />
          <CriteriaTicks legend="Natural criteria" codes={HERITAGE_CRITERIA.slice(6)} ticked={form.criteria} onToggle={toggle} disabled={saving} />
        </Box>
        {errors.criteria && <Typography variant="caption" color="error">{errors.criteria}</Typography>}
        <TextField
          size="small" label="Area (ha)" value={form.area} sx={{ mt: 2, mb: 2, maxWidth: 240 }} fullWidth disabled={saving}
          slotProps={{ htmlInput: { inputMode: 'decimal' } }}
          error={errors.area !== undefined}
          helperText={errors.area ?? 'The listed site, without its buffer zone.'}
          onChange={(e) => setForm({ ...form, area: e.target.value })}
        />
        <StayRows rows={form.stays} errors={errors.stays} disabled={saving} onChange={(stays) => setForm({ ...form, stays })} />
        <Box sx={{ mt: 2 }}>
          <ReasonPick
            label="Why does it differ from UNESCO’s data?" reasons={HERITAGE_CORRECTION_REASON_CODES}
            words={HERITAGE_CORRECTION_WORDS} value={why} onChange={setWhy} disabled={saving}
          />
        </Box>
        {save.error && <Alert severity="error" sx={{ mt: 1 }}>{save.error.message}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>Cancel</Button>
        <Button
          variant="contained" disabled={blocked || nothing || !why || save.isPending}
          onClick={() => why && save.mutate({ reasonCode: why.reasonCode, note: why.note })}
        >
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}
