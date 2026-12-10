/**
 * The AI spending limits on the AI Settings page (#2930): today's and this
 * month's spend beside the limit each is held to, and the two limits, which an
 * admin sets or clears here.
 *
 * Once a period's spend reaches its limit the backend refuses every new OpenAI,
 * Claude and Jev call until the period ends or the limit is raised; an empty
 * limit is none, which is where a deployment starts. The spend shown is the one
 * the limit is held to (`limitedSpend`, #2955): the dashboard's below it, with
 * Jev's suggestions added, which the dashboard does not count.
 */

import { useState } from 'react';
import {
  Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Table, TableBody, TableCell, TableHead, TableRow,
  TextField, Typography,
} from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getAIUsage, updateSpendingLimits, type AISpendingLimits } from '../../api/admin/ai';
import { queryKeys } from '../../api/queryKeys';
import { HelpHint } from '../curation/HelpHint';
import { formatCost } from './aiCost';
import { SPENDING_LIMIT_MAX_USD } from '@tyr/shared/spendingLimits';

type Period = keyof AISpendingLimits;

/** The ceiling as the field's hint words it: "$1,000,000". */
const MAX_WORDS = '$' + SPENDING_LIMIT_MAX_USD.toLocaleString('en-US');

// A limit of $0 is reached by every period's first call, so a new period
// lifts nothing: it says so rather than promising tomorrow.
const PERIODS: ReadonlyArray<{ period: Period; label: string; field: string; reached: string; zero: string }> = [
  {
    period: 'day', label: 'Today', field: 'Today’s limit in US dollars',
    reached: 'Today’s limit is reached. New AI calls are refused until tomorrow or until it is raised.',
    zero: 'Today’s limit is $0. Every new AI call is refused until it is raised.',
  },
  {
    period: 'month', label: 'This month', field: 'This month’s limit in US dollars',
    reached: 'This month’s limit is reached. New AI calls are refused until next month or until it is raised.',
    zero: 'This month’s limit is $0. Every new AI call is refused until it is raised.',
  },
];

/**
 * An amount in US dollars written the way the card writes one: digits, or
 * digits grouped in thousands by commas, then at most a decimal point and
 * cents. A comma is never a decimal point, so `1,000` reads as a thousand
 * dollars and `2,50` as no amount.
 */
const AMOUNT = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;

/**
 * A limit as typed: an amount, null where the field is empty, or undefined
 * where it holds no amount the backend takes. The field is text, not a number
 * input, since a browser reports a number input it cannot read (`$50`) as
 * empty, which would read as no limit.
 */
function limitTyped(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  if (!AMOUNT.test(trimmed)) return undefined;
  const usd = Number(trimmed.replaceAll(',', ''));
  return usd <= SPENDING_LIMIT_MAX_USD ? usd : undefined;
}

/** A stored limit as the field shows it, in plain digits even where it is tiny: 0.0000001, never 1e-7. */
function amountText(usd: number | null): string {
  return usd === null ? '' : usd.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 });
}

export function AISpendingLimitsCard() {
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: queryKeys.ai.usage, queryFn: getAIUsage });
  // What the admin has typed and not saved yet, by period; a period not typed in shows the saved limit.
  const [draft, setDraft] = useState<Partial<Record<Period, string>>>({});
  const save = useMutation({
    mutationFn: updateSpendingLimits,
    onSuccess: (limits) => {
      // The saved limits show at once; the refetch then brings the spend.
      queryClient.setQueryData<typeof data>(queryKeys.ai.usage, old => old && { ...old, spendingLimits: limits });
      setDraft({});
      queryClient.invalidateQueries({ queryKey: queryKeys.ai.usage });
    },
    // A failed answer can follow a write that landed: the stored limits are
    // read again, and what was typed stays for another try.
    onError: () => { void queryClient.invalidateQueries({ queryKey: queryKeys.ai.usage }); },
  });
  if (!data) return null;

  const saved = data.spendingLimits;
  const spent: Record<Period, number> = { day: data.limitedSpend.today, month: data.limitedSpend.thisMonth };
  const textOf = (period: Period) => draft[period] ?? amountText(saved[period]);
  // A limit not typed in is sent back as it is stored, never re-read from its text.
  const typedOf = (period: Period) => (draft[period] === undefined ? saved[period] : limitTyped(draft[period]));
  const typed = { day: typedOf('day'), month: typedOf('month') };
  const edited = Object.keys(draft).length > 0;
  const readable = typed.day !== undefined && typed.month !== undefined;
  const reached = PERIODS.filter(({ period }) => saved[period] !== null && spent[period] >= saved[period]!);

  return (
    <Card sx={{ mb: 3 }}>
      <CardContent>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <Typography variant="h6">Spending limits</Typography>
          <HelpHint icon="info" label="what the limits count" text="They count the OpenAI and Claude calls and Jev’s suggestions." />
        </Box>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          A new AI call is refused once today’s or this month’s spend reaches its limit. An empty limit is no limit.
        </Typography>

        {reached.map(({ period, reached: words, zero }) => (
          <Alert key={period} severity="warning" sx={{ mb: 2 }}>{saved[period] === 0 ? zero : words}</Alert>
        ))}

        <Table size="small" sx={{ maxWidth: 560 }}>
          <TableHead>
            <TableRow>
              <TableCell />
              <TableCell align="right">Spent</TableCell>
              <TableCell>Limit in US dollars</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {PERIODS.map(({ period, label, field }) => (
              <TableRow key={period}>
                <TableCell>{label}</TableCell>
                <TableCell align="right">{formatCost(spent[period])}</TableCell>
                <TableCell>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <TextField
                      size="small"
                      placeholder="No limit"
                      value={textOf(period)}
                      onChange={event => setDraft(d => ({ ...d, [period]: event.target.value }))}
                      error={typed[period] === undefined}
                      helperText={typed[period] === undefined ? `Enter an amount up to ${MAX_WORDS}, or leave it empty.` : undefined}
                      disabled={save.isPending}
                      slotProps={{ htmlInput: { 'aria-label': field, inputMode: 'decimal' } }}
                      sx={{ width: 140 }}
                    />
                    {reached.some(r => r.period === period) && <Chip size="small" color="warning" label="Reached" />}
                  </Box>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mt: 2 }}>
          <Button
            variant="outlined"
            size="small"
            disabled={!edited || !readable || save.isPending}
            startIcon={save.isPending ? <CircularProgress size={14} /> : undefined}
            onClick={() => {
              if (typed.day !== undefined && typed.month !== undefined) save.mutate({ day: typed.day, month: typed.month });
            }}
          >
            Save limits
          </Button>
          {save.isSuccess && !edited && <Typography variant="body2" color="text.secondary">Saved.</Typography>}
        </Box>
        {save.isError && (
          <Alert severity="error" sx={{ mt: 2 }}>The save was not confirmed, so the limits may or may not have changed. Try again.</Alert>
        )}
      </CardContent>
    </Card>
  );
}
