/**
 * The one form a curator dates a period in (#3353, ADR-0302), whatever the
 * fact: a ruin, a span not in worship, a use, a founding, a start in a kind,
 * a stay on the Danger List, the end of a standing. It says the place and what the fact means for a
 * reader, asks what it was where a period has a name, since when, until when
 * or that it still holds, and how the curator knows, and has one button that
 * says what it records:
 * "Save: in ruins from 1945 until 2005", "Save: a mosque from 786 until 1236".
 * A fact that is one day alone, a founding or a start, asks for that day, and
 * its list of days offers none, which takes the held one off: "Save: no
 * founding". One that is an end alone asks for that day, or none known, and how
 * it ended: "Save: destroyed 8 March 1966". A founding asks beside its day
 * whether it was an opening (`OpeningChoice`, #3355), "Save: opened 1902", and
 * the start of a standing asks that alone (`startOnly`): "Save: built 1889".
 * On a change it opens on the period as it is held. Rendered while it is open, so each opening starts anew.
 */

import { useState, type ReactNode } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { DATED_FACTS, datedFactReasons, type DatedFactReason } from '@tyr/shared/datedFacts';
import { couldOpen, startWord, type PlaceEnding } from '@tyr/shared/lifetime';
import type { DatedFactChangeBody, HeldDatedFact, Period } from '../../api/datedFacts';
import { recordsWords, wordsOf, type EndWords, type FactWords, type SpanWords, type StartWords, type TypedPeriod } from './datedFactWords';
import { chosenDay, DayChoice, typedOf, type DayPick, type PickedDay } from './DayChoice';
import { EndingChoice } from './EndingChoice';
import { OpeningChoice } from './OpeningChoice';
import { periodDateWords } from './periodWords';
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
  /** Whether the form asks only what the start of a standing was, its day and its end left as they are held. */
  startOnly?: boolean;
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

/** The words by which days the fact takes: one of the three, the others null. */
function byDays(words: FactWords): { span: SpanWords | null; start: StartWords | null; end: EndWords | null } {
  const none = { span: null, start: null, end: null };
  if ('none' in words) return { ...none, start: words };
  return 'ended' in words ? { ...none, end: words } : { ...none, span: words };
}

/** What the form asks the reason under: how the curator knows, or, of an end, why it is one or why it is another than the source's. */
function whyLabel(isEnd: boolean, changing: boolean): string {
  if (!isEnd) return 'How do you know?';
  return changing ? 'Why does it differ from the source?' : 'Why?';
}

/**
 * Whether the form asks beside the day if it was an opening: on a founding,
 * of a day typed, else of the held one, where a place could open then
 * (`couldOpen`).
 */
function asksOpening(fact: HeldDatedFact['fact'], held: Period['from'], day: PickedDay | null | undefined): boolean {
  const { days, opens } = DATED_FACTS[fact];
  if (days !== 'start' || !opens || day === null) return false;
  if (day && (!held?.span || day.year !== held.year || day.month !== null)) return couldOpen({ year: day.year, span: null });
  return !held || couldOpen(held);
}

/** What every form is drawn in: its title, the place, its fields, why the last save was refused, and its one button. */
function FormFrame({ title, name, error, label, onSave, onClose, children }: Pick<Props, 'name' | 'error' | 'onClose'> & {
  title: string; label: string; onSave: (() => void) | null; children: ReactNode;
}) {
  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ mb: 1 }}>{name}</Typography>
        {children}
        {error && <Alert severity="error" sx={{ mt: 2 }}>Could not save it: {error.message}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={!onSave} onClick={() => onSave?.()}>{label}</Button>
      </DialogActions>
    </Dialog>
  );
}

const KEPT = 'Later runs keep what you set here.';

/**
 * Whether the place was built or opened on the day its standing starts, a
 * later period's start rebuilt or reopened (#3355). It sends the period's end
 * as it is held, and has nothing to save until the word is another.
 */
function StartForm({ held, name, editing, busy, error, onSave, onClose }: Props) {
  const { from = null, ended = false, until = null, ending = null } = editing ?? {};
  const [opening, setOpening] = useState(from?.opening ?? false);
  const [why, setWhy] = useState<PickedReason<DatedFactReason> | null>(null);
  const again = editing !== null && held.periods.indexOf(editing) > 0;
  const day = from ? periodDateWords(from) : '';
  const said: SaidPeriod | null = opening === (from?.opening ?? false) ? null
    : { ended, until: until && { year: until.year, month: until.month, day: until.day }, ending, opening };
  return (
    <FormFrame
      title="Change the start" name={name} error={error} onClose={onClose}
      label={saveLabel(said && `${startWord('place', { opening }, again).toLowerCase()} ${day}`)}
      onSave={busy || !said || !why ? null : () => onSave(said, why)}
    >
      <Stack spacing={2} sx={{ mt: 1 }}>
        <Typography variant="body2">{day}</Typography>
        <OpeningChoice of="place" again={again} value={opening} onChange={setOpening} />
        <ReasonPick
          label={whyLabel(false, true)} value={why} onChange={setWhy} disabled={busy}
          reasons={datedFactReasons(held.fact, 'change', ended, ended)}
        />
        <Typography variant="caption" color="text.secondary">{KEPT}</Typography>
      </Stack>
    </FormFrame>
  );
}

