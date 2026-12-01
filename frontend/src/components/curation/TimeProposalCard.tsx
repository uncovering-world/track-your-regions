/**
 * The proposal card (#2649; laid out as a fact check by #2673, as data by
 * #2703): a closure or a season OpenStreetMap's opening hours propose for a
 * place readers see.
 *
 * The review cards' one head names the place (`ItemHeader`). Under it, the
 * table of what was read: each fact, what it says and the object at its
 * source, open. Then the question and its answers, what readers see now first,
 * with the place's own website to check on the same line: "Is Pergamon Museum
 * closed? [No, it is open] [Yes, closed] [Not sure] Check smb.museum ↗". A pick
 * only chooses: it opens what that answer needs, the end and why for a
 * closure, how the curator knows for every answer, and one button records it,
 * saying what: "Save: closed until 2027". "Not sure" writes nothing and moves
 * on. Readers see nothing of a proposal until a curator answers, which the
 * line under the table says. The value read is OpenStreetMap's, credited where
 * it is shown (ADR-0059).
 */

import { useState, type ReactNode } from 'react';
import {
  Box, Button, Card, CardContent, Checkbox, FormControlLabel, Link, Stack, Typography,
} from '@mui/material';
import { useMutation } from '@tanstack/react-query';
import {
  CLOSURE_CONFIRM_REASON_CODES, SEASON_CONFIRM_REASON_CODES, TIME_PROPOSAL_REFUSE_REASON_CODES,
} from '@tyr/shared/curationLog';
import { isSeason, type ClosureReason } from '@tyr/shared/lifetime';
import { isWorldHeritageCentreUrl } from '@tyr/shared/links';

import { answerTimeProposal, type TimeProposal, type TimeProposalAnswerBody } from '../../api/closures';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { formatApproximateDate } from '../../utils/dateFormat';
import { safeHref } from '../../utils/safeHref';
import { AnswerChoice, ReasonPick, saveLabel, type PickedReason } from '../shared/ReasonPick';
import { ClosureEndFields, ClosureReasonField, endOf, SeasonMonthsFields, type PickedEnd } from '../shared/ClosureFields';
import { CheckedWebsite } from './CheckedWebsite';
import { ReadFold } from './ReadFold';
import { ItemHeader, messageFor } from './queueCard';
import {
  closedMonths, closedWords, closureWords, monthsWords, openWords, siteName,
} from './timeProposalWords';

type OnDone = (message?: string, experienceId?: number) => void;
type Body = Omit<TimeProposalAnswerBody, 'proposalId'>;
type ConfirmClosure = (typeof CLOSURE_CONFIRM_REASON_CODES)[number];
type ConfirmSeason = (typeof SEASON_CONFIRM_REASON_CODES)[number];
type Refuse = (typeof TIME_PROPOSAL_REFUSE_REASON_CODES)[number];

/** "How do you know?" in this card's words, where the shared ones are longer than the field. */
const KNOW_WORDS = { 'own-website': 'Their website' } as const;
const KNOW = 'How do you know?';

/** A note typed after "Other…", sent only where there is one. */
const withNote = (note?: string) => (note ? { note } : {});

/** "Check smb.museum ↗", with whether the site answers, on the answers' line. */
function CheckSite({ item }: { item: ReviewQueueItem }) {
  const url = item.website_url && !isWorldHeritageCentreUrl(item.website_url) ? item.website_url : null;
  const href = safeHref(url);
  const name = url ? siteName(url) : null;
  if (!url || !href || !name) return null;
  return (
    <Typography variant="body2" color="text.secondary" component="span" sx={{ ml: 'auto' }}>
      <CheckedWebsite experienceId={item.id} url={url}>
        <span>Check <Link href={href} target="_blank" rel="noopener noreferrer">{name} ↗</Link></span>
      </CheckedWebsite>
    </Typography>
  );
}

