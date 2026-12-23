/**
 * When a place became what a kind offers it as, in the curate dialog's Dates
 * section (#3133, ADR-0273, mock panels A and B): a row for each kind the
 * place is in that reads a start of its own, Monuments & memorials or Art
 * Museums. "In Monuments & memorials · since it was built · Change…" on the
 * Genbaku Dome, "since 2015 (Curators)" on the Valentin pens. *Change…* opens
 * the one form of a dated fact (`useDatedFact`, ADR-0302) with a table of the
 * lists before and after, and its button says what it records: "Save: a
 * memorial since 1966". *Since it was built*, offered where a start is held,
 * takes it off.
 */

import { Box, Button, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import type { HeldDatedFact } from '../../api/datedFacts';
import { PROPOSED_TINT } from '../curation/FieldRows';
import { dayWords, type PickedDay } from './DayChoice';
import { periodDateWords, type PeriodDate } from './periodWords';
import { useDatedFact, type DatedFactProps } from './useDatedFact';

interface Props extends DatedFactProps {
  /** When the place's present standing began, as the section read it; null where that is not known. */
  placeBegan: PeriodDate | null;
  /** The names of the kinds the place is in, for the table of its lists; where they are not known, it names only the kind's own. */
  kindNames?: ReadonlyMap<number, string>;
}

/** When the place became what the kind offers it as; null for since it was built. */
const sinceOf = (start: HeldDatedFact | undefined): PeriodDate | null => start?.periods[0]?.from ?? null;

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
function ListsTable({ start, starts, began, placeBegan, kindNames }: {
  start: HeldDatedFact; starts: readonly HeldDatedFact[]; began: PickedDay | null;
} & Pick<Props, 'placeBegan' | 'kindNames'>) {
  const others = [...(kindNames ?? [])].filter(([kindId]) => kindId !== start.of?.kindId);
  // Another kind's list shows the place from its own start where it holds one, before and after alike.
  const otherFrom = (kindId: number) => sinceOf(starts.find((one) => one.of?.kindId === kindId)) ?? placeBegan;
  return (
    <>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        {began
          ? `A list read as of a year before ${dayWords(began)} leaves it out of ${start.of?.kindName}.`
          : `Lists of every year show it in ${start.of?.kindName} from when it was built.`}
        {othersWords(kindNames, others)}
      </Typography>
      <Table size="small" aria-label="Its lists" sx={{ mb: 1 }}>
        <TableHead>
          <TableRow><TableCell>On the list</TableCell><TableCell>Now</TableCell><TableCell>With your date</TableCell></TableRow>
        </TableHead>
        <TableBody>
          <TableRow>
            <TableCell>{start.of?.kindName}</TableCell>
            <TableCell>{fromWords(sinceOf(start) ?? placeBegan)}</TableCell>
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

export function KindStarts({ placeBegan, kindNames, ...props }: Props) {
  const edit = useDatedFact('began', props, (start, began) => (
    <ListsTable start={start} starts={edit.held} began={began} placeBegan={placeBegan} kindNames={kindNames} />
  ));
  return (
    <>
      {!edit.unread && edit.held.length > 0 && (
        <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 2, rowGap: 0.25, m: 0, mt: 0.5 }}>
          {edit.held.map((one) => {
            const since = sinceOf(one);
            return (
              <Box key={one.of?.kindId} sx={{ display: 'contents' }}>
                <Typography component="dt" variant="body2" color="text.secondary">In {one.of?.kindName}</Typography>
                <Stack component="dd" direction="row" spacing={1} alignItems="center" sx={{ m: 0 }}>
                  <Typography variant="body2">
                    {since ? `since ${periodDateWords(since)}` : 'since it was built'}{one.source ? ` (${one.source})` : ''}
                  </Typography>
                  {one.of?.canAnswer && (
                    <Button size="small" variant="text" disabled={edit.busy} onClick={() => edit.open(one, one.periods.at(0) ?? null)}>Change…</Button>
                  )}
                </Stack>
              </Box>
            );
          })}
        </Box>
      )}
      {edit.refused}
      {edit.form}
    </>
  );
}
