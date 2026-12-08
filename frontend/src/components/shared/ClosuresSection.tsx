/**
 * The curate dialog's Closures and seasons (#2649, mock C7): "Closed until
 * 2027 (renovation, OpenStreetMap, confirmed by you on 2 December)" [End this
 * closure] [Correct…]; "Usually open from May to September" [Correct…]
 * [Remove]. A closure or a season enters on the review page, from a proposal
 * a curator confirmed (ADR-0217 decision 13), so the section shows nothing
 * where the place holds neither. Each act asks its reason from a pop-up list
 * (#863), and a button that says what it records records it (#2676): a
 * correction's reason is a field of its form, saved with one *Save*.
 */

import { useState } from 'react';
import {
  Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, Divider, FormControlLabel, Stack, Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CLOSURE_CONFIRM_REASON_CODES, CLOSURE_END_REASON_CODES, SEASON_CONFIRM_REASON_CODES, SEASON_REMOVE_REASON_CODES,
} from '@tyr/shared/curationLog';
import { CLOSURE_REASON_WORDS, isSeason, type ClosureReason } from '@tyr/shared/lifetime';
import {
  changePlaceClosure, changePlaceSeason, fetchPlaceClosures, type ClosureChangeBody, type PlaceClosure, type PlaceSeason,
  type SeasonChangeBody,
} from '../../api/closures';
import { queryKeys } from '../../api/queryKeys';
import { formatDay } from '../../utils/dateFormat';
import { ReasonedButton, ReasonPick, type PickedReason } from './ReasonPick';
import { ClosureEndFields, ClosureReasonField, endOf, SeasonMonthsFields, type PickedEnd } from './ClosureFields';
import { closureAheadLabel, closureLabel, seasonLabel } from './closureWords';

interface Props {
  experienceId: number;
  /** The region the curator has open, which the log names (#863). */
  regionId?: number | null;
  /** After a change landed: the caller refreshes what shows the place. */
  onAnswered: () => void;
}

/** Where it was read and who confirmed it: "(renovation, OpenStreetMap, confirmed by you on 2 December)". */
function provenance(row: Pick<PlaceClosure, 'readFrom' | 'decidedBy' | 'decidedByYou' | 'decidedAt'>, why?: ClosureReason | null): string {
  const who = row.decidedByYou ? 'you' : (row.decidedBy ?? 'a curator');
  const when = row.decidedAt ? ' on ' + formatDay(row.decidedAt) : '';
  const parts = [
    why ? CLOSURE_REASON_WORDS[why].toLowerCase() : null,
    row.readFrom ? 'OpenStreetMap' : null,
    `confirmed by ${who}${when}`,
  ];
  return `(${parts.filter(Boolean).join(', ')})`;
}

export function ClosuresSection({ experienceId, regionId, onAnswered }: Props) {
  const queryClient = useQueryClient();
  const held = useQuery({ queryKey: queryKeys.curation.placeClosures(experienceId), queryFn: () => fetchPlaceClosures(experienceId) });
  const [closure, setClosure] = useState<PlaceClosure | null>(null);
  const [season, setSeason] = useState<PlaceSeason | null>(null);
  const done = {
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.curation.placeClosures(experienceId) });
      setClosure(null);
      setSeason(null);
      onAnswered();
    },
  };
  const closureAct = useMutation({ mutationFn: (body: ClosureChangeBody) => changePlaceClosure(experienceId, body), ...done });
  const seasonAct = useMutation({ mutationFn: (body: SeasonChangeBody) => changePlaceSeason(experienceId, body), ...done });
  const region = regionId ? { regionId } : {};
  const busy = closureAct.isPending || seasonAct.isPending;
  const failed = (closureAct.error ?? seasonAct.error) as Error | null;
  /** Start another act: the error of the last one is not this one's. */
  const fresh = () => {
    closureAct.reset();
    seasonAct.reset();
  };

  if (held.isError) {
    return (
      <>
        <Divider sx={{ my: 2 }} />
        <Typography variant="subtitle2">Closures and seasons</Typography>
        <Alert
          severity="error" sx={{ mt: 0.5 }}
          action={<Button color="inherit" size="small" onClick={() => held.refetch()}>Try again</Button>}
        >
          Could not read them: {held.error.message}
        </Alert>
      </>
    );
  }
  const data = held.data;
  if (!data || (data.closures.length === 0 && data.seasons.length === 0)) return null;
  return (
    <>
      <Divider sx={{ my: 2 }} />
      <Typography variant="subtitle2">Closures and seasons</Typography>
      <Stack spacing={1} sx={{ mt: 0.5 }}>
        {data.closures.map((row) => (
          <ClosureLine
            key={`closure-${row.id}`} row={row} busy={busy}
            onCorrect={() => {
              fresh();
              setClosure(row);
            }}
            onEnd={(reasonCode, note) => {
              fresh();
              closureAct.mutate({ act: 'end', closureId: row.id, reasonCode, ...region, ...(note ? { note } : {}) });
            }}
          />
        ))}
        {data.seasons.map((row) => (
          <Stack key={`season-${row.id}`} direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography variant="body2">
              {seasonLabel({ from_month: row.fromMonth, until_month: row.untilMonth, shifts: row.shifts })} {provenance(row)}
            </Typography>
            <Button
              size="small" variant="text" disabled={busy}
              onClick={() => {
                fresh();
                setSeason(row);
              }}
            >
              Correct…
            </Button>
            <ReasonedButton label="Remove" heading="Why?" reasons={SEASON_REMOVE_REASON_CODES} size="small" variant="text" disabled={busy}
              onRecord={(reasonCode, note) => {
                fresh();
                seasonAct.mutate({ act: 'remove', seasonId: row.id, reasonCode, ...region, ...(note ? { note } : {}) });
              }} />
          </Stack>
        ))}
      </Stack>
      {failed && !closure && !season && <Alert severity="error" sx={{ mt: 1 }}>Could not change it: {failed.message}</Alert>}
      {closure && (
        <ClosureCorrection row={closure} busy={busy} error={failed} onClose={() => setClosure(null)}
          onSave={(body) => closureAct.mutate({ ...body, ...region })} />
      )}
      {season && (
        <SeasonCorrection row={season} busy={busy} error={failed} onClose={() => setSeason(null)}
          onSave={(body) => seasonAct.mutate({ ...body, ...region })} />
      )}
    </>
  );
}