/** The table's rows, what and what it says: a closure's hours as written, note and end; a season's open and closed days in words, and as written. */
function readRows(proposal: TimeProposal): Array<[string, ReactNode]> {
  const written = <Box component="code" sx={{ fontSize: '0.875em' }}>{proposal.openingHours}</Box>;
  if (proposal.what === 'season') {
    return [['Open', openWords(proposal)], ['Closed', closedWords(proposal)], ['As written there', written]];
  }
  // A mapper's note speaks of access on a closure ("Not open to the public"); on a season it is about the building.
  const note: Array<[string, ReactNode]> = proposal.osmDescription ? [['Note', proposal.osmDescription]] : [];
  return [['Opening hours', written], ...note, ['Closed', closureWords(proposal)]];
}

/** "OpenStreetMap ↗": the object a row was read from, at its source, named on hover. */
function OsmObject({ proposal }: { proposal: TimeProposal }) {
  return (
    <Link href={`https://www.openstreetmap.org/${proposal.osmRef}`} target="_blank" rel="noopener noreferrer"
      title={proposal.osmName ?? undefined}>
      OpenStreetMap ↗
    </Link>
  );
}

/**
 * What we read about the place, and where (`ReadFold`, open): each fact, what
 * it says and the object it was read from. Under it, the day it was read, who
 * sees it meanwhile and OpenStreetMap's credit.
 */
function WhatWeRead({ proposal }: { proposal: TimeProposal }) {
  const readOn = new Date(proposal.layerAsOf).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <ReadFold
      folded={false}
      columns={['Read']}
      rows={readRows(proposal).map(([label, value]) => ({ label, cells: [value], source: <OsmObject proposal={proposal} /> }))}
      footer={(
        // ADR-0059 decision 3: the credit stands where OpenStreetMap's words do, visible without a click.
        <Typography color="text.secondary" component="p" sx={{ mt: 0.75, fontSize: 13 }}>
          Read {readOn}. Readers see nothing of this until you answer.{' '}
          <Link href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" color="inherit" underline="hover">
            © OpenStreetMap contributors
          </Link>
        </Typography>
      )}
    />
  );
}

/** What was read, then the question and the answers and what follows them. */
function Ask({ proposal, question, children }: { proposal: TimeProposal; question: string; children: ReactNode }) {
  return (
    <div>
      <WhatWeRead proposal={proposal} />
      <Typography component="h3" sx={{ fontSize: 15, fontWeight: 600, mt: 2, mb: 1 }}>{question}</Typography>
      {children}
    </div>
  );
}

/** What one answer needs, under a line, ending in the one button that records it. */
function Step({ children, label, ready, busy, onSave }: {
  children: ReactNode; label: string; ready: boolean; busy: boolean; onSave: () => void;
}) {
  return (
    <Stack spacing={1.75} sx={{ mt: 2, pt: 1.75, borderTop: 1, borderColor: 'divider' }}>
      {children}
      <Stack direction="row" justifyContent="flex-end">
        <Button variant="contained" disabled={busy || !ready} onClick={onSave}>{label}</Button>
      </Stack>
    </Stack>
  );
}

/** "Not sure": nothing is written, and the next question opens. */
function NotSure({ onSkip, busy }: { onSkip?: () => void; busy: boolean }) {
  if (!onSkip) return null;
  return <Button variant="outlined" color="inherit" disabled={busy} onClick={onSkip} sx={{ textTransform: 'none' }}>Not sure</Button>;
}

/** The closure the yes records, in the button's words: "closed until June 2027", "closed, no end date known". */
function closedUntilWords(proposal: TimeProposal, until: ReturnType<typeof endOf>, asStated: boolean): string {
  if (!until) return 'closed, no end date known';
  return `closed until ${asStated && proposal.until ? formatApproximateDate(proposal.until, true) : formatApproximateDate(until)}`;
}

interface QuestionProps {
  item: ReviewQueueItem; proposal: TimeProposal; say: (body: Body) => void; busy: boolean; onSkip?: () => void;
}

