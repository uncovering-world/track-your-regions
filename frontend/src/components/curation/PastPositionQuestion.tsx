/**
 * The question a held list of past positions asks (#2893, the mock the queue
 * owner approved): the Arch of Neutrality's item states central Ashgabat
 * until 2010, beside its site today. Under the review cards' one head, the
 * table of what was read, the old site and today's side by side with the
 * source linked; under it how far apart they are, a way onto the map, and
 * what readers see meanwhile. Then the question, naming its value, and its
 * answers: "No, never there", "Yes, it stood there", "Other dates…", "Not
 * sure". A pick only chooses; the step it opens asks how the curator knows,
 * and the days where they give others, and one button records it, saying
 * what: "Save: stood at the old site until 2010".
 */

import { useState, type ReactNode } from 'react';
import { Link, Stack, Typography } from '@mui/material';
import { distanceMeters } from '@tyr/shared/moves';
import { PAST_POSITION_CONFIRM_REASON_CODES, PAST_POSITION_REFUSE_REASON_CODES } from '@tyr/shared/curationLog';

import { answerHeldPeriod, type HeldPeriod, type HeldPeriodAnswerBody } from '../../api/curation';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import type { ReviewAnswer } from '../../hooks/useReviewAnswer';
import { safeHref } from '../../utils/safeHref';
import { wikidataItemUrl } from '../../utils/wikidataLinks';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { AnswerChoice, NotSure, ReasonPick, saveLabel, type PickedReason } from '../shared/ReasonPick';
import { chosenDay, DayChoice, NOTHING_TYPED, type DayPick, type PickedDay } from '../shared/DayChoice';
import { stayWords } from '../shared/stayWords';
import { periodDateWords, type Period, type PeriodDate } from '../shared/periodWords';
import { MoveFact } from './MoveFact';
import { ReadFold } from './ReadFold';
import { SAID } from './selection/answerWords';
import { placeInSentence } from '@tyr/shared/commemorates';
import { SentenceWithPlaces } from '../shared/PlaceTitle';

type Confirm = (typeof PAST_POSITION_CONFIRM_REASON_CODES)[number];
type Refuse = (typeof PAST_POSITION_REFUSE_REASON_CODES)[number];
type Choice = 'no' | 'yes' | 'other' | '';

const KNOW = 'How do you know?';

/** A point as the table prints it: "37.9369, 58.3800". */
const pointWords = (site: { latitude: number; longitude: number }): string =>
  `${site.latitude.toFixed(4)}, ${site.longitude.toFixed(4)}`;

/**
 * A source's day as the pop-up list offers it. One stated by its span or as
 * circa is offered too, under its own words (`offerLabel`): picked, the
 * source's date is kept as it stands, "1960s" never written down as 1960.
 */
const offerOf = (date: PeriodDate | null): PickedDay | null =>
  (date ? { year: date.year, month: date.month, day: date.day } : null);

/**
 * The table: each old site and the place's own site, fact by fact, the source
 * linked on the facts it gave. A place that no longer stands has a last site,
 * not one it stands at today.
 */
function SitesTable({ held, source, gone }: { held: HeldPeriod; source: ReactNode; gone: boolean }) {
  const sites: Period[] = held.proposed;
  const today = held.today;
  const columns = [...sites.map((_, i) => (sites.length > 1 ? `Old site ${i + 1}` : 'Old site')), gone ? 'Last site' : 'Site today'];
  const cell = (period: Period, fact: 'where' | 'region' | 'from' | 'until'): ReactNode => {
    if (fact === 'where') return period.at ? pointWords(period.at) : '—';
    if (fact === 'region') return period.at?.region ?? '—';
    const date = fact === 'from' ? period.from : period.until;
    return date ? periodDateWords(date) : 'Not known';
  };
  return (
    <ReadFold
      folded={false}
      columns={columns}
      rows={[
        { label: 'Where', cells: [...sites.map((p) => cell(p, 'where')), today ? pointWords(today) : '—'], source },
        { label: 'Region', cells: [...sites.map((p) => cell(p, 'region')), today?.region ?? '—'] },
        { label: 'From', cells: [...sites.map((p) => cell(p, 'from')), ''], source },
        { label: 'Until', cells: [...sites.map((p) => cell(p, 'until')), gone ? 'No longer stands' : 'Stands there today'], source },
      ]}
      footer={<SitesFooter held={held} />}
    />
  );
}

