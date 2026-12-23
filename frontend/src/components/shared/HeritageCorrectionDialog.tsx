/**
 * Correct the World Heritage facts (#2648): the criteria as ten ticks, the
 * cultural six apart from the natural four, each with its label and its
 * meaning; and the inscribed area in hectares. The stays on the Danger List
 * are corrected as every dated fact is (`DatedFactRows`).
 *
 * Saving asks why the facts differ from UNESCO's data, from a pop-up list, and
 * claims each fact it changed: a later run leaves it as it stands and asks on
 * the review page where it reads otherwise. Seville is the case: UNESCO's
 * dataset leaves out its (vi), "Tied to events or ideas", which the List's own
 * page gives.
 */

import { useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, TextField, Typography,
} from '@mui/material';
import { useMutation } from '@tanstack/react-query';
import { HERITAGE_CORRECTION_REASON_CODES } from '@tyr/shared/curationLog';
import { HERITAGE_CRITERIA } from '@tyr/shared/heritage';
import { correctPlaceHeritage, type HeritageCorrected, type HeritageRecord } from '../../api/heritage';
import { HERITAGE_REASON_WORDS } from '../../utils/heritageWords';
import { unescoCriterion } from '../../utils/unescoCriteria';
import { ReasonPick, type PickedReason } from './ReasonPick';
import { correctionOf, formOf, type HeritageForm } from './heritageForm';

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
  const blocked = errors.area !== undefined || errors.criteria !== undefined;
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
      <DialogTitle>Correct the criteria or the area</DialogTitle>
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
        <Box sx={{ mt: 2 }}>
          <ReasonPick
            label="Why does it differ from UNESCO’s data?" reasons={HERITAGE_CORRECTION_REASON_CODES}
            words={HERITAGE_REASON_WORDS} value={why} onChange={setWhy} disabled={saving}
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
