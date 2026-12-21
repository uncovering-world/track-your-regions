/**
 * When a place became what a kind offers it as, in the curate dialog's Dates
 * section (#3133, ADR-0273, mock panels A and B): a row for each kind the
 * place is in that reads a start of its own, Monuments & memorials or Art
 * Museums. "In Monuments & memorials · since it was built · Change…" on the
 * Genbaku Dome, "since 2015 (Curators)" on the Valentin pens. *Change…* opens
 * a form with the year, a table of the lists before and after, how the
 * curator knows, and one button that says what it records: "Save: a memorial
 * since 1966". *Since it was built*, offered where a start is held, takes it
 * off, in the words of the held-period card's no.
 *
 * The answer goes through the standing's own endpoint (`setExperienceStanding`,
 * `answer: 'began'`) and is kept as the curator's.
 */

import { useState } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography,
} from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { KIND_START_REMOVE_REASON_CODES, KIND_START_SET_REASON_CODES } from '@tyr/shared/curationLog';
import { setExperienceStanding, type PlaceStanding } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import { roleWords } from '../../utils/experienceTypes';
import { PROPOSED_TINT } from '../curation/FieldRows';
import { chosenDay, DayChoice, dayWords, NOTHING_TYPED, type DayPick, type PickedDay } from './DayChoice';
import { ReasonPick, saveLabel, type PickedReason } from './ReasonPick';
import { periodDateWords, type PeriodDate } from './periodWords';

type Start = PlaceStanding['starts'][number];
type Reason = (typeof KIND_START_SET_REASON_CODES)[number] | (typeof KIND_START_REMOVE_REASON_CODES)[number];

interface Props {
  experienceId: number;
  name: string;
  standing: PlaceStanding;
  /** The names of the kinds the place is in, for the table of its lists; where they are not known, it names only the kind's own. */
  kindNames?: ReadonlyMap<number, string>;
  regionId?: number | null;
  onAnswered: () => void;
}

/** A start as its row and its button say it: "since 2015", or "since it was built". */
function sinceWords(since: PeriodDate | PickedDay | null): string {
  if (!since) return 'since it was built';
  return `since ${'span' in since ? periodDateWords(since) : dayWords(since)}`;
}

/** The year a list shows the place from: the place's beginning, or a kind's own start. */
const fromWords = (date: PickedDay | PeriodDate | null | undefined): string => {
  if (!date) return 'from a date not known';
  return `from ${'span' in date ? periodDateWords(date) : dayWords(date)}`;
};

/** What the form says of the place's other lists: that they stay, that there are none, or nothing where they are not known. */
function othersWords(kindNames: ReadonlyMap<number, string> | undefined, others: readonly unknown[]): string {
  if (!kindNames) return '';
  return others.length > 0 ? ' Its other lists stay as they are.' : ' It is on no other list.';
}

/**
 * The form's words once a day is chosen: what a list leaves out, and which
 * lists stay. A start falls in the place's present standing, so a list shows
 * the place from that standing's beginning: the Cathedral of Christ the
 * Saviour from 2000, not 1883.
 */