/** How far the last old site lies from today's, a way onto the map, and what readers see meanwhile. */
function SitesFooter({ held }: { held: HeldPeriod }) {
  const last = held.proposed.at(-1)?.at;
  const today = held.today;
  const km = last && today ? distanceMeters(last.longitude, last.latitude, today.longitude, today.latitude) / 1000 : null;
  const readOn = new Date(held.askedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <Stack spacing={0.25} sx={{ mt: 0.75 }}>
      {last && today && km !== null && (
        <Typography variant="body2" component="p">
          {km < 10 ? km.toFixed(1) : Math.round(km)} km apart ·{' '}
          <MoveFact before={{ lat: last.latitude, lon: last.longitude }} after={{ lat: today.latitude, lon: today.longitude }} />
        </Typography>
      )}
      <Typography color="text.secondary" component="p" sx={{ fontSize: 13 }}>
        Read {readOn}. Lists of past years show the old site only after you answer.
      </Typography>
    </Stack>
  );
}

/** What one answer needs, under a line, ending in the one button that records it. */
function Step({ children, label, ready, busy, refusal, onSave }: {
  children: ReactNode; label: string; ready: boolean; busy: boolean; refusal: string | null; onSave: () => void;
}) {
  return (
    <Stack spacing={1.75} sx={{ mt: 2, pt: 1.75, borderTop: 1, borderColor: 'divider' }}>
      {children}
      <AnswerRefusal reason={refusal} />
      <Stack direction="row" justifyContent="flex-end">
        <AnswerButton variant="contained" busy={busy} disabled={!ready} onClick={onSave}>{label}</AnswerButton>
      </Stack>
    </Stack>
  );
}