type EndReason = (typeof CLOSURE_END_REASON_CODES)[number];
type ClosureConfirm = (typeof CLOSURE_CONFIRM_REASON_CODES)[number];
type SeasonConfirm = (typeof SEASON_CONFIRM_REASON_CODES)[number];

/** What a correction's reason answers. */
const KNOW = 'How do you know?';

/**
 * One closure: in force, with its end and correction; not begun yet ("Closed
 * from March 2027 until June 2027"), which can be corrected or taken off before
 * readers see it; or over.
 */
function ClosureLine({ row, busy, onEnd, onCorrect }: {
  row: PlaceClosure; busy: boolean;
  onEnd: (reasonCode: EndReason, note?: string) => void; onCorrect: () => void;
}) {
  let words = 'Closed once, now over';
  if (row.inForce) words = closureLabel({ until: row.until, why: row.why });
  else if (row.ahead && row.from) words = closureAheadLabel(row.from, row.until);
  const open = row.inForce || row.ahead;
  return (
    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
      <Typography variant="body2" color={open ? 'text.primary' : 'text.secondary'}>{words} {provenance(row, row.why)}</Typography>
      {open && (
        <>
          {row.ahead ? (
            // Before it begins there is one reason to take it off: it will not close after all.
            <Button size="small" variant="outlined" color="inherit" disabled={busy} onClick={() => onEnd('never-closed')}>
              Take it off
            </Button>
          ) : (
            <ReasonedButton<EndReason>
              label="End this closure" heading="Why?" size="small" disabled={busy}
              reasons={CLOSURE_END_REASON_CODES} onRecord={onEnd}
            />
          )}
          <Button size="small" variant="text" disabled={busy} onClick={onCorrect}>Correct…</Button>
        </>
      )}
    </Stack>
  );
}

/** The end the curator picked, keeping the held one's day where they left its year and month as they were. */
function correctedEnd(row: PlaceClosure, end: PickedEnd): { year: number; month: number | null; day: number | null } | null {
  const picked = endOf(end);
  if (!picked) return null;
  const held = row.until;
  return held && held.year === picked.year && held.month === picked.month
    ? { year: held.year, month: held.month, day: held.day }
    : picked;
}

function ClosureCorrection({ row, busy, error, onClose, onSave }: {
  row: PlaceClosure; busy: boolean; error: Error | null; onClose: () => void; onSave: (body: ClosureChangeBody) => void;
}) {
  const [why, setWhy] = useState<ClosureReason | ''>(row.why ?? '');
  const [end, setEnd] = useState<PickedEnd>({ year: row.until?.year ?? '', month: row.until?.month ?? '' });
  const [known, setKnown] = useState<PickedReason<ClosureConfirm> | null>(null);
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Correct the closure</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <ClosureReasonField value={why} onChange={setWhy} />
          <ClosureEndFields value={end} onChange={setEnd} />
          <Typography variant="caption" color="text.secondary">Leave the year empty where no end is known.</Typography>
          <ReasonPick label={KNOW} reasons={CLOSURE_CONFIRM_REASON_CODES} value={known} onChange={setKnown} disabled={busy} />
          {error && <Alert severity="error">Could not change it: {error.message}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={busy || !known}
          onClick={() => known && onSave({
            act: 'correct', closureId: row.id, why: why === '' ? null : why, until: correctedEnd(row, end),
            reasonCode: known.reasonCode, ...(known.note ? { note: known.note } : {}),
          })}>
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function SeasonCorrection({ row, busy, error, onClose, onSave }: {
  row: PlaceSeason; busy: boolean; error: Error | null; onClose: () => void; onSave: (body: SeasonChangeBody) => void;
}) {
  const [months, setMonths] = useState({ from: row.fromMonth, until: row.untilMonth });
  const [shifts, setShifts] = useState(row.shifts);
  const [known, setKnown] = useState<PickedReason<SeasonConfirm> | null>(null);
  return (
    <Dialog open onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Correct the season</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <SeasonMonthsFields from={months.from} until={months.until} onChange={setMonths} />
          <FormControlLabel
            control={<Checkbox size="small" checked={shifts} onChange={(e) => setShifts(e.target.checked)} />}
            label="The months shift from year to year"
          />
          <ReasonPick label={KNOW} reasons={SEASON_CONFIRM_REASON_CODES} value={known} onChange={setKnown} disabled={busy} />
          {error && <Alert severity="error">Could not change it: {error.message}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={busy || !known || !isSeason(months.from, months.until)}
          onClick={() => known && onSave({
            act: 'correct', seasonId: row.id, fromMonth: months.from, untilMonth: months.until, shifts,
            reasonCode: known.reasonCode, ...(known.note ? { note: known.note } : {}),
          })}>
          Save
        </Button>
      </DialogActions>
    </Dialog>
  );
}
