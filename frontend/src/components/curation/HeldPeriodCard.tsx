/**
 * The held-period card (#2649, mocks C1–C3): a source's view of a place's
 * dates its run held back, on a place readers see. One question per held
 * list, in the shape `heldShape` reads; each answer asks its reason from a
 * pop-up list (#863). Readers see the place as it stands until a curator
 * answers. The source is named as the page that was read
 * (docs/tech/interface-writing.md, rules 8 and 10).
 */

import { useState } from 'react';
import {
  Card, CardContent, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { useMutation } from '@tanstack/react-query';
import { PERIOD_CONFIRM_REASON_CODES, PERIOD_REFUSE_REASON_CODES } from '@tyr/shared/curationLog';

import { answerHeldPeriod, type HeldPeriod, type HeldPeriodAnswerBody } from '../../api/curation';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { safeHref } from '../../utils/safeHref';
import { wikidataItemUrl } from '../../utils/wikidataLinks';
import { ReasonMenu } from '../shared/ReasonMenu';
import { chosenDay, DayChoice, NOTHING_TYPED, type DayPick, type PickedDay } from '../shared/DayChoice';
import { EndingChoice, type PlaceEndingChoice } from '../shared/PlaceDatesSection';
import { endingWord, periodDateWords, standingRows, type PeriodDate } from '../shared/periodWords';
import { heldShape, type HeldShape } from './heldPeriodShape';
import { ItemHeader, messageFor } from './queueCard';

type OnDone = (message?: string, experienceId?: number) => void;

/** The reasons a yes and a no offer, which the server holds each answer to: every list below is cut from one of them. */
type Confirm = (typeof PERIOD_CONFIRM_REASON_CODES)[number];
type Refuse = (typeof PERIOD_REFUSE_REASON_CODES)[number];

const CONFIRM_GONE = ['official-notice', 'place-history', 'other'] as const satisfies readonly Confirm[];
const STILL_STANDS = ['never-gone', 'rebuilt', 'other'] as const satisfies readonly Refuse[];
const CONFIRM_CLOSED = ['own-website', 'official-notice', 'other'] as const satisfies readonly Confirm[];
const STILL_OPEN = ['own-website', 'source-page', 'other'] as const satisfies readonly Refuse[];
const NOT_OPEN = ['own-website', 'official-notice', 'other'] as const satisfies readonly Refuse[];
// A gap's two answers are a yes and a no that give the same reasons.
const FROM_HISTORY = ['place-history', 'other'] as const satisfies readonly (Confirm & Refuse)[];
const CONFIRM_DATES = ['place-history', 'official-notice', 'other'] as const satisfies readonly Confirm[];
const KEEP_DATES = ['source-page', 'place-history', 'other'] as const satisfies readonly Refuse[];

/** A source's day as the pop-up list offers it: one stated to the day, month or year, not by its span. */
const offerOf = (date: PeriodDate | null): PickedDay | null =>
  (date && date.span === null ? { year: date.year, month: date.month, day: date.day } : null);

/** The card's question and the line under it, by the shape of the list. */
export function heldQuestion(name: string, held: Pick<HeldPeriod, 'source'>, shape: HeldShape, kind: string | null): { question: string; line: string } {
  switch (shape.shape) {
    case 'closed':
      return { question: `Did ${name} close?`, line: `Readers see it among ${kind ?? 'its kind'} until you answer.` };
    case 'gone': {
      const how = shape.ending ? ': ' + endingWord(shape.ending).toLowerCase() : ' and does not say how';
      return {
        question: `Is ${name} gone?`,
        line: shape.until
          ? `${held.source} ends it on ${periodDateWords(shape.until)}${how}. Readers see it until you answer.`
          : `${held.source} calls it gone and gives no date. Readers see it until you answer.`,
      };
    }
    case 'gap':
      return {
        question: `Was anything of ${name} left to see from ${periodDateWords(shape.from)} to ${periodDateWords(shape.to)}?`,
        line: shape.since ? `Readers see it standing since ${periodDateWords(shape.since)} until you answer. A ruin still counts as standing.`
          : 'A ruin still counts as standing.',
      };
    case 'opening':
      return { question: `Is ${name} open to visitors?`, line: `${held.source} gives an opening still ahead. Readers see it as it stands until you answer.` };
    case 'dates':
      return { question: `Do ${name}'s dates change?`, line: `${held.source} reads them otherwise. Readers see the current ones until you answer.` };
  }
}

/** The two lists side by side, fact by fact: what readers see now and what the source says. */
function DatesTable({ held }: { held: HeldPeriod }) {
  const of = held.ofMembership ? 'kind' : 'place';
  const current = standingRows(held.current, of);
  const proposed = standingRows(held.proposed, of);
  const facts: string[] = [];
  for (const row of [...current, ...proposed]) {
    const seen = facts.filter((label) => label === row.label).length;
    const wanted = Math.max(current.filter((r) => r.label === row.label).length, proposed.filter((r) => r.label === row.label).length);
    if (seen < wanted) facts.push(row.label);
  }
  const nth = (rows: typeof current, label: string, index: number) => rows.filter((r) => r.label === label)[index]?.when ?? 'None';
  return (
    <Table size="small" sx={{ maxWidth: 520 }}>
      <TableHead>
        <TableRow><TableCell>Fact</TableCell><TableCell>Current</TableCell><TableCell>Proposed</TableCell></TableRow>
      </TableHead>
      <TableBody>
        {facts.map((label, i) => {
          const index = facts.slice(0, i).filter((l) => l === label).length;
          return (
            <TableRow key={`${label}-${index}`}>
              <TableCell>{label}</TableCell>
              <TableCell>{nth(current, label, index)}</TableCell>
              <TableCell>{nth(proposed, label, index)}</TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function HeldPeriodQuestion({ item, held, onDone }: { item: ReviewQueueItem; held: HeldPeriod; onDone: OnDone }) {
  const shape = heldShape(held);
  const { question, line } = heldQuestion(item.name, held, shape, item.kind_name ?? null);
  const until = shape.shape === 'gone' || shape.shape === 'closed' ? shape.until : null;
  const offer = offerOf(until);
  const firstPick: DayPick = shape.shape === 'opening' ? 'unknown' : 'other';
  const [pick, setPick] = useState<DayPick>(offer ? 'source' : firstPick);
  const [typed, setTyped] = useState(NOTHING_TYPED);
  const proposedEnding = shape.shape === 'gone' ? shape.ending : null;
  const [ending, setEnding] = useState<PlaceEndingChoice | ''>(proposedEnding && proposedEnding !== 'closed' ? proposedEnding : '');
  const [note, setNote] = useState('');
  const day = chosenDay(pick, offer, typed);
  const href = safeHref(item.external_id ? wikidataItemUrl(item.external_id) : null);

  const answer = useMutation({
    mutationFn: (body: Pick<HeldPeriodAnswerBody, 'answer' | 'reasonCode' | 'until' | 'ending' | 'from' | 'note'>) => answerHeldPeriod(item.id, {
      recordId: held.recordId, ofMembership: held.ofMembership, says: held.says,
      expected: { askedAt: held.askedAt }, ...body,
    }),
    onSettled: (_data, error) => onDone(error ? messageFor(item, error) : undefined, item.id),
  });
  const say = (yes: boolean, extra: Pick<HeldPeriodAnswerBody, 'until' | 'ending' | 'from'> = {}) =>
    (reasonCode: string, words?: string) => answer.mutate({
      answer: yes ? 'yes' : 'no', reasonCode: reasonCode as HeldPeriodAnswerBody['reasonCode'],
      ...(yes ? extra : {}), ...(words || note ? { note: words || note } : {}),
    });
  // The source's day is sent as nothing: the source's list is written as it stands.
  const endSent = pick === 'source' ? {} : { until: day ?? null };
  const endingSent = (ending || null) === (proposedEnding ?? null) ? {} : { ending: ending || null };
  const busy = answer.isPending;

  return (
    <Stack spacing={1.5}>
      <div>
        <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>{question}</Typography>
        <Typography variant="body2" color="text.secondary">{line}</Typography>
      </div>
      <DatesTable held={held} />
      {(shape.shape === 'gone' || shape.shape === 'closed') && (
        <DayChoice
          label={shape.shape === 'gone' ? 'Gone since' : 'Closed on'} offer={offer}
          source={offer ? { href, name: item.name } : null}
          pick={pick} onPick={setPick} typed={typed} onType={setTyped} withEra={shape.shape === 'gone'}
        />
      )}
      {shape.shape === 'gone' && <EndingChoice value={ending} onChange={setEnding} />}
      {shape.shape === 'opening' && (
        <DayChoice label="Open since" offer={null} pick={pick} onPick={setPick} typed={typed} onType={setTyped} />
      )}
      <TextField size="small" fullWidth label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        {shape.shape === 'gone' && (
          <>
            <ReasonMenu label="Yes, gone" heading="How do you know?" reasons={CONFIRM_GONE} color="warning"
              disabled={busy || day === undefined} onChoose={say(true, { ...endSent, ...endingSent })} />
            <ReasonMenu label="No, it stands" heading="How do you know?" reasons={STILL_STANDS} variant="text"
              disabled={busy} onChoose={say(false)} />
          </>
        )}
        {shape.shape === 'closed' && (
          <>
            <ReasonMenu label="Yes, closed" heading="How do you know?" reasons={CONFIRM_CLOSED}
              disabled={busy || day === undefined} onChoose={say(true, endSent)} />
            <ReasonMenu label="No, still open" heading="How do you know?" reasons={STILL_OPEN} variant="text"
              disabled={busy} onChoose={say(false)} />
          </>
        )}
        {shape.shape === 'gap' && (
          <>
            <ReasonMenu label="Yes, its ruin stood" heading="How do you know?" reasons={FROM_HISTORY}
              disabled={busy} onChoose={say(false)} />
            <ReasonMenu label="No, nothing was left" heading="How do you know?" reasons={FROM_HISTORY} variant="text"
              disabled={busy} onChoose={say(true)} />
          </>
        )}
        {shape.shape === 'opening' && (
          <>
            <ReasonMenu label="Yes, open" heading="How do you know?" reasons={CONFIRM_CLOSED}
              disabled={busy || day === undefined} onChoose={say(true, { from: day ?? null })} />
            <ReasonMenu label="Not open yet" heading="How do you know?" reasons={NOT_OPEN} variant="text"
              disabled={busy} onChoose={say(false)} />
          </>
        )}
        {shape.shape === 'dates' && (
          <>
            <ReasonMenu label="Yes, take them" heading="How do you know?" reasons={CONFIRM_DATES}
              disabled={busy} onChoose={say(true)} />
            <ReasonMenu label="No, keep the current ones" heading="How do you know?" reasons={KEEP_DATES} variant="text"
              disabled={busy} onChoose={say(false)} />
          </>
        )}
      </Stack>
    </Stack>
  );
}

/** One card per place: a question for each list its sources' runs held back. */
export function HeldPeriodCard({ items, onDone }: { items: ReviewQueueItem[]; onDone: OnDone }) {
  const first = items[0];
  if (!first) return null;
  return (
    <Card variant="outlined">
      <CardContent>
        <ItemHeader item={first} />
        <Stack spacing={3}>
          {items.flatMap((item) => (item.held_period
            ? [<HeldPeriodQuestion key={`${item.held_period.recordId}-${item.held_period.ofMembership}-${item.held_period.says}`} item={item} held={item.held_period} onDone={onDone} />]
            : []))}
        </Stack>
      </CardContent>
    </Card>
  );
}
