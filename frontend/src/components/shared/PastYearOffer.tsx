/**
 * The offer under a saved past year (#2653, mock V4): "Show places as they
 * were in 1980?", with Show 1980 and Not now, under the date line that saved
 * it (`LazyVisitDateLine`). Asked once per year in the tab, never for a trip
 * with no date, and never switching the lists by itself. In the list's chunk,
 * beside the trips editor's rather than in it: `LazyVisitDateLine` tells the
 * year the line saved (`noteLineOffer`), and this reads it.
 */

import { Box, Button, Typography } from '@mui/material';
import { useVisitWritePending } from '../../hooks/useVisitedExperiences';
import { answerYearOffer, showYear, useLineYear, useYearOffered } from './pastYear';

export function PastYearOffer() {
  const year = useLineYear();
  const offered = useYearOffered(year);
  return offered && year !== null ? <YearAsk year={year} /> : null;
}

/** The question itself, whose answers wait while a visit write is on its way. */
function YearAsk({ year }: { year: number }) {
  const pending = useVisitWritePending();
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.5, px: 2, pb: 0.75 }}>
      <Typography variant="body2" sx={{ flex: 1 }}>Show places as they were in {year}?</Typography>
      <Button size="small" variant="outlined" disabled={pending} onClick={() => showYear(year)}>Show {year}</Button>
      <Button size="small" color="inherit" disabled={pending} onClick={() => answerYearOffer(year)}>Not now</Button>
    </Box>
  );
}
