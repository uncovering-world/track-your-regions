/**
 * One dated fact of a place in the curate dialog's Dates section (#3353,
 * ADR-0302): "In ruins · since 22 Nov 1943 (Curators) · Change… · Remove" and
 * "It stood in ruins…", which opens the form (`PeriodDialog`). Its ruins
 * (#3135, ADR-0267), a place of worship's spans not in worship (#3254,
 * ADR-0274) and its uses (#3133) are rows of the same kind, each in its own
 * words (`DATED_FACT_WORDS`). The read says whether a period may be added
 * here; a period held is always listed.
 */

import { Box, Button, Stack, Typography } from '@mui/material';
import { DATED_FACTS, datedFactReasons } from '@tyr/shared/datedFacts';
import { keyOfUse } from '@tyr/shared/lifetime';
import type { Period } from '../../api/datedFacts';
import { ReasonedButton } from './ReasonPick';
import { DATED_FACT_WORDS, type SpanFact } from './datedFactWords';
import { periodDays } from './stayWords';
import { useDatedFact, type DatedFactProps } from './useDatedFact';

export function DatedFactRows({ fact, ...props }: DatedFactProps & { fact: SpanFact }) {
  const words = DATED_FACT_WORDS[fact];
  const edit = useDatedFact(fact, props);
  const held = edit.unread ? undefined : edit.held.at(0);
  // A period with a name is dated by its own, though no kind of the place offers it now; one with none needs a name to pick.
  const nameable = (period: Period) => !DATED_FACTS[fact].named || !!held?.choices.length || !!period.what;

  return (
    <>
      {held && held.periods.length > 0 && (
        <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 2, rowGap: 0.25, m: 0, mt: 0.5 }}>
          {/* Two spans of days not known are alike in every word, so the row's place tells them apart. */}
          {held.periods.map((period, row) => (
            <Box key={`${row}:${keyOfUse(period)}`} sx={{ display: 'contents' }}>
              <Typography component="dt" variant="body2" color="text.secondary">{words.row(period.what)}</Typography>
              <Stack component="dd" direction="row" spacing={1} alignItems="center" sx={{ m: 0 }} flexWrap="wrap" useFlexGap>
                <Typography variant="body2">
                  {periodDays(period.from, period.ended, period.until)}{held.source ? ` (${held.source})` : ''}
                </Typography>
                <Button size="small" variant="text" disabled={edit.busy || !nameable(period)} onClick={() => edit.open(held, period)}>Change…</Button>
                <ReasonedButton
                  label="Remove" heading={words.removeHeading} reasons={datedFactReasons(fact, 'remove')} size="small" variant="text"
                  disabled={edit.busy}
                  onRecord={(reasonCode, note) => edit.save(held, period, null, { reasonCode, note })}
                />
              </Stack>
            </Box>
          ))}
        </Box>
      )}
      {edit.refused}
      {held?.addable && (
        <Button size="small" variant="text" onClick={() => edit.open(held, null)} disabled={edit.busy} sx={{ mt: 0.5 }}>{words.link}</Button>
      )}
      {edit.form}
    </>
  );
}