function ClosureQuestion({ item, proposal, say, busy, onSkip }: QuestionProps) {
  const [answer, setAnswer] = useState<'yes' | 'no' | ''>('');
  const [why, setWhy] = useState<ClosureReason | ''>('');
  const [end, setEnd] = useState<PickedEnd>({ year: proposal.until?.year ?? '', month: proposal.until?.month ?? '' });
  const [noEnd, setNoEnd] = useState(false);
  const [confirmed, setConfirmed] = useState<PickedReason<ConfirmClosure> | null>(null);
  const [refused, setRefused] = useState<PickedReason<Refuse> | null>(null);
  const until = noEnd ? undefined : endOf(end);
  // The end OpenStreetMap states, picked as it stands, is sent as nothing: it keeps its day.
  const asStated = !!(proposal.until && until && until.year === proposal.until.year && until.month === proposal.until.month);
  const recordYes = () => {
    if (!confirmed) return;
    let sent: { until?: typeof until | null } = asStated ? {} : { until };
    if (noEnd) sent = { until: null };
    say({ answer: 'yes', reasonCode: confirmed.reasonCode, ...(why === '' ? {} : { why }), ...sent, ...withNote(confirmed.note) });
  };
  const recordNo = () => {
    if (refused) say({ answer: 'no', reasonCode: refused.reasonCode, ...withNote(refused.note) });
  };
  const question = `Is ${item.name} closed?`;
  return (
    <Ask proposal={proposal} question={question}>
      <AnswerChoice label={question} value={answer} onChange={setAnswer} disabled={busy}
        answers={[{ value: 'no', label: 'No, it is open' }, { value: 'yes', label: 'Yes, closed' }]}>
        <NotSure onSkip={onSkip} busy={busy} />
        <CheckSite item={item} />
      </AnswerChoice>
      {answer === 'yes' && (
        <Step label={saveLabel(closedUntilWords(proposal, until, asStated))} ready={!!confirmed && (noEnd || !!until)} busy={busy} onSave={recordYes}>
          <Typography variant="subtitle1" component="h4" sx={{ fontWeight: 500 }}>Until when?</Typography>
          <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
            <ClosureEndFields value={end} onChange={setEnd} yearLabel="Year" disabled={noEnd} />
            <Typography variant="body2" color="text.secondary">or</Typography>
            <FormControlLabel
              control={<Checkbox size="small" checked={noEnd} onChange={(e) => setNoEnd(e.target.checked)} />}
              label="No end date known"
            />
          </Stack>
          <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap>
            <ClosureReasonField value={why} onChange={setWhy} label="Why closed" />
            <ReasonPick label={KNOW} reasons={CLOSURE_CONFIRM_REASON_CODES} words={KNOW_WORDS} value={confirmed} onChange={setConfirmed} disabled={busy} />
          </Stack>
        </Step>
      )}
      {answer === 'no' && (
        <Step label={saveLabel('open')} ready={!!refused} busy={busy} onSave={recordNo}>
          <ReasonPick label={KNOW} reasons={TIME_PROPOSAL_REFUSE_REASON_CODES} words={KNOW_WORDS} value={refused} onChange={setRefused} disabled={busy} />
        </Step>
      )}
    </Ask>
  );
}

/** The season the button records: "closed from November to April", "open from June to August", "open all year". */
function seasonRecords(answer: 'yes' | 'other' | 'no', proposed: { from: number; until: number }, picked: { from: number; until: number }): string {
  if (answer === 'no') return 'open all year';
  if (answer === 'other') return `open from ${monthsWords(picked.from, picked.until)}`;
  const closed = closedMonths(proposed.from, proposed.until);
  return `closed from ${monthsWords(closed.from, closed.until)}`;
}

