import { useState } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Alert,
  Button,
  TextField,
  Box,
  Typography,
  Chip,
  Paper,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  FormControlLabel,
  Checkbox,
} from '@mui/material';
import type { Region } from '../../../../types';
import type { RegionPeriod, UpdateRegionBody } from '../../../../api/regions';
import { useEditForm } from '../../../../hooks/useEditForm';
import { formatApproximateDate, formatDayMonth } from '../../../../utils/dateFormat';
import { RegionPeriodFields } from './RegionPeriodFields';

/** The fields this dialog edits, named by the request body's keys (ADR-0076). */
type RegionFields = Required<Pick<UpdateRegionBody, 'name' | 'parentRegionId' | 'color' | 'usesHull' | 'period'>>;

const NO_PERIOD: RegionPeriod = { from: null, until: null };

/**
 * Why a closed region is closed, from its record (#2891): "Closed on 1 Jan
 * 2024. It was replaced as an entity, by a change of country or power.
 * Recorded on 13 Dec."
 */
function closedWords(region: Region): string | null {
  const until = region.period?.until;
  if (!region.closed || !until) return null;
  const recorded = region.closingRecordedAt ? ` Recorded on ${formatDayMonth(region.closingRecordedAt)}.` : '';
  return `Closed on ${formatApproximateDate(until, true)}. It was replaced as an entity, by a change of country or power.${recorded}`;
}

const REQUIRED = ['name'] as const;

interface EditRegionDialogProps {
  region: Region | null;
  regions: Region[];
  onClose: () => void;
  /** Sends the changed fields; a rejection is shown in the dialog, which stays open. */
  onSave: (changes: UpdateRegionBody) => Promise<unknown>;
}

