/**
 * The one form a curator dates a period in (#3353, ADR-0302), whatever the
 * fact: a ruin, a span not in worship, a use, a founding, a start in a kind.
 * It says the place and what the fact means for a reader, asks what it was
 * where a period has a name, since when, until when or that it still holds,
 * and how the curator knows, and has one button that says what it records:
 * "Save: in ruins from 1945 until 2005", "Save: a mosque from 786 until 1236".
 * A fact that is one day alone, a founding or a start, asks for that day, and
 * its list of days offers none, which takes the held one off: "Save: no
 * founding". On a change it opens on the period as it is held. Rendered while
 * it is open, so each opening starts anew.
 */

import { useState, type ReactNode } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { DATED_FACTS, datedFactReasons, type DatedFactReason } from '@tyr/shared/datedFacts';
import type { DatedFactChangeBody, HeldDatedFact, Period } from '../../api/datedFacts';
import { recordsWords, wordsOf, type StartWords, type TypedPeriod } from './datedFactWords';
import { chosenDay, DayChoice, typedOf, type DayPick, type PickedDay } from './DayChoice';
import { ReasonPick, saveLabel, type PickedReason } from './ReasonPick';

/** How a period's end is given: a day, none since it still holds, or ended on a day not known. */
type UntilPick = 'other' | 'still' | 'ended';

/** The period as the form sends it. */
export type SaidPeriod = Extract<DatedFactChangeBody, { act: 'add' }>['period'];

interface Props {
  held: HeldDatedFact;
  /** The place's name. */
  name: string;
  /** The period the form changes; null while it adds one. */
  editing: Period | null;
  busy: boolean;
  /** Why the last save was refused, where it was. */
  error: Error | null;
  /** What the day chosen changes, where the fact shows it: a start's table of the place's lists. */
  effect?: (from: PickedDay | null) => ReactNode;
  /** Record the period, or none, which takes the one the form changes off. */
  onSave: (period: SaidPeriod | null, why: PickedReason<DatedFactReason>) => void;
  onClose: () => void;
}

/** What a period may be named: the types of the place's kinds, and the held one's own name though no kind of the place offers it now. */
function namesOffered(choices: HeldDatedFact['choices'], own: string | undefined): HeldDatedFact['choices'] {
  if (!own || choices.some((choice) => choice.value === own)) return choices;
  return [...choices, { value: own, label: own.charAt(0).toUpperCase() + own.slice(1) }];
}

/** How the end of a period reads as the form opens on it, or on a new one, which `addsStill` or not. */
function untilOpened(editing: Period | null, addsStill: boolean, endsUnknown: boolean): UntilPick {
  if (!editing) return addsStill ? 'still' : 'other';
  if (editing.until) return 'other';
  return editing.ended && endsUnknown ? 'ended' : 'still';
}

/** What the list of days offers on a fact of one day: none, only where one is held to take off. */
const daysOffered = (start: StartWords | null, changing: boolean) =>
  (start ? { listed: changing || start.listedOnAdd, unknownLabel: changing ? start.none : null } : {});

export function PeriodDialog({ held, name, editing, busy, error, effect, onSave, onClose }: Props) {
  const { fact, choices } = held;
  const words = wordsOf(held);
  const [span, start] = 'none' in words ? [null, words] : [words, null];
  const { named, endsUnknown } = DATED_FACTS[fact];
  const [what, setWhat] = useState(editing?.what ?? '');
  const [fromPick, setFromPick] = useState<DayPick>(editing && !editing.from ? 'unknown' : 'other');
  const [fromTyped, setFromTyped] = useState(typedOf(editing?.from ?? null));
  const [untilPick, setUntilPick] = useState(untilOpened(editing, !span || span.addsStill, endsUnknown));
  const [untilTyped, setUntilTyped] = useState(typedOf(editing?.until ?? null));
  const [why, setWhy] = useState<PickedReason<DatedFactReason> | null>(null);

  const period: TypedPeriod = {
    what,
    from: chosenDay(fromPick, null, fromTyped),
    ended: untilPick !== 'still',
    until: untilPick === 'other' ? chosenDay('other', null, untilTyped) : null,
  };
  const { from, ended, until } = period;
  const said: SaidPeriod | null = from === undefined || until === undefined || (named && !what)
    ? null : { from, ended, until, ...(named ? { what } : {}) };
  // A fact of one day has no day not known: none takes it off.
  const takenOff = start !== null && from === null;
  const changes = takenOff ? 'remove' : 'change';
  const pickFrom = (pick: DayPick) => {
    setFromPick(pick);
    // Taking a day off asks other reasons than dating it.
    if (start) setWhy(null);
  };

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{editing ? words.changeTitle : words.addTitle}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ mb: 1 }}>{name}</Typography>
        {span && <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{span.meaning(period, editing !== null)}</Typography>}
        {from !== undefined && effect?.(from)}
        <Stack spacing={2} sx={{ mt: start ? 1 : 0 }}>
          {named && (
            <TextField select size="small" label="What it was" value={what} sx={{ maxWidth: 320 }} onChange={(e) => setWhat(e.target.value)}>
              {namesOffered(choices, editing?.what).map((choice) => <MenuItem key={choice.value} value={choice.value}>{choice.label}</MenuItem>)}
            </TextField>
          )}
          <DayChoice
            label={words.since} offer={null} pick={fromPick} onPick={pickFrom} typed={fromTyped} onType={setFromTyped} withEra
            {...daysOffered(start, editing !== null)}
          />
          {span && (
            <Stack spacing={1}>
              <TextField
                select size="small" label={span.until} value={untilPick} sx={{ maxWidth: 320 }}
                onChange={(e) => setUntilPick(e.target.value as UntilPick)}
              >
                <MenuItem value="other">Another date…</MenuItem>
                <MenuItem value="still">{span.still}</MenuItem>
                {endsUnknown && <MenuItem value="ended">Ended, date not known</MenuItem>}
              </TextField>
              {untilPick === 'other' && (
                <DayChoice label={span.until} offer={null} pick="other" onPick={() => {}} typed={untilTyped} onType={setUntilTyped} withEra listed={false} />
              )}
            </Stack>
          )}
          <ReasonPick
            label="How do you know?" reasons={datedFactReasons(fact, editing ? changes : 'add')} value={why} onChange={setWhy} disabled={busy}
          />
          {start && <Typography variant="caption" color="text.secondary">Later runs keep what you set here.</Typography>}
          {error && <Alert severity="error">Could not save it: {error.message}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={busy || !said || !why} onClick={() => said && why && onSave(takenOff ? null : said, why)}>
          {saveLabel(said && recordsWords(words, said))}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
