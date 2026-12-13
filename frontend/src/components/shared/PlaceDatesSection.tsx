/**
 * The curate dialog's Dates section (#2649, mock C4): when the place was
 * built, when and how it ended, when it was rebuilt, and whose word that is.
 * A curator answers the place's standing here, through its own endpoint
 * (`setExperienceStanding`): a gone place still stands, its end is another
 * day or word, or a standing place no longer stands. Each act asks its reason
 * from a pop-up list (#863) and is recorded by a button that says so (#2676), and the curator's dates are kept: a later run
 * that reads other dates asks first, on the review page.
 */

import { useState } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Divider, Link, MenuItem, Stack, TextField, Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GONE_REASON_CODES, PERIOD_CORRECTION_REASON_CODES, STANDS_REASON_CODES } from '@tyr/shared/curationLog';
import { MEMBERSHIP_ENDING, PLACE_ENDINGS, ENDING_WORDS, type PlaceEnding } from '@tyr/shared/lifetime';
import { fetchExperienceStanding, setExperienceStanding } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import { safeHref } from '../../utils/safeHref';
import { wikidataItemUrl } from '../../utils/wikidataLinks';
import { HelpHint } from '../curation/HelpHint';
import { ReasonedButton, ReasonPick, type PickedReason } from './ReasonPick';
import { chosenDay, DayChoice, NOTHING_TYPED, type DayPick, type PickedDay } from './DayChoice';
import { standingRows } from './periodWords';
import { PastPositionsRows } from './PastPositionsRows';

/** How a place's standing may end, in the order the list offers them; a kind's closing is not among them. */
export type PlaceEndingChoice = Exclude<PlaceEnding, 'closed'>;
/** A reason the end form offers: a correction's where the place is gone already, else a *gone*'s. */
type EndReason = (typeof PERIOD_CORRECTION_REASON_CODES)[number] | (typeof GONE_REASON_CODES)[number];

export const PLACE_ENDING_CHOICES = PLACE_ENDINGS.filter((ending): ending is PlaceEndingChoice => ending !== MEMBERSHIP_ENDING);

/** The "How it ended" pop-up list: the place's endings, and none known (''). */
export function EndingChoice({ value, onChange }: { value: PlaceEndingChoice | ''; onChange: (ending: PlaceEndingChoice | '') => void }) {
  return (
    <TextField
      select size="small" label="How it ended" value={value} sx={{ maxWidth: 220 }}
      onChange={(e) => onChange(e.target.value as PlaceEndingChoice | '')}
    >
      {PLACE_ENDING_CHOICES.map((ending) => <MenuItem key={ending} value={ending}>{ENDING_WORDS[ending]}</MenuItem>)}
      <MenuItem value="">Not known</MenuItem>
    </TextField>
  );
}

interface Props {
  experienceId: number;
  name: string;
  /** The region the curator has open, which the log names (#863). */
  regionId?: number | null;
  /** After an answer landed: the caller refreshes what shows the place. */
  onAnswered: () => void;
}