export function PastPositionQuestion({ item, held, answering, settles, refusal, onSend, onSkip }: {
  item: ReviewQueueItem;
  held: HeldPeriod;
  answering: ReviewAnswer;
  settles: boolean;
  refusal: string | null;
  onSend: () => void;
  onSkip?: () => void;
}) {
  const last = held.proposed.at(-1) ?? null;
  const fromOffer = offerOf(last?.from ?? null);
  const untilOffer = offerOf(last?.until ?? null);
  const [answer, setAnswer] = useState<Choice>('');
  const [fromPick, setFromPick] = useState<DayPick>(fromOffer ? 'source' : 'unknown');
  const [fromTyped, setFromTyped] = useState(NOTHING_TYPED);
  const [untilPick, setUntilPick] = useState<DayPick>(untilOffer ? 'source' : 'other');
  const [untilTyped, setUntilTyped] = useState(NOTHING_TYPED);
  const [confirmed, setConfirmed] = useState<PickedReason<Confirm> | null>(null);
  const [refused, setRefused] = useState<PickedReason<Refuse> | null>(null);
  const href = safeHref(item.external_id ? wikidataItemUrl(item.external_id) : null);
  const source = href ? <Link href={href} target="_blank" rel="noopener noreferrer">{held.source} ↗</Link> : held.source;
  const busy = answering.busy;
  const several = held.proposed.length > 1;
  const place = placeInSentence(item.name);
  const question = several
    ? `Did ${place} stand at these old sites?`
    : `Did ${place} stand at the old site ${stayWords(last?.from ?? null, last?.until ?? null)}?`;

  const from = chosenDay(fromPick, fromOffer, fromTyped);
  const until = chosenDay(untilPick, untilOffer, untilTyped);
  // The words of a day the curator keeps from the source are the source's own.
  const stayChosen = stayWords(
    fromPick === 'source' ? last?.from ?? null : from ?? null, untilPick === 'source' ? last?.until ?? null : until ?? null,
  );
  const send = (body: Pick<HeldPeriodAnswerBody, 'answer' | 'reasonCode' | 'until' | 'from' | 'note'>) => {
    onSend();
    answering.press({
      send: () => answerHeldPeriod(item.id, {
        recordId: held.recordId, ofMembership: held.ofMembership, says: held.says, expected: { askedAt: held.askedAt }, ...body,
      }),
      said: settles ? SAID.saved : undefined,
    });
  };
  const note = (picked: PickedReason<Confirm | Refuse>) => (picked.note ? { note: picked.note } : {});
  const recordYes = (withDays: boolean) => {
    if (!confirmed) return;
    // The source's days are sent as nothing: its list is written as it stands.
    const days = withDays ? { ...(fromPick === 'source' ? {} : { from: from ?? null }), ...(untilPick === 'source' ? {} : { until }) } : {};
    send({ answer: 'yes', reasonCode: confirmed.reasonCode, ...days, ...note(confirmed) });
  };
  const recordNo = () => {
    if (refused) send({ answer: 'no', reasonCode: refused.reasonCode, ...note(refused) });
  };
  const site = several ? 'the old sites' : 'the old site';

  return (
    <div>
      <SitesTable held={held} source={source} gone={item.gone} />
      <Typography component="h3" sx={{ fontSize: 15, fontWeight: 600, mt: 2, mb: 1 }}><SentenceWithPlaces sentence={question} names={[item.name]} /></Typography>
      <AnswerChoice label={question} value={answer} onChange={setAnswer} disabled={busy}
        answers={[
          { value: 'no', label: 'No, never there' },
          { value: 'yes', label: 'Yes, it stood there' },
          ...(several ? [] : [{ value: 'other' as const, label: 'Other dates…' }]),
        ]}>
        <NotSure onSkip={onSkip} busy={busy} />
      </AnswerChoice>
      {answer === 'yes' && (
        <Step label={saveLabel(several ? `stood at ${site}` : `stood at ${site} ${stayWords(null, last?.until ?? null)}`)}
          ready={!!confirmed} busy={busy} refusal={refusal} onSave={() => recordYes(false)}>
          <ReasonPick label={KNOW} reasons={PAST_POSITION_CONFIRM_REASON_CODES} value={confirmed} onChange={setConfirmed} disabled={busy} />
        </Step>
      )}
      {answer === 'other' && (
        <Step label={saveLabel(`stood at the old site ${stayChosen}`)}
          ready={!!confirmed && from !== undefined && !!until} busy={busy} refusal={refusal} onSave={() => recordYes(true)}>
          <Typography variant="subtitle1" component="h4" sx={{ fontWeight: 500 }}>When did it stand there?</Typography>
          <DayChoice label="From" offer={fromOffer} offerLabel={last?.from ? periodDateWords(last.from) : undefined}
            pick={fromPick} onPick={setFromPick} typed={fromTyped} onType={setFromTyped} withEra />
          <DayChoice label="Until" offer={untilOffer} offerLabel={last?.until ? periodDateWords(last.until) : undefined}
            pick={untilPick} onPick={setUntilPick} typed={untilTyped} onType={setUntilTyped} withEra />
          <ReasonPick label={KNOW} reasons={PAST_POSITION_CONFIRM_REASON_CODES} value={confirmed} onChange={setConfirmed} disabled={busy} />
        </Step>
      )}
      {answer === 'no' && (
        <Step label={saveLabel(`never stood at ${site}`)} ready={!!refused} busy={busy} refusal={refusal} onSave={recordNo}>
          <ReasonPick label={KNOW} reasons={PAST_POSITION_REFUSE_REASON_CODES} value={refused} onChange={setRefused} disabled={busy} />
        </Step>
      )}
    </div>
  );
}
