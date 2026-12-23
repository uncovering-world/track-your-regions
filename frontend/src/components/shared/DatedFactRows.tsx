/**
 * One dated fact of a place in the curate dialog's Dates section (#3353,
 * ADR-0302): "In ruins · since 22 Nov 1943 (Curators) · Change… · Remove" and
 * "It stood in ruins…", which opens the form (`PeriodDialog`). Its ruins
 * (#3135, ADR-0267), a place of worship's spans not in worship (#3254,
 * ADR-0274) and its uses (#3133) are rows of the same kind, each in its own
 * words (`DATED_FACT_WORDS`), and so are a World Heritage Site's stays on the
 * Danger List (#2648), each naming whose word it is. The read says whether a
 * period may be added here; a period held is always listed.
 */

import { Box, Button, Stack, Typography } from '@mui/material';
import { DATED_FACTS, datedFactReasons } from '@tyr/shared/datedFacts';
import { keyOfUse } from '@tyr/shared/lifetime';
import type { HeldDatedFact, Period } from '../../api/datedFacts';
import { ReasonedButton } from './ReasonPick';
import { wordsOf, type SpanFact, type SpanWords } from './datedFactWords';
import { periodDays } from './stayWords';
import { useDatedFact, type DatedFactProps } from './useDatedFact';

/** Whose word a row is, in brackets: the period's own source where each is stated apart, else the list's. */
function sourceOf(held: HeldDatedFact, period: Period): string {
  const source = period.source ?? held.source;
  return source ? ` (${source})` : '';
}

export function DatedFactRows({ fact, ...props }: DatedFactProps & { fact: SpanFact }) {
  const edit = useDatedFact(fact, props);
  const held = edit.unread ? undefined : edit.held.at(0);
  const words = held && (wordsOf(held) as SpanWords);
  // A fact of a kind is corrected by whoever answers for the kind's source; the read lists it for the others.
  const answers = held?.of?.canAnswer ?? true;
  // A period with a name is dated by its own, though no kind of the place offers it now; one with none needs a name to pick.
  const nameable = (period: Period) => !DATED_FACTS[fact].named || !!held?.choices.length || !!period.what;

  return (
    <>
      {held && words && (held.periods.length > 0 || words.nothing) && (
        <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 2, rowGap: 0.25, m: 0, mt: 0.5, alignItems: 'baseline' }}>
          {held.periods.length === 0 && (
            <>
              <Typography component="dt" variant="body2" color="text.secondary">{words.row()}</Typography>
              <Typography component="dd" variant="body2" sx={{ m: 0 }}>{words.nothing}</Typography>
            </>
          )}
          {/* Two spans of days not known are alike in every word, so the row's place tells them apart. */}
          {held.periods.map((period, row) => (
            <Box key={`${row}:${keyOfUse(period)}`} sx={{ display: 'contents' }}>
              <Typography component="dt" variant="body2" color="text.secondary">{words.row(period.what)}</Typography>
              <Stack component="dd" direction="row" spacing={1} alignItems="baseline" sx={{ m: 0 }} flexWrap="wrap" useFlexGap>
                <Typography variant="body2">
                  {periodDays(period.from, period.ended, period.until)}{sourceOf(held, period)}
                </Typography>
                {/* The two answers go to the next line together where the source's name leaves them no room. */}
                {answers && (
                  <Stack direction="row" spacing={1} sx={{ ml: -0.625 }}>
                    <Button size="small" variant="text" disabled={edit.busy || !nameable(period)} onClick={() => edit.open(held, period)}>Change…</Button>
                    <ReasonedButton
                      label="Remove" heading={words.removeHeading} reasons={datedFactReasons(fact, 'remove')} size="small" variant="text"
                      words={words.reasons} disabled={edit.busy}
                      onRecord={(reasonCode, note) => edit.save(held, period, null, { reasonCode, note })}
                    />
                  </Stack>
                )}
              </Stack>
            </Box>
          ))}
        </Box>
      )}
      {edit.refused}
      {held?.addable && words && answers && (
        <Button size="small" variant="text" onClick={() => edit.open(held, null)} disabled={edit.busy} sx={{ mt: 0.5 }}>{words.link}</Button>
      )}
      {edit.form}
    </>
  );
}