export function EditRegionDialog({
  region,
  regions,
  onClose,
  onSave,
}: EditRegionDialogProps) {
  const form = useEditForm<RegionFields>({
    initial: {
      name: region?.name ?? '',
      parentRegionId: region?.parentRegionId ?? null,
      color: region?.color ?? null,
      usesHull: region?.usesHull ?? false,
      period: region?.period ?? NO_PERIOD,
    },
    resetKey: region?.id ?? null,
    required: REQUIRED,
  });
  const { parentRegionId, color, usesHull, period } = form.values;
  const [pending, setPending] = useState(false);
  // A month or a day typed with no year yet: Save waits for the year.
  const [periodUnfinished, setPeriodUnfinished] = useState(false);
  // An end newly entered closes the region: the dialog says what follows, and its button says so.
  const closing = !region?.closed && period.until !== null;
  const [parentRegionSearch, setParentRegionSearch] = useState('');
  const [showParentSearchResults, setShowParentSearchResults] = useState(false);
  const [inheritParentColor, setInheritParentColor] = useState(false);

  const handleClose = () => {
    setPeriodUnfinished(false);
    setParentRegionSearch('');
    setShowParentSearchResults(false);
    setInheritParentColor(false);
    onClose();
  };

  const handleSave = async () => {
    setPending(true);
    const saved = await form.submit(onSave);
    setPending(false);
    if (saved) handleClose();
  };

  return (
    <Dialog open={!!region} onClose={handleClose} maxWidth="sm" fullWidth>
      <DialogTitle>Edit Region</DialogTitle>
      <DialogContent>
        {form.formError && <Alert severity="error" sx={{ mb: 1 }}>{form.formError}</Alert>}
        {region && closedWords(region) && (
          <Alert severity="info" icon={false} sx={{ mb: 1 }}>{closedWords(region)}</Alert>
        )}
        <TextField
          fullWidth
          label="Name"
          {...form.field('name')}
          sx={{ mt: 1, mb: 0 }}
        />
        <RegionPeriodFields
          key={region?.id ?? 'none'}
          initial={region?.period ?? NO_PERIOD}
          closed={region?.closed === true}
          onChange={(next) => {
            setPeriodUnfinished(next === undefined);
            if (next) form.set('period', next);
          }}
        />
        {closing && (
          <Alert severity="warning" icon={false} sx={{ mt: 1.5 }}>
            <strong>Saving closes {form.values.name || region?.name}.</strong> It is kept with the visits travellers
            marked on it, and is no longer drawn on today's map. Places put in it by hand will be asked where they go now.
          </Alert>
        )}

        <Box sx={{ mb: 2 }} />

        {/* Parent region selector with search */}
        <Box sx={{ mb: 2 }}>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            Parent Region
          </Typography>
          {parentRegionId ? (
            <Chip
              label={regions.find(r => r.id === parentRegionId)?.name || 'Unknown'}
              onDelete={() => form.set('parentRegionId', null)}
              sx={{ mb: 1 }}
            />
          ) : (
            <Chip label="None (Root Level)" variant="outlined" sx={{ mb: 1 }} />
          )}
          <TextField
            fullWidth
            size="small"
            placeholder="Search for a parent region..."
            value={parentRegionSearch}
            onChange={(e) => {
              setParentRegionSearch(e.target.value);
              setShowParentSearchResults(true);
            }}
            onFocus={() => setShowParentSearchResults(true)}
          />
          {showParentSearchResults && parentRegionSearch && (
            <Paper variant="outlined" sx={{ mt: 1, maxHeight: 150, overflow: 'auto' }}>
              <List dense>
                <ListItem disablePadding>
                  <ListItemButton
                    onClick={() => {
                      form.set('parentRegionId', null);
                      setParentRegionSearch('');
                      setShowParentSearchResults(false);
                    }}
                  >
                    <ListItemText primary="None (Root Level)" />
                  </ListItemButton>
                </ListItem>
                {regions
                  .filter(r =>
                    r.id !== region?.id && // Can't be its own parent
                    r.name.toLowerCase().includes(parentRegionSearch.toLowerCase())
                  )
                  .slice(0, 10)
                  .map(r => (
                    <ListItem key={r.id} disablePadding>
                      <ListItemButton
                        onClick={() => {
                          form.set('parentRegionId', r.id);
                          // Inherit color from new parent by default
                          if (inheritParentColor && r.color) form.set('color', r.color);
                          setParentRegionSearch('');
                          setShowParentSearchResults(false);
                          setInheritParentColor(true); // Reset for next selection
                        }}
                      >
                        <ListItemText
                          primary={r.name}
                          secondary={r.parentRegionId ? `in ${regions.find(p => p.id === r.parentRegionId)?.name}` : 'Root level'}
                        />
                      </ListItemButton>
                    </ListItem>
                  ))
                }
                {regions.filter(r =>
                  r.id !== region?.id &&
                  r.name.toLowerCase().includes(parentRegionSearch.toLowerCase())
                ).length === 0 && (
                  <ListItem>
                    <ListItemText primary="No matching regions" secondary="Try a different search" />
                  </ListItem>
                )}
              </List>
            </Paper>
          )}
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <Typography>Color:</Typography>
          <input
            type="color"
            value={color || '#3388ff'}
            onChange={(e) => form.set('color', e.target.value)}
            style={{ width: 50, height: 30 }}
          />
          {parentRegionId && (
            <FormControlLabel
              control={
                <Checkbox
                  size="small"
                  checked={inheritParentColor}
                  onChange={(e) => {
                    setInheritParentColor(e.target.checked);
                    if (e.target.checked) {
                      const parent = regions.find(r => r.id === parentRegionId);
                      if (parent?.color) form.set('color', parent.color);
                    }
                  }}
                />
              }
              label={<Typography variant="body2">Use parent's color</Typography>}
            />
          )}
        </Box>

        {/* Hull toggle */}
        <Box sx={{ mt: 2 }}>
          <FormControlLabel
            control={
              <Checkbox
                checked={usesHull}
                onChange={(e) => form.set('usesHull', e.target.checked)}
              />
            }
            label={
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Typography variant="body2">Uses Hull</Typography>
                <Typography variant="caption" color="text.secondary">
                  Uses hull envelope for map display
                </Typography>
              </Box>
            }
          />
        </Box>

      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose}>Cancel</Button>
        <Button
          variant="contained"
          color={closing ? 'warning' : 'primary'}
          onClick={handleSave}
          disabled={!form.dirty || form.missing || periodUnfinished || pending}
        >
          {closing ? `Close ${region?.name}` : 'Save'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