export function PlaceDatesSection({ experienceId, name, regionId, onAnswered }: Props) {
  const queryClient = useQueryClient();
  const standing = useQuery({
    queryKey: queryKeys.curation.placeStanding(experienceId),
    queryFn: () => fetchExperienceStanding(experienceId),
  });
  const [editing, setEditing] = useState(false);
  const [pick, setPick] = useState<DayPick>('other');
  const [typed, setTyped] = useState(NOTHING_TYPED);
  const [ending, setEnding] = useState<PlaceEndingChoice | ''>('');
  const [why, setWhy] = useState<PickedReason<EndReason> | null>(null);

  const answer = useMutation({
    mutationFn: (body: Parameters<typeof setExperienceStanding>[1]) => setExperienceStanding(experienceId, body),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.curation.placeStanding(experienceId) });
      setEditing(false);
      onAnswered();
    },
  });

  const data = standing.data;
  if (!data) return null;
  const last = data.periods.at(-1);
  const offer: PickedDay | null = data.gone && last?.until && last.until.span === null
    ? { year: last.until.year, month: last.until.month, day: last.until.day }
    : null;
  const until = chosenDay(pick, offer, typed);
  const base = { ...(regionId ? { regionId } : {}), expected: { gone: data.gone } };
  const sourceHref = safeHref(data.item ? wikidataItemUrl(data.item) : null);

  const openEnd = () => {
    setPick(offer ? 'source' : 'other');
    setTyped(NOTHING_TYPED);
    setEnding(data.gone && last?.ending && last.ending !== MEMBERSHIP_ENDING ? last.ending as PlaceEndingChoice : '');
    setWhy(null);
    setEditing(true);
  };

  return (
    <>
      <Divider sx={{ my: 2 }} />
      <Stack direction="row" alignItems="center" spacing={0.5}>
        <Typography variant="subtitle2">Dates</Typography>
        <HelpHint label="what happens to these dates" text="A later run that reads other dates asks you on the review page." />
      </Stack>
      {data.periods.length === 0
        ? <Typography variant="body2" color="text.secondary">No dates recorded.</Typography>
        : (
          <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 2, rowGap: 0.25, m: 0 }}>
            {standingRows(data.periods).map((row) => (
              <Box key={`${row.label}-${row.when}`} sx={{ display: 'contents' }}>
                <Typography component="dt" variant="body2" color="text.secondary">{row.label}</Typography>
                <Typography component="dd" variant="body2" sx={{ m: 0 }}>{row.when}</Typography>
              </Box>
            ))}
          </Box>
        )}
      {data.source && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
          {sourceHref ? <Link href={sourceHref} target="_blank" rel="noopener noreferrer">From {data.source}: {name}</Link> : `From ${data.source}`}
          {data.byCurator && ', confirmed by a curator'}
        </Typography>
      )}
      {!data.source && data.byCurator && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>Set by a curator</Typography>
      )}
      {/* The sites it stood at before (#2893), which lists of past years draw it at. */}
      <PastPositionsRows experienceId={experienceId} name={name} regionId={regionId} onAnswered={onAnswered} />
      {answer.isError && !editing && (
        <Alert severity="error" sx={{ mt: 1 }}>Could not change it: {(answer.error as Error).message}</Alert>
      )}
      <Stack direction="row" spacing={1} sx={{ mt: 1 }} flexWrap="wrap" useFlexGap>
        {data.gone ? (
          <>
            <ReasonedButton
              label="It still stands" heading="Why?" reasons={STANDS_REASON_CODES} size="small"
              disabled={answer.isPending}
              onRecord={(reasonCode, note) => answer.mutate({ ...base, answer: 'stands', reasonCode, ...(note ? { note } : {}) })}
            />
            <Button size="small" variant="text" onClick={openEnd}>Change the end…</Button>
          </>
        ) : (
          <Button size="small" variant="outlined" onClick={openEnd}>It no longer stands…</Button>
        )}
      </Stack>

      <Dialog open={editing} onClose={() => setEditing(false)} maxWidth="xs" fullWidth>
        <DialogTitle>{data.gone ? 'Change the end' : 'It no longer stands'}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 2 }}>{name}</Typography>
          <Stack spacing={2}>
            <DayChoice
              label="Ended on" offer={offer} source={offer ? { href: sourceHref, name } : null}
              pick={pick} onPick={setPick} typed={typed} onType={setTyped} withEra
            />
            <EndingChoice value={ending} onChange={setEnding} />
            <ReasonPick
              label={data.gone ? 'Why does it differ from the source?' : 'Why?'}
              reasons={data.gone ? PERIOD_CORRECTION_REASON_CODES : GONE_REASON_CODES}
              value={why} onChange={setWhy} disabled={answer.isPending}
            />
            <Typography variant="caption" color="text.secondary">
              Your date stays. A later run that reads otherwise asks you first.
            </Typography>
            {answer.isError && <Alert severity="error">Could not change it: {(answer.error as Error).message}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditing(false)}>Cancel</Button>
          <Button
            variant="contained" disabled={answer.isPending || until === undefined || !why}
            onClick={() => why && answer.mutate({
              ...base, answer: 'gone', reasonCode: why.reasonCode, ...(why.note ? { note: why.note } : {}),
              until: until ?? null, ending: ending === '' ? null : ending,
            })}
          >
            Save
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