function ListsTable({ start, began, standing, kindNames }: {
  start: Start; began: PickedDay | null; standing: PlaceStanding; kindNames: ReadonlyMap<number, string> | undefined;
}) {
  const placeBegan = standing.periods.at(-1)?.from ?? null;
  const others = [...(kindNames ?? [])].filter(([kindId]) => kindId !== start.kindId);
  // Another kind's list shows the place from its own start where it holds one, before and after alike.
  const otherFrom = (kindId: number) => standing.starts.find((one) => one.kindId === kindId)?.since ?? placeBegan;
  return (
    <>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        {began
          ? `A list read as of a year before ${dayWords(began)} leaves it out of ${start.kindName}.`
          : `Lists of every year show it in ${start.kindName} from when it was built.`}
        {othersWords(kindNames, others)}
      </Typography>
      <Table size="small" aria-label="Its lists" sx={{ mb: 1 }}>
        <TableHead>
          <TableRow><TableCell>On the list</TableCell><TableCell>Now</TableCell><TableCell>With your date</TableCell></TableRow>
        </TableHead>
        <TableBody>
          <TableRow>
            <TableCell>{start.kindName}</TableCell>
            <TableCell>{fromWords(start.since ?? placeBegan)}</TableCell>
            <TableCell sx={{ bgcolor: PROPOSED_TINT, fontWeight: 500 }}>{fromWords(began ?? placeBegan)}</TableCell>
          </TableRow>
          {others.map(([kindId, kindName]) => (
            <TableRow key={kindId}>
              <TableCell>{kindName}</TableCell>
              <TableCell>{fromWords(otherFrom(kindId))}</TableCell>
              <TableCell>{fromWords(otherFrom(kindId))}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}

export function KindStarts({ experienceId, name, standing, kindNames, regionId, onAnswered }: Props) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<Start | null>(null);
  const [pick, setPick] = useState<DayPick>('other');
  const [typed, setTyped] = useState(NOTHING_TYPED);
  const [why, setWhy] = useState<PickedReason<Reason> | null>(null);
  const answer = useMutation({
    mutationFn: (body: Parameters<typeof setExperienceStanding>[1]) => setExperienceStanding(experienceId, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.curation.placeStanding(experienceId) }),
  });

  const began = chosenDay(pick, null, typed);
  const start = (one: Start) => {
    setPick('other');
    setTyped(one.since ? {
      year: String(Math.abs(one.since.year)), month: one.since.month ? String(one.since.month) : '', day: one.since.day ? String(one.since.day) : '',
      era: one.since.year < 0 ? 'BC' : 'AD',
    } : NOTHING_TYPED);
    setWhy(null);
    answer.reset();
    setOpen(one);
  };
  const role = open ? roleWords(open.kindId, open.kindName, open.type) : '';
  const save = () => open && why && began !== undefined && answer.mutate({
    answer: 'began', kindId: open.kindId, began, reasonCode: why.reasonCode, ...(why.note ? { note: why.note } : {}),
    ...(regionId ? { regionId } : {}),
    expected: { gone: standing.gone, began: open.since && { year: open.since.year, month: open.since.month, day: open.since.day, span: open.since.span, circa: open.since.circa } },
  }, {
    // Only this save closes its form: one sent from a form the curator has since left does not close the next.
    onSuccess: () => { setOpen(null); onAnswered(); },
  });

  return (
    <>
      {standing.starts.length > 0 && (
        <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 2, rowGap: 0.25, m: 0, mt: 0.5 }}>
          {standing.starts.map((one) => (
            <Box key={one.kindId} sx={{ display: 'contents' }}>
              <Typography component="dt" variant="body2" color="text.secondary">In {one.kindName}</Typography>
              <Stack component="dd" direction="row" spacing={1} alignItems="center" sx={{ m: 0 }}>
                <Typography variant="body2">{sinceWords(one.since)}{one.source ? ` (${one.source})` : ''}</Typography>
                {one.canAnswer && <Button size="small" variant="text" onClick={() => start(one)}>Change…</Button>}
              </Stack>
            </Box>
          ))}
        </Box>
      )}
      <Dialog open={open !== null} onClose={() => setOpen(null)} maxWidth="sm" fullWidth>
        <DialogTitle>{open?.since ? `Change when it became ${role}` : `When it became ${role}`}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 1 }}>{name}</Typography>
          {open && began !== undefined && <ListsTable start={open} began={began} standing={standing} kindNames={kindNames} />}
          <Stack spacing={2} sx={{ mt: 1 }}>
            <DayChoice
              label={`${role.charAt(0).toUpperCase()}${role.slice(1)} since`} offer={null} pick={pick} onPick={(next) => { setPick(next); setWhy(null); }} typed={typed} onType={setTyped} withEra
              listed={!!open?.since} unknownLabel={open?.since ? 'Since it was built' : null}
            />
            <ReasonPick
              label="How do you know?" reasons={began === null ? KIND_START_REMOVE_REASON_CODES : KIND_START_SET_REASON_CODES}
              value={why} onChange={setWhy} disabled={answer.isPending}
            />
            <Typography variant="caption" color="text.secondary">Later runs keep what you set here.</Typography>
            {answer.isError && <Alert severity="error">Could not save it: {(answer.error as Error).message}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(null)}>Cancel</Button>
          <Button variant="contained" disabled={answer.isPending || began === undefined || !why} onClick={save}>
            {saveLabel(began === undefined ? null : `${role} ${sinceWords(began)}`)}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