function SeasonQuestion({ item, proposal, say, busy, onSkip }: QuestionProps) {
  const proposed = { from: proposal.fromMonth ?? 1, until: proposal.untilMonth ?? 12 };
  const [answer, setAnswer] = useState<'yes' | 'other' | 'no' | ''>('');
  const [picked, setPicked] = useState(proposed);
  const [shifts, setShifts] = useState(false);
  const [confirmed, setConfirmed] = useState<PickedReason<ConfirmSeason> | null>(null);
  const [refused, setRefused] = useState<PickedReason<Refuse> | null>(null);
  const closed = closedMonths(proposed.from, proposed.until);
  const record = () => {
    if (answer === 'no' && refused) say({ answer: 'no', reasonCode: refused.reasonCode, ...withNote(refused.note) });
    if ((answer === 'yes' || answer === 'other') && confirmed) {
      const given = answer === 'other' ? { fromMonth: picked.from, untilMonth: picked.until } : {};
      say({ answer: 'yes', reasonCode: confirmed.reasonCode, ...given, shifts, ...withNote(confirmed.note) });
    }
  };
  const question = `Is it closed from ${monthsWords(closed.from, closed.until)}?`;
  const readyYes = !!confirmed && (answer === 'yes' || isSeason(picked.from, picked.until));
  return (
    <Ask proposal={proposal} question={question}>
      <AnswerChoice label={question} value={answer} onChange={setAnswer} disabled={busy}
        answers={[{ value: 'no', label: 'No, open all year' }, { value: 'yes', label: 'Yes' }, { value: 'other', label: 'Other months…' }]}>
        <NotSure onSkip={onSkip} busy={busy} />
        <CheckSite item={item} />
      </AnswerChoice>
      {answer !== '' && (
        <Step label={saveLabel(seasonRecords(answer, proposed, picked))} busy={busy} onSave={record}
          ready={answer === 'no' ? !!refused : readyYes}>
          {answer === 'other' && <SeasonMonthsFields from={picked.from} until={picked.until} onChange={setPicked} />}
          {answer !== 'no' && (
            <FormControlLabel
              control={<Checkbox size="small" checked={shifts} onChange={(e) => setShifts(e.target.checked)} />}
              label="The months shift a little from year to year"
            />
          )}
          {answer === 'no'
            ? <ReasonPick label={KNOW} reasons={TIME_PROPOSAL_REFUSE_REASON_CODES} words={KNOW_WORDS} value={refused} onChange={setRefused} disabled={busy} />
            : <ReasonPick label={KNOW} reasons={SEASON_CONFIRM_REASON_CODES} words={KNOW_WORDS} value={confirmed} onChange={setConfirmed} disabled={busy} />}
        </Step>
      )}
    </Ask>
  );
}

function TimeProposalQuestion({ item, proposal, onDone, onSkip }: {
  item: ReviewQueueItem; proposal: TimeProposal; onDone: OnDone; onSkip?: () => void;
}) {
  const answer = useMutation({
    mutationFn: (body: Body) => answerTimeProposal(item.id, { proposalId: proposal.proposalId, ...body }),
    onSettled: (_data, error) => onDone(error ? messageFor(item, error) : undefined, item.id),
  });
  const props = { item, proposal, say: (body: Body) => answer.mutate(body), busy: answer.isPending, onSkip };
  return proposal.what === 'closure' ? <ClosureQuestion {...props} /> : <SeasonQuestion {...props} />;
}

/**
 * One card per place: a question for each closure or season OpenStreetMap
 * proposes for it. "Not sure" passes over its question to the place's next
 * one, and on its last calls `onSkip`, which opens the next place; a question
 * passed over comes back once the others are answered. Without `onSkip` the
 * card offers no "Not sure".
 */
export function TimeProposalCard({ items, onDone, onSkip }: { items: ReviewQueueItem[]; onDone: OnDone; onSkip?: () => void }) {
  const [passed, setPassed] = useState<ReadonlySet<number>>(new Set());
  const first = items[0];
  if (!first) return null;
  const open = items.flatMap((item) => (item.time_proposal ? [{ item, proposal: item.time_proposal }] : []));
  // Where every question left was passed over, the others having been answered, they are asked again.
  const unpassed = open.filter(({ proposal }) => !passed.has(proposal.proposalId));
  const asked = unpassed.length > 0 ? unpassed : open;
  const passOver = (proposalId: number) => (asked.length > 1
    ? () => setPassed((before) => new Set(before).add(proposalId))
    : onSkip);
  return (
    <Card variant="outlined">
      <CardContent>
        <ItemHeader item={first} />
        <Stack spacing={3}>
          {asked.map(({ item, proposal }) => (
            <TimeProposalQuestion key={proposal.proposalId} item={item} proposal={proposal} onDone={onDone}
              onSkip={onSkip && passOver(proposal.proposalId)} />
          ))}
        </Stack>
      </CardContent>
    </Card>
  );
}
