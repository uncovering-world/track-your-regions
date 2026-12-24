import { useState, type KeyboardEvent } from 'react';
import { Box, Button, IconButton, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useVisitWritePending } from '../../../hooks/useVisitedExperiences';
import type { TripDateBody } from '../../../api/trips';
import {
  askSentence, askYears, dayOf, earlierYear, guessedToday, guessesSentence, movedSentence, savedSentence, type OfferLine,
} from './dateOffer';
import {
  answerDate, answerGuessedDates, closeOffer, keepGuessedDates, silenceOffer, undoGuessedDates, useCurrentOffer,
  type GuessesLine,
} from './offerRuntime';
import { TripDateEditor } from './TripDateEditor';
import { quickDates } from './TripsSection';
import { PlaceTitle } from '../PlaceTitle';

const NO_DATE: TripDateBody = { year: null, month: null, day: null };
const yearOnly = (year: number): TripDateBody => ({ year, month: null, day: null });

type Choice = { label: string; act: () => void };

/**
 * What an asking line offers: the latest years, the carried one first, then
 * "Earlier…" and "I don't remember"; the question about the guessed dates,
 * which carries no year from elsewhere, adds the choice that keeps them (`keep`).
 */
function askChoices(
  line: Extract<OfferLine, { kind: 'ask' }>, now: number, answer: (date: TripDateBody) => void,
  earlier: (year: number) => void, keep: Choice | null,
): Choice[] {
  // The question about the guessed dates opens the field four years back; the tick's own at the years its place fits.
  const from = keep ? new Date(now).getFullYear() - 4 : earlierYear(line, now);
  return [
    // The question about the guessed dates asks of other places than the tick's own.
    ...askYears(keep ? { ...line, first: null, stood: undefined } : line, now).map(({ year, label }) => ({ label, act: () => answer(yearOnly(year)) })),
    { label: 'Earlier…', act: () => earlier(from) },
    { label: "I don't remember", act: () => answer(NO_DATE) },
    ...(keep ? [keep] : []),
  ];
}

/** The choice that keeps the guessed dates: "Today is right", or "That's right" once one is from before midnight. */
function keepChoice(asking: Extract<GuessesLine, { kind: 'ask' }>, now: number): Choice {
  return { label: guessedToday(asking.guesses, now) ? 'Today is right' : "That's right", act: keepGuessedDates };
}

/** What the answer to the guessed dates moved, "Moved to 2019: Museo del Prado and …", with its Undo. */
function GuessesMoved({ guesses, pending }: { guesses: Extract<GuessesLine, { kind: 'moved' }>; pending: boolean }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
      <Typography role="status" variant="body2" color="text.secondary">{movedSentence(guesses.moved, guesses.date)}</Typography>
      <Button size="small" disabled={pending} onClick={() => void undoGuessedDates()}>Undo</Button>
    </Box>
  );
}

/**
 * The line under the newest tick (#2120): the date it saved, "Visited today,
 * 12 Nov · Change", or in past travels the question, "When were you here?",
 * with the latest years as buttons. Never a dialog, and the tick never waits
 * for it. "Change" opens the quick choices in the same line, and Escape
 * closes them. Under an object's row for one of its parts, ticked in
 * its list of places, the line names the part. Every control waits while a
 * visit write is on its way.
 *
 * When the tick turned a trip into past travels, the line first asks once
 * about the places saved as today on a guess, with the same years and
 * "Today is right"; after an answer it says what moved, with an Undo, above
 * the tick's own question.
 */
export function VisitDateLine() {
  const offer = useCurrentOffer();
  const pending = useVisitWritePending();
  const [open, setOpen] = useState<{ for: unknown; what: 'choices' | 'editor'; initial?: TripDateBody } | null>(null);
  if (!offer) return null;
  const { line, guesses } = offer;
  const asking = guesses?.kind === 'ask' ? guesses : null;
  // An object's row (a place's id) under which another place was ticked.
  const first = offer.visits[0];
  const named = !asking && line.count === 1 && typeof offer.at === 'number' && offer.at > 0
    && !(first?.of === 'place' && first.id === offer.at);
  const shown = open?.for === line ? open : null;
  const now = Date.now();
  const answer = (date: TripDateBody) => {
    setOpen(null);
    if (asking) void answerGuessedDates(date);
    else answerDate(date);
  };
  const choose = (what: 'choices' | 'editor', initial?: TripDateBody) => setOpen({ for: line, what, initial });
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && shown) { e.stopPropagation(); setOpen(null); }
  };
  const thisYear = new Date(now).getFullYear();

  const pick = (date: TripDateBody | 'year' | 'pick') => {
    if (date === 'year') choose('editor', yearOnly(thisYear));
    else if (date === 'pick') choose('editor', dayOf(now));
    else answer(date);
  };
  // "Change" asks the question in the line's own place, as an unanswered line does.
  const own = line.kind === 'ask' ? line : { kind: 'ask' as const, count: line.count, first: null, seen: line.seen, stood: line.stood };
  let choices: Choice[] = [];
  if (shown?.what === 'choices') {
    choices = quickDates(new Date(now)).map(({ label, date }) => ({ label, act: () => pick(date) }));
  } else if (!shown && (asking || line.kind === 'ask')) {
    choices = askChoices(own, now, answer, year => choose('editor', yearOnly(year)), asking && keepChoice(asking, now));
  }

  const question = asking ? asking.why ?? guessesSentence(asking.guesses, now) : askSentence(own);
  const sentence = line.kind === 'saved' && !shown ? savedSentence(line, now) : question;

  return (
    <Box sx={{ px: 2, py: 0.5 }} onClick={e => e.stopPropagation()} onKeyDown={onKeyDown}>
      {named && <Typography variant="caption" color="text.secondary"><PlaceTitle name={offer.where.label} /></Typography>}
      {guesses?.kind === 'moved' && <GuessesMoved guesses={guesses} pending={pending} />}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.5 }}>
        <Typography role="status" variant="body2" sx={{ flex: 1 }}>{sentence}</Typography>
        {line.kind === 'saved' && !shown && (
          <Button size="small" disabled={pending} onClick={() => choose('choices')}>Change</Button>
        )}
        <IconButton size="small" aria-label="Close" disabled={pending} onClick={closeOffer}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </Box>
      {shown?.what === 'editor'
        ? (
          <TripDateEditor
            initial={shown.initial ?? NO_DATE} disabled={pending}
            onCancel={() => setOpen(null)} onSave={answer}
          />
        )
        : choices.length > 0 && (
          <Box role="group" aria-label={question}
            sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
            {choices.map(({ label, act }) => (
              <Button key={label} size="small" variant="outlined" disabled={pending} onClick={act}>{label}</Button>
            ))}
          </Box>
        )}
      <Button size="small" color="inherit" disabled={pending} onClick={silenceOffer}>Don't ask in this session</Button>
    </Box>
  );
}
