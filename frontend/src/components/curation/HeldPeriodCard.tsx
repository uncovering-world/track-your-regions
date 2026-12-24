/**
 * The held-period card (#2649, mocks C1–C3): a source's view of a place's
 * dates its run held back, on a place readers see. One question per held
 * list, in the shape `heldShape` reads. The curator picks an answer, its day
 * where it has one and how they know from a pop-up list (#863); one button
 * records it, saying what: "Save: gone since 1945" (#2673). A place's end
 * also offers that it stands in ruins since then ("It stands, in ruins since
 * 226 BC", #3135), and a source's ruins read as rows of their own. A
 * kind's standing that begins later than the place asks when the place became
 * what the kind offers it as ("Did Valentin submarine pens become a memorial
 * in 2015?", #3133). A place's uses ask each use a source names ("Was Hagia
 * Sophia used as each of these?", #3133). A place of worship a source reads
 * out of worship asks whether it is in worship, with what was read in a
 * table ("Is Sainte-Chapelle in worship?", #3254). Readers see the place as
 * it stands until a curator answers. The source is named as the page that was read
 * (docs/tech/interface-writing.md, rules 8 and 10).
 */

import { useState } from 'react';
import {
  Card, CardContent, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { startWord } from '@tyr/shared/lifetime';
import { PERIOD_CONFIRM_REASON_CODES, PERIOD_REFUSE_REASON_CODES } from '@tyr/shared/curationLog';

import { answerHeldPeriod, type HeldPeriod, type HeldPeriodAnswerBody } from '../../api/curation';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { useReviewAnswer, type ReviewAnswer } from '../../hooks/useReviewAnswer';
import { safeHref } from '../../utils/safeHref';
import { wikidataItemUrl } from '../../utils/wikidataLinks';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { AnswerChoice, answerNote, NotSure, ReasonPick, saveLabel, type PickedReason } from '../shared/ReasonPick';
import { chosenDay, DayChoice, dayWords, NOTHING_TYPED, type DayPick, type PickedDay, type TypedDay } from '../shared/DayChoice';
import { EndingChoice, type PlaceEndingChoice } from '../shared/EndingChoice';
import { endingWord, periodDateWords, standingRows, type DateRow, type PeriodDate } from '../shared/periodWords';
import { conditionDays } from '../shared/stayWords';
import { roleWords } from '../../utils/experienceTypes';
import { heldShape, type DatesShape } from './heldPeriodShape';
import { ItemHeader } from './queueCard';
import { WorshipReadTable } from './WorshipReadTable';
import { SAID } from './selection/answerWords';
import { lazyChunk } from '../../utils/lazyChunk';
import { ChunkBoundary } from '../shared/ChunkBoundary';
import { placeInSentence } from '@tyr/shared/commemorates';
import { SentenceWithPlaces } from '../shared/PlaceTitle';

// Its own chunk: the review page's stays within its budget, and only a curator with a moved place to answer loads it.
const PastPositionQuestion = lazyChunk(() => import('./PastPositionQuestion').then(m => ({ default: m.PastPositionQuestion })));
const UsesQuestion = lazyChunk(() => import('./UsesQuestion').then(m => ({ default: m.UsesQuestion })));

type OnDone = (message?: string) => void;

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
const IN_RUINS = ['place-history', 'other'] as const satisfies readonly Refuse[];
const CONFIRM_START = ['own-website', 'official-notice', 'place-history', 'other'] as const satisfies readonly Confirm[];
const KEEP_START = ['place-history', 'source-page', 'other'] as const satisfies readonly Refuse[];
const IN_WORSHIP = ['own-website', 'place-history', 'other'] as const satisfies readonly Refuse[];
const NOT_IN_WORSHIP = ['own-website', 'place-history', 'official-notice', 'other'] as const satisfies readonly Confirm[];

/** A source's day as the pop-up list offers it: one stated to the day, month or year, not by its span. */
const offerOf = (date: PeriodDate | null): PickedDay | null =>
  (date && date.span === null ? { year: date.year, month: date.month, day: date.day } : null);

/** The card's question and the line under it, by the shape of the list; `role` is what the kind offers the place as, "a memorial". */
export function heldQuestion(
  name: string, held: Pick<HeldPeriod, 'source'>, shape: DatesShape, kind: string | null, role = 'one',
): { question: string; line: string } {
  const place = placeInSentence(name);
  switch (shape.shape) {
    case 'begins':
      return { question: `Did ${place} become ${role} in ${periodDateWords(shape.from)}?`, line: `Readers see it as ${role} in every year until you answer.` };
    case 'closed':
      return { question: `Did ${place} close?`, line: `Readers see it among ${kind ?? 'its kind'} until you answer.` };
    case 'gone': {
      const how = shape.ending ? ': ' + endingWord(shape.ending).toLowerCase() : ' and does not say how';
      return {
        question: `Is ${place} gone?`,
        line: shape.until
          ? `${held.source} ends it on ${periodDateWords(shape.until)}${how}. Readers see it until you answer.`
          : `${held.source} calls it gone and gives no date. Readers see it until you answer.`,
      };
    }
    case 'gap':
      return {
        question: `Was anything of ${place} left to see from ${periodDateWords(shape.from)} to ${periodDateWords(shape.to)}?`,
        line: shape.since ? `Readers see it standing since ${periodDateWords(shape.since)} until you answer. A ruin still counts as standing.`
          : 'A ruin still counts as standing.',
      };
    case 'opening':
      return { question: `Is ${place} open to visitors?`, line: `${held.source} gives an opening still ahead. Readers see it as it stands until you answer.` };
    case 'dates':
      return { question: `Do the dates of ${place} change?`, line: `${held.source} reads them otherwise. Readers see the current ones until you answer.` };
    case 'worship':
      return {
        question: `Is ${place} in worship?`,
        line: 'Readers see no mark until you answer.',
      };
  }
}

/** Whose periods the table reads: an institution's founding (#3105), a kind's standing or the place's. */
function rowsOf(held: HeldPeriod): 'founding' | 'kind' | 'place' {
  if (held.says === 'founded') return 'founding';
  return held.ofMembership ? 'kind' : 'place';
}

/** What a condition's line is labelled: a ruin (#3135), a span not in worship (#3254). */
const CONDITION_ROW: Partial<Record<HeldPeriod['says'], string>> = { ruined: 'In ruins', secular: 'Not in worship' };

/**
 * A list's lines: a condition's period is one, "In ruins · since 1943" (#3135), "Not in worship · since 1958"
 * (#3254); any other list by its periods' starts and ends.
 */
function listRows(held: HeldPeriod, periods: HeldPeriod['current']): DateRow[] {
  const label = CONDITION_ROW[held.says];
  if (!label) return standingRows(periods, rowsOf(held));
  return periods.map((period) => ({ label, when: conditionDays(period.from, period.ended ? period.until : null) }));
}

/** A later start's lines: when the place was built, and since when it is what the kind offers it as, "A memorial · since 2015". */
function beginsRows(shape: Extract<DatesShape, { shape: 'begins' }>, role: string): { current: DateRow[]; proposed: DateRow[] } {
  const label = role.charAt(0).toUpperCase() + role.slice(1);
  const built = shape.built ? [{ label: startWord('place', shape.built), when: periodDateWords(shape.built) }] : [];
  return {
    current: [...built, { label, when: `since ${periodDateWords(shape.since)}` }],
    proposed: [...built, { label, when: `since ${periodDateWords(shape.from)}` }],
  };
}

/** The two lists side by side, fact by fact: what readers see now and what the source says, or the lines a shape gives (`rows`). */
function DatesTable({ held, rows }: { held: HeldPeriod; rows?: { current: DateRow[]; proposed: DateRow[] } }) {
  const current = rows?.current ?? listRows(held, held.current);
  const proposed = rows?.proposed ?? listRows(held, held.proposed);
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

/** One answer of a question: its words on the radio, what the button records, its reasons, and whether it is the yes. */
interface Answer {
  value: 'yes' | 'no';
  label: string;
  records: string;
  reasons: readonly (Confirm | Refuse)[];
  /** The no that says the place stands in ruins since the source's end, which writes the ruin (#3135). */
  inRuinsSince?: true;
  /** The yes that gives another day than the source's, which the curator types (#3133). */
  anotherDay?: true;
  /** The yes that says since when a place of worship is not in worship, the source's day or another (#3254). */
  notSince?: true;
}

/** A day picked, as the button says it: "since 1945", "on 6 June 2023"; null while none is known. */
const dayTail = (word: string, day: PickedDay | null | undefined): string => (day ? ` ${word} ${dayWords(day)}` : ', date not known');
/** Since when a place is not in worship, where a day is given: nothing where it is not known. */
const sinceTail = (day: PickedDay | null | undefined, words?: string): string => {
  const said = words ?? (day ? dayWords(day) : null);
  return said ? ` since ${said}` : '';
};

/**
 * The answers of a shape, the yes first as the card always drew them. A
 * gap's yes is that a ruin stood, which keeps the place standing: the answer
 * the server reads is its no, which on the place's own standing also writes
 * the ruin over the gap (`ruinStood`, #3135). A place's end has a third, that
 * it stands in ruins since that end (`inRuinsSince`, ADR-0267 decision 4),
 * a no that writes the ruin: "It stands, in ruins since 226 BC". A later
 * start's no comes first, since it is what readers see until the answer:
 * "No, since it was built", "Yes, in 2015", "Another year…". Whether a
 * place is in worship asks the yes of services first, which is the no the
 * server reads, since readers see no mark until the answer: "Yes, services
 * are held", "No, not in worship…".
 */
function answersOf(shape: DatesShape, day: PickedDay | null | undefined, role: string, sourceWords?: string): Answer[] {
  const since = shape.shape === 'gone' && shape.until ? ` ${conditionDays(shape.until, null)}` : '';
  switch (shape.shape) {
    case 'gone':
      return [
        { value: 'yes', label: 'Yes, gone', records: `gone${dayTail('since', day)}`, reasons: CONFIRM_GONE },
        { value: 'no', label: 'No, it stands', records: 'it stands', reasons: STILL_STANDS },
        { value: 'no', label: `It stands, in ruins${since}`, records: `in ruins${since}`, reasons: IN_RUINS, inRuinsSince: true },
      ];
    case 'closed':
      return [
        { value: 'yes', label: 'Yes, closed', records: `closed${dayTail('on', day)}`, reasons: CONFIRM_CLOSED },
        { value: 'no', label: 'No, still open', records: 'still open', reasons: STILL_OPEN },
      ];
    case 'gap':
      return [
        { value: 'no', label: 'Yes, its ruin stood', records: 'its ruin stood', reasons: FROM_HISTORY },
        { value: 'yes', label: 'No, nothing was left', records: 'nothing was left', reasons: FROM_HISTORY },
      ];
    case 'begins':
      return [
        { value: 'no', label: 'No, since it was built', records: `${role} since it was built`, reasons: KEEP_START },
        { value: 'yes', label: `Yes, in ${periodDateWords(shape.from)}`, records: `${role} since ${periodDateWords(shape.from)}`, reasons: CONFIRM_START },
        { value: 'yes', label: 'Another year…', records: `${role}${dayTail('since', day)}`, reasons: CONFIRM_START, anotherDay: true },
      ];
    case 'opening':
      return [
        { value: 'yes', label: 'Yes, open', records: `open${dayTail('since', day)}`, reasons: CONFIRM_CLOSED },
        { value: 'no', label: 'Not open yet', records: 'not open yet', reasons: NOT_OPEN },
      ];
    case 'dates':
      return [
        { value: 'yes', label: 'Yes, take them', records: 'take the new dates', reasons: CONFIRM_DATES },
        { value: 'no', label: 'No, keep the current ones', records: 'keep the current dates', reasons: KEEP_DATES },
      ];
    case 'worship':
      return [
        { value: 'no', label: 'Yes, services are held', records: 'in worship', reasons: IN_WORSHIP },
        { value: 'yes', label: 'No, not in worship…', records: `not in worship${sinceTail(day, sourceWords)}`, reasons: NOT_IN_WORSHIP, notSince: true },
      ];
  }
}

/** The fields a yes that gives a day shows: the day, and how a place that is gone ended. */
function DayFields({ shape, offer, offerLabel, source, pick, onPick, typed, onType, ending, onEnding }: {
  shape: DatesShape['shape']; offer: PickedDay | null; offerLabel?: string; source: { href: string | null; name: string } | null;
  pick: DayPick; onPick: (pick: DayPick) => void; typed: TypedDay; onType: (typed: TypedDay) => void;
  ending: PlaceEndingChoice | ''; onEnding: (ending: PlaceEndingChoice | '') => void;
}) {
  if (shape === 'opening') return <DayChoice label="Open since" offer={null} pick={pick} onPick={onPick} typed={typed} onType={onType} />;
  if (shape === 'worship') {
    return <DayChoice label="Not in worship since" offer={offer} offerLabel={offerLabel} source={source} pick={pick} onPick={onPick} typed={typed} onType={onType} />;
  }
  if (shape === 'begins') {
    return <DayChoice label="Since" offer={null} listed={false} pick={pick} onPick={onPick} typed={typed} onType={onType} />;
  }
  return (
    <>
      <DayChoice
        label={shape === 'gone' ? 'Gone since' : 'Closed on'} offer={offer} source={source}
        pick={pick} onPick={onPick} typed={typed} onType={onType} withEra={shape === 'gone'}
      />
      {shape === 'gone' && <EndingChoice value={ending} onChange={onEnding} />}
    </>
  );
}

/** Since when it is not in worship, where a yes asks it: the source's start kept as it stands, or the curator's. */
const sinceSent = (asksDay: boolean, pick: DayPick, day: PickedDay | null | undefined): Pick<HeldPeriodAnswerBody, 'from'> =>
  (asksDay && pick !== 'source' ? { from: day ?? null } : {});

/** A source's day in its own words, where the curator keeps it: the century or decade it is stated by. */
const sourceWordsOf = (pick: DayPick, offerLabel: string | undefined): string | undefined => (pick === 'source' ? offerLabel : undefined);

/** A later start's other year, as the curator typed it: the membership's start (`from`). */
const anotherDaySent = (answer: Answer | null, day: PickedDay | null | undefined): Pick<HeldPeriodAnswerBody, 'from'> =>
  (answer?.anotherDay && day ? { from: day } : {});

/** A yes that gives a day shows its fields, and waits for a day: an unfinished one is no day yet. */
function asksForDay(shape: DatesShape, answer: Answer | null): boolean {
  if (answer?.value !== 'yes') return false;
  return shape.shape === 'gone' || shape.shape === 'closed' || shape.shape === 'opening' || !!answer.anotherDay || !!answer.notSince;
}

/**
 * The day a yes offers first, the source's end or a place of worship's start
 * out of worship, and the pick where the source gives none. A start a source
 * states by its century or decade is offered in its own words, and kept as it
 * stands where picked.
 */
function dayOffered(shape: DatesShape): { offer: PickedDay | null; offerLabel?: string; firstPick: DayPick } {
  if (shape.shape === 'worship') {
    const { since } = shape;
    if (!since) return { offer: null, firstPick: 'unknown' };
    return { offer: { year: since.year, month: since.month, day: since.day }, ...(since.span === null ? {} : { offerLabel: periodDateWords(since) }), firstPick: 'unknown' };
  }
  const until = shape.shape === 'gone' || shape.shape === 'closed' ? shape.until : null;
  return { offer: offerOf(until), firstPick: shape.shape === 'opening' ? 'unknown' : 'other' };
}

function HeldPeriodQuestion({ item, held, shape, answering, settles, refusal, onSend, onSkip }: {
  item: ReviewQueueItem;
  held: HeldPeriod;
  /** What the list asks (`heldShape`). */
  shape: DatesShape;
  /** The card's answer, which every question of it sends through. */
  answering: ReviewAnswer;
  /** This question is the last the card asks: its answer steps the card aside. */
  settles: boolean;
  /** Why this question's answer was not saved, where it was the one sent. */
  refusal: string | null;
  onSend: () => void;
  /** "Not sure" on a later start: the next place opens. */
  onSkip?: () => void;
}) {
  const role = roleWords(item.kind_id, item.kind_name, item.kind_type ?? null);
  const { question, line } = heldQuestion(item.name, held, shape, item.kind_name ?? null, role);
  const { offer, offerLabel, firstPick } = dayOffered(shape);
  const [pick, setPick] = useState<DayPick>(offer ? 'source' : firstPick);
  const [typed, setTyped] = useState(NOTHING_TYPED);
  const proposedEnding = shape.shape === 'gone' ? shape.ending : null;
  const [ending, setEnding] = useState<PlaceEndingChoice | ''>(proposedEnding && proposedEnding !== 'closed' ? proposedEnding : '');
  const [note, setNote] = useState('');
  const [chosen, setChosen] = useState<string>('');
  // Each answer keeps its own reason: the two lists differ.
  const [known, setKnown] = useState<Record<string, PickedReason<Confirm | Refuse> | null>>({});
  const day = chosenDay(pick, offer, typed);
  const href = safeHref(item.external_id ? wikidataItemUrl(item.external_id) : null);
  const answers = answersOf(shape, day, role, sourceWordsOf(pick, offerLabel));
  const answer = answers.find((a) => a.label === chosen) ?? null;
  const reason = answer ? known[answer.label] ?? null : null;

  const send = (body: Pick<HeldPeriodAnswerBody, 'answer' | 'reasonCode' | 'until' | 'ending' | 'from' | 'ruinStood' | 'inRuinsSince' | 'note'>) => {
    onSend();
    answering.press({
      send: () => answerHeldPeriod(item.id, {
        recordId: held.recordId, ofMembership: held.ofMembership, says: held.says,
        expected: { askedAt: held.askedAt }, ...body,
      }),
      said: settles ? SAID.saved : undefined,
      // A ruin the place's own dates do not take is left out, and the answer still stands.
      outcome: (saved) => (saved.ruinWritten === false
        ? `${placeInSentence(item.name, 'start')}: your answer is saved, without the ruin. It does not fit the place's own dates.`
        : undefined),
    });
  };
  // The source's day is sent as nothing: the source's list is written as it stands.
  const endSent = pick === 'source' ? {} : { until: day ?? null };
  const endingSent = (ending || null) === (proposedEnding ?? null) ? {} : { ending: ending || null };
  const asksDay = asksForDay(shape, answer);
  const extra: Pick<HeldPeriodAnswerBody, 'until' | 'ending' | 'from'> = {
    gone: { ...endSent, ...endingSent }, closed: endSent, opening: { from: day ?? null }, gap: {}, dates: {}, begins: anotherDaySent(answer, day),
    worship: sinceSent(asksDay, pick, day),
  }[shape.shape];
  const ready = !!answer && !!reason && !(asksDay && day === undefined);
  // A ruin is the place's condition, so only a gap in its own standing writes one; a kind's gap keeps its periods.
  const ruinStood = (chosenAnswer: Answer) => shape.shape === 'gap' && chosenAnswer.value === 'no' && !held.ofMembership;
  const record = () => {
    if (!answer || !reason) return;
    const words = answerNote(reason, note);
    send({
      answer: answer.value, reasonCode: reason.reasonCode as HeldPeriodAnswerBody['reasonCode'],
      ...(answer.value === 'yes' ? extra : {}), ...(ruinStood(answer) ? { ruinStood: true } : {}),
      ...(answer.inRuinsSince ? { inRuinsSince: true } : {}), ...(words ? { note: words } : {}),
    });
  };
  const busy = answering.busy;

  return (
    <Stack spacing={1.5}>
      <div>
        <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}><SentenceWithPlaces sentence={question} names={[item.name]} /></Typography>
        <Typography variant="body2" color="text.secondary">{line}</Typography>
      </div>
      {shape.shape === 'worship'
        ? <WorshipReadTable held={held} href={href} />
        : <DatesTable held={held} rows={shape.shape === 'begins' ? beginsRows(shape, role) : undefined} />}
      <AnswerChoice label={question} value={chosen} onChange={setChosen} disabled={busy}
        answers={answers.map((a) => ({ value: a.label, label: a.label }))}>
        {(shape.shape === 'begins' || shape.shape === 'worship') && <NotSure onSkip={onSkip} busy={busy} />}
      </AnswerChoice>
      {asksDay && (
        <DayFields shape={shape.shape} offer={offer} offerLabel={offerLabel} source={offer ? { href, name: item.name } : null}
          pick={pick} onPick={setPick} typed={typed} onType={setTyped} ending={ending} onEnding={setEnding} />
      )}
      {answer && (
        <ReasonPick key={answer.label} label="How do you know?" reasons={answer.reasons} value={reason} disabled={busy}
          onChange={(picked) => setKnown((all) => ({ ...all, [answer.label]: picked }))} />
      )}
      <TextField size="small" fullWidth label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <div>
        <AnswerRefusal reason={refusal} />
        <AnswerButton variant="contained" busy={busy} disabled={!ready} onClick={record}>{saveLabel(answer?.records)}</AnswerButton>
      </div>
    </Stack>
  );
}

/**
 * One card per place: a question for each list its sources' runs held back.
 * A list of past positions asks its own question (`PastPositionQuestion`,
 * #2893), whose "Not sure" opens the next place (`onSkip`), as a later
 * start's does (#3133). A place's uses ask theirs (`UsesQuestion`, #3133).
 */
export function HeldPeriodCard({ items, onDone, onSkip }: { items: ReviewQueueItem[]; onDone: OnDone; onSkip?: () => void }) {
  const first = items[0];
  // One answer for the card, whichever question sends it: they are one place's, and an
  // answer in flight holds the others. Its refusal is drawn by the question that sent it.
  const answering = useReviewAnswer({ placeId: first?.id, onDone });
  const [sentBy, setSentBy] = useState<string | null>(null);
  if (!first) return null;
  const asked = items.flatMap((item) => (item.held_period
    // Keyed by the day it was asked too: a list a run asks anew is a new question, with no answer begun.
    ? [{ item, held: item.held_period, key: `${item.held_period.recordId}-${item.held_period.ofMembership}-${item.held_period.says}-${item.held_period.askedAt}` }]
    : []));
  // A card of one question steps aside on its answer, and a refusal comes back to it with no sender named.
  const settles = asked.length === 1;
  return (
    <Card variant="outlined">
      <CardContent>
        <ItemHeader item={first} />
        <Stack spacing={3}>
          {asked.map(({ item, held, key }) => {
            const refusal = sentBy === key || settles ? answering.refusal : null;
            if (held.says === 'sited') {
              return (
                <ChunkBoundary key={key}>
                  <PastPositionQuestion
                    item={item} held={held} answering={answering} settles={settles}
                    refusal={refusal} onSend={() => setSentBy(key)} onSkip={onSkip}
                  />
                </ChunkBoundary>
              );
            }
            const shape = heldShape(held);
            if (shape.shape === 'uses') {
              return (
                <ChunkBoundary key={key}>
                  <UsesQuestion item={item} held={held} answering={answering} settles={settles}
                    refusal={refusal} onSend={() => setSentBy(key)} />
                </ChunkBoundary>
              );
            }
            return (
              <HeldPeriodQuestion
                key={key} item={item} held={held} shape={shape} answering={answering} settles={settles}
                refusal={refusal} onSend={() => setSentBy(key)} onSkip={onSkip}
              />
            );
          })}
        </Stack>
      </CardContent>
    </Card>
  );
}
