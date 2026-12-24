/**
 * The curate dialog's Closures and seasons (#2649, mock C7): "Closed until
 * 2027 (renovation, OpenStreetMap, confirmed by you on 2 December)" [End this
 * closure] [Correct…]; "Usually open from May to September" [Correct…]
 * [Remove]. A closure or a season enters on the review page, from a proposal
 * a curator confirmed (ADR-0217 decision 13), or here by hand: "+ Add a
 * closure", "+ Add a season", of the place or of a named part of it (#3378,
 * ADR-0321). So the section stands where the place holds neither. Each act asks
 * its reason from a pop-up list (#863), and a button that says what it records
 * records it (#2676): the reason of an entry or a correction is a field of its
 * form (`ClosureForms.tsx`), saved with one *Save*.
 */

import { useState } from 'react';
import { Alert, Button, Divider, Stack, Typography } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CLOSURE_END_REASON_CODES, SEASON_REMOVE_REASON_CODES } from '@tyr/shared/curationLog';
import { CLOSURE_REASON_WORDS, type ClosureReason } from '@tyr/shared/lifetime';
import {
  changePlaceClosure, changePlaceSeason, fetchPlaceClosures, type ClosureChangeBody, type PlaceClosure, type PlaceSeason,
  type SeasonChangeBody,
} from '../../api/closures';
import { queryKeys } from '../../api/queryKeys';
import { formatDay } from '../../utils/dateFormat';
import { ReasonedButton } from './ReasonPick';
import { ClosureForm, SeasonForm } from './ClosureForms';
import { closureAheadLabel, closureLabel, partClosureLabel, seasonLabel, wordsOfPart } from './closureWords';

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
  /** The form open: over the closure or the season it corrects, or over none, to add one. */
  const [form, setForm] = useState<{ of: 'closure'; row: PlaceClosure | null } | { of: 'season'; row: PlaceSeason | null } | null>(null);
  const done = {
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.curation.placeClosures(experienceId) });
      setForm(null);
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
  const open = (next: NonNullable<typeof form>) => {
    fresh();
    setForm(next);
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
  if (!data) return null;
  return (
    <>
      <Divider sx={{ my: 2 }} />
      <Typography variant="subtitle2">Closures and seasons</Typography>
      <Stack spacing={1} sx={{ mt: 0.5 }}>
        {data.closures.map((row) => (
          <ClosureLine
            key={`closure-${row.id}`} row={row} busy={busy}
            onCorrect={() => open({ of: 'closure', row })}
            onEnd={(reasonCode, note) => {
              fresh();
              closureAct.mutate({ act: 'end', closureId: row.id, reasonCode, ...region, ...(note ? { note } : {}) });
            }}
          />
        ))}
        {data.seasons.map((row) => (
          <Stack key={`season-${row.id}`} direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Typography variant="body2">
              {wordsOfPart(seasonLabel({ from_month: row.fromMonth, until_month: row.untilMonth, shifts: row.shifts }), row.part)} {provenance(row)}
            </Typography>
            <Button size="small" variant="text" disabled={busy} onClick={() => open({ of: 'season', row })}>Correct…</Button>
            <ReasonedButton label="Remove" heading="Why?" reasons={SEASON_REMOVE_REASON_CODES} size="small" variant="text" disabled={busy}
              onRecord={(reasonCode, note) => {
                fresh();
                seasonAct.mutate({ act: 'remove', seasonId: row.id, reasonCode, ...region, ...(note ? { note } : {}) });
              }} />
          </Stack>
        ))}
      </Stack>
      {/* Not while an act is on its way: its answer closes the form, and would close a new one. */}
      <Stack direction="row" spacing={1} sx={{ mt: 0.5 }}>
        <Button size="small" variant="text" disabled={busy} onClick={() => open({ of: 'closure', row: null })}>+ Add a closure</Button>
        <Button size="small" variant="text" disabled={busy} onClick={() => open({ of: 'season', row: null })}>+ Add a season</Button>
      </Stack>
      {failed && !form && <Alert severity="error" sx={{ mt: 1 }}>Could not change it: {failed.message}</Alert>}
      {form?.of === 'closure' && (
        <ClosureForm row={form.row} busy={busy} error={failed} onClose={() => setForm(null)}
          onSave={(body) => closureAct.mutate({ ...body, ...region })} />
      )}
      {form?.of === 'season' && (
        <SeasonForm row={form.row} busy={busy} error={failed} onClose={() => setForm(null)}
          onSave={(body) => seasonAct.mutate({ ...body, ...region })} />
      )}
    </>
  );
}

type EndReason = (typeof CLOSURE_END_REASON_CODES)[number];

/**
 * One closure: in force, with its end and correction; not begun yet ("Closed
 * from March 2027 until June 2027"), which can be corrected or taken off before
 * readers see it; or over.
 */
function ClosureLine({ row, busy, onEnd, onCorrect }: {
  row: PlaceClosure; busy: boolean;
  onEnd: (reasonCode: EndReason, note?: string) => void; onCorrect: () => void;
}) {
  let words = wordsOfPart('Closed once, now over', row.part);
  if (row.inForce) words = row.part === null ? closureLabel(row) : partClosureLabel({ part: row.part, until: row.until });
  else if (row.ahead && row.from) words = wordsOfPart(closureAheadLabel(row.from, row.until), row.part);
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