export function PeriodDialog(props: Props) {
  return props.startOnly ? <StartForm {...props} /> : <DaysForm {...props} />;
}

/** The form of a period's days, by which of them the fact takes. */
function DaysForm({ held, name, editing, busy, error, effect, onSave, onClose }: Props) {
  const { fact, choices } = held;
  const words = wordsOf(held);
  const { span, start, end } = byDays(words);
  const { named, endsUnknown } = DATED_FACTS[fact];
  // The period whose days the form opens on: of an end alone, only one that has ended.
  const dated = end && !editing?.ended ? null : editing;
  const heldDay = (end ? dated?.until : dated?.from) ?? null;
  const [what, setWhat] = useState(editing?.what ?? '');
  const [dayPick, setDayPick] = useState<DayPick>(dated && !heldDay ? 'unknown' : 'other');
  const [dayTyped, setDayTyped] = useState(typedOf(heldDay));
  const [ending, setEnding] = useState<PlaceEnding | ''>(end?.endings.find((one) => one === dated?.ending) ?? '');
  const [untilPick, setUntilPick] = useState(untilOpened(editing, !span || span.addsStill, endsUnknown));
  const [untilTyped, setUntilTyped] = useState(typedOf(editing?.until ?? null));
  const [opening, setOpening] = useState(editing?.from?.opening ?? false);
  const [why, setWhy] = useState<PickedReason<DatedFactReason> | null>(null);

  const day = chosenDay(dayPick, null, dayTyped);
  const period: TypedPeriod = {
    what,
    from: day,
    ended: untilPick !== 'still',
    until: untilPick === 'other' ? chosenDay('other', null, untilTyped) : null,
  };
  const { ended, until } = period;
  const asksWord = asksOpening(fact, editing?.from ?? null, day);
  const saidOf = (): SaidPeriod | null => {
    if (day === undefined || until === undefined || (named && !what)) return null;
    if (end) return { ended: true, until: day, ending: ending || null };
    return { from: day, ended, until, ...(named ? { what } : {}), ...(asksWord ? { opening } : {}) };
  };
  const said = saidOf();
  // A start has no day not known: none takes it off.
  const takenOff = start !== null && day === null;
  const changes = takenOff ? 'remove' : 'change';
  const pickDay = (pick: DayPick) => {
    setDayPick(pick);
    // Taking a day off asks other reasons than dating it.
    if (start) setWhy(null);
  };

  return (
    <FormFrame
      title={dated ? words.changeTitle : words.addTitle} name={name} error={error} onClose={onClose}
      label={saveLabel(said && recordsWords(words, said))} onSave={busy || !said || !why ? null : () => onSave(takenOff ? null : said, why)}
    >
      {span && <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>{span.meaning(period, editing !== null)}</Typography>}
      {day !== undefined && effect?.(day)}
      <Stack spacing={2} sx={{ mt: span ? 0 : 1 }}>
        {named && (
          <TextField select size="small" label="What it was" value={what} sx={{ maxWidth: 320 }} onChange={(e) => setWhat(e.target.value)}>
            {namesOffered(choices, editing?.what).map((choice) => <MenuItem key={choice.value} value={choice.value}>{choice.label}</MenuItem>)}
          </TextField>
        )}
        <DayChoice
          label={asksWord ? startWord('founding', { opening }) : words.since} offer={null} pick={dayPick} onPick={pickDay} typed={dayTyped} onType={setDayTyped} withEra
          {...daysOffered(start, editing !== null)}
        />
        {asksWord && <OpeningChoice of="founding" again={false} value={opening} onChange={setOpening} />}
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
        {end && <EndingChoice<PlaceEnding> value={ending} onChange={setEnding} choices={end.endings} />}
        <ReasonPick
          label={whyLabel(end !== null, dated !== null)} value={why} onChange={setWhy} disabled={busy} words={words.reasons}
          reasons={datedFactReasons(fact, editing ? changes : 'add', editing?.ended, end ? true : editing?.ended)}
        />
        {start && <Typography variant="caption" color="text.secondary">{KEPT}</Typography>}
        {end && <Typography variant="caption" color="text.secondary">Your date stays. A later run that reads otherwise asks you first.</Typography>}
      </Stack>
    </FormFrame>
  );
}
