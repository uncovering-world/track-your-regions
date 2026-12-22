/**
 * A run's question about a place Jev reads as gone (#3085): it stood, and was
 * taken down, demolished or destroyed, while its sources give it no end, so
 * readers still see it standing. The Statue of Francisco Franco in Melilla,
 * removed in 2021, is one. A gone place stays in the catalogue with its dates
 * (ADR-0217 decision 5, ADR-0228), so the card asks when it went, not whether
 * to refuse it.
 *
 * The question is the held-period card's *Is X gone?* (`HeldPeriodCard`), the
 * one an arrival gone without a dated end takes (#2694): *Yes, gone* opens the
 * day it went (`DayChoice`, with the era: the Column of Justinian fell long
 * before 1900) and how it ended, *No, still there* keeps it as it stands, each
 * answer gives why from a pop-up list, and one button records it and says
 * what: *Save: gone since 2021*. The place's question, not one kind's: a place
 * two kinds offer is asked once.
 */

import { useState } from 'react';
import { Stack, TextField, Typography } from '@mui/material';
import { GONE_REASON_CODES, STANDS_REASON_CODES } from '@tyr/shared/curationLog';

import { answerVisitQuestion, type VisitQuestionAnswerBody } from '../../api/curation';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { AnswerChoice, answerNote, ReasonPick, saveLabel, type PickedReason } from '../shared/ReasonPick';
import { chosenDay, DayChoice, dayWords, NOTHING_TYPED, type DayPick, type PickedDay } from '../shared/DayChoice';
import { EndingChoice, type PlaceEndingChoice } from '../shared/PlaceDatesSection';
import { SAID } from './selection/answerWords';
import { placeInSentence } from '@tyr/shared/commemorates';
import { SentenceWithPlaces } from '../shared/PlaceTitle';

type OnDone = (message?: string) => void;
type Reason = (typeof GONE_REASON_CODES)[number] | (typeof STANDS_REASON_CODES)[number];
type Answer = 'gone' | 'stands';

const ANSWERS: ReadonlyArray<{ value: Answer; label: string }> = [
  { value: 'gone', label: 'Yes, gone' },
  { value: 'stands', label: 'No, still there' },
];

/** The question's words: what the card asks, and the line under it. */
export function goneQuestion(name: string): { question: string; line: string } {
  return {
    question: `Is ${placeInSentence(name)} gone?`,
    line: 'Its sources give no end, so readers see it as standing until you answer. A gone place stays, under "No longer there".',
  };
}

/** What the button records: "gone since 2021", "gone, date not known" or "still there"; nothing before a choice. */
function recordedWords(chosen: Answer | '', day: PickedDay | null | undefined): string | null {
  if (chosen === 'stands') return 'still there';
  if (chosen !== 'gone') return null;
  return day ? `gone since ${dayWords(day)}` : 'gone, date not known';
}

export function GoneQuestion({ item, membershipId, settles, onDone }: {
  item: ReviewQueueItem;
  /** A membership whose question asks it: the answer answers every kind's. */
  membershipId: number;
  /** This is the card's one question: its answer steps the card aside. */
  settles: boolean;
  onDone: OnDone;
}) {
  const [chosen, setChosen] = useState<Answer | ''>('');
  const [pick, setPick] = useState<DayPick>('other');
  const [typed, setTyped] = useState(NOTHING_TYPED);
  const [ending, setEnding] = useState<PlaceEndingChoice | ''>('');
  // Each answer keeps its own reason: the two lists differ.
  const [known, setKnown] = useState<Partial<Record<Answer, PickedReason<Reason> | null>>>({});
  const [note, setNote] = useState('');
  const answering = useReviewAnswer({ placeId: item.id, onDone, scope: `kind:${membershipId}` });
  const { question, line } = goneQuestion(item.name);

  const day = chosenDay(pick, null, typed);
  const reason = chosen ? known[chosen] ?? null : null;
  const records = recordedWords(chosen, day);
  // A yes waits for its day: an unfinished one is no day yet, and "not known" is one.
  const ready = !!chosen && !!reason && !(chosen === 'gone' && day === undefined);

  const record = () => {
    if (!chosen || !reason) return;
    const words = answerNote(reason, note);
    const body: VisitQuestionAnswerBody = {
      decision: chosen, membershipId, reasonCode: reason.reasonCode,
      ...(chosen === 'gone' ? { until: day ?? null, ending: ending || null } : {}),
      ...(words ? { note: words } : {}),
    };
    const said = chosen === 'gone' ? SAID.lost : SAID.saved;
    answering.press({
      said: settles ? said : undefined,
      send: () => answerVisitQuestion(item.id, body),
      outcome: () => (chosen === 'gone' ? `${placeInSentence(item.name, 'start')}: gone, under "No longer there"` : `${placeInSentence(item.name, 'start')}: still there`),
    });
  };

  return (
    <Stack spacing={1.5}>
      <div>
        <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}><SentenceWithPlaces sentence={question} names={[item.name]} /></Typography>
        <Typography variant="body2" color="text.secondary">{line}</Typography>
      </div>
      <AnswerChoice label={question} value={chosen} onChange={setChosen} disabled={answering.busy} answers={ANSWERS} />
      {chosen === 'gone' && (
        <>
          <DayChoice label="Gone since" offer={null} pick={pick} onPick={setPick} typed={typed} onType={setTyped} withEra />
          <EndingChoice value={ending} onChange={setEnding} />
        </>
      )}
      {chosen && (
        <ReasonPick<Reason>
          key={chosen} label="How do you know?" disabled={answering.busy}
          reasons={chosen === 'gone' ? GONE_REASON_CODES : STANDS_REASON_CODES}
          value={reason} onChange={(picked) => setKnown((all) => ({ ...all, [chosen]: picked }))}
        />
      )}
      <TextField size="small" fullWidth label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <div>
        <AnswerRefusal reason={answering.refusal} />
        <AnswerButton variant="contained" busy={answering.busy} disabled={!ready} onClick={record}>{saveLabel(records)}</AnswerButton>
      </div>
    </Stack>
  );
}
