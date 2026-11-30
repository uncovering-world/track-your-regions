/**
 * The proposal card (#2649, mock C6): a closure or a season OpenStreetMap's
 * opening hours propose for a place readers see. "Is the Pergamon Museum
 * closed?": OpenStreetMap says "off" and gives no end, so the curator picks
 * why and until when from pop-up lists, or answers that the end is not known.
 * "Is Verla open only from May to September?": yes, other months, or not
 * seasonal. Each answer asks its reason from a pop-up list (#863). Readers see
 * nothing of it until a curator answers. The value read is OpenStreetMap's,
 * shown with its credit (ADR-0059).
 */

import { useState } from 'react';
import {
  Button, Card, CardContent, Checkbox, FormControlLabel, Link, Stack, Typography,
} from '@mui/material';
import { useMutation } from '@tanstack/react-query';
import {
  CLOSURE_CONFIRM_REASON_CODES, SEASON_CONFIRM_REASON_CODES, TIME_PROPOSAL_REFUSE_REASON_CODES,
} from '@tyr/shared/curationLog';
import { isSeason, type ClosureReason } from '@tyr/shared/lifetime';

import { answerTimeProposal, type TimeProposal, type TimeProposalAnswerBody } from '../../api/closures';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { formatApproximateDate, monthNames } from '../../utils/dateFormat';
import { safeHref } from '../../utils/safeHref';
import { ReasonMenu } from '../shared/ReasonMenu';
import { ClosureEndFields, ClosureReasonField, endOf, SeasonMonthsFields, type PickedEnd } from '../shared/ClosureFields';
import { ItemHeader, messageFor } from './queueCard';

type OnDone = (message?: string, experienceId?: number) => void;
type Body = Omit<TimeProposalAnswerBody, 'proposalId'>;

/** The object's page, which a curator checks the value against. */
function SourceLine({ proposal }: { proposal: TimeProposal }) {
  const href = safeHref(`https://www.openstreetmap.org/${proposal.osmRef}`);
  return (
    <Typography variant="caption" color="text.secondary" component="p">
      From <Link href={href ?? undefined} target="_blank" rel="noopener noreferrer">OpenStreetMap</Link>, as of{' '}
      {new Date(proposal.layerAsOf).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}.{' '}
      <Link href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" color="inherit" underline="hover">
        © OpenStreetMap contributors
      </Link>
    </Typography>
  );
}

/**
 * What OpenStreetMap says, quoted, naming the object that says it and its note
 * where it has them: the object may be one building of the place, and the
 * curator judges by which.
 */
function saysLine(proposal: TimeProposal): string {
  const who = proposal.osmName ? `OpenStreetMap's "${proposal.osmName}"` : 'OpenStreetMap';
  const note = proposal.osmDescription ? `, with the note "${proposal.osmDescription}"` : '';
  return `${who} says "${proposal.openingHours}"${note}.`;
}

/** The ends OpenStreetMap states: "It gives 9 Feb 2026 to 2 Dec 2028.", or none. */
function statedEnds(proposal: TimeProposal): string {
  if (!proposal.until) return 'It gives no end.';
  const until = formatApproximateDate(proposal.until, true);
  return proposal.from ? `It gives ${formatApproximateDate(proposal.from, true)} to ${until}.` : `It gives an end, ${until}.`;
}

/** A note typed after "Other…", sent only where there is one. */
const withNote = (note?: string) => (note ? { note } : {});

function ClosureQuestion({ item, proposal, say, busy }: {
  item: ReviewQueueItem; proposal: TimeProposal; say: (body: Body) => void; busy: boolean;
}) {
  const [why, setWhy] = useState<ClosureReason | ''>('');
  const [end, setEnd] = useState<PickedEnd>({ year: proposal.until?.year ?? '', month: proposal.until?.month ?? '' });
  const stated = statedEnds(proposal);
  const until = endOf(end);
  // The end OpenStreetMap states, picked as it stands, is sent as nothing: it keeps its day.
  const asStated = proposal.until && until && until.year === proposal.until.year && until.month === proposal.until.month;
  const reason = why === '' ? {} : { why };
  return (
    <Stack spacing={1.5}>
      <div>
        <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>Is {item.name} closed?</Typography>
        <Typography variant="body2" color="text.secondary">{saysLine(proposal)} {stated}</Typography>
        <SourceLine proposal={proposal} />
      </div>
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <ClosureReasonField value={why} onChange={setWhy} />
        <ClosureEndFields value={end} onChange={setEnd} />
      </Stack>
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <ReasonMenu label="Closed until then" heading="How do you know?" reasons={CLOSURE_CONFIRM_REASON_CODES} color="warning"
          disabled={busy || until === undefined}
          onChoose={(reasonCode, note) => say({ answer: 'yes', reasonCode, ...reason, ...(asStated ? {} : { until }), ...withNote(note) })} />
        <ReasonMenu label="Closed, end not known" heading="How do you know?" reasons={CLOSURE_CONFIRM_REASON_CODES}
          disabled={busy}
          onChoose={(reasonCode, note) => say({ answer: 'yes', reasonCode, ...reason, until: null, ...withNote(note) })} />
        <ReasonMenu label="Not closed" heading="How do you know?" reasons={TIME_PROPOSAL_REFUSE_REASON_CODES} variant="text"
          disabled={busy} onChoose={(reasonCode, note) => say({ answer: 'no', reasonCode, ...withNote(note) })} />
      </Stack>
    </Stack>
  );
}

function SeasonQuestion({ item, proposal, say, busy }: {
  item: ReviewQueueItem; proposal: TimeProposal; say: (body: Body) => void; busy: boolean;
}) {
  const months = monthNames();
  const [other, setOther] = useState(false);
  const [picked, setPicked] = useState({ from: proposal.fromMonth ?? 1, until: proposal.untilMonth ?? 12 });
  const [shifts, setShifts] = useState(false);
  const span = `${months[(proposal.fromMonth ?? 1) - 1]} to ${months[(proposal.untilMonth ?? 12) - 1]}`;
  const given = other ? { fromMonth: picked.from, untilMonth: picked.until } : {};
  return (
    <Stack spacing={1.5}>
      <div>
        <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>Is {item.name} open only from {span}?</Typography>
        <Typography variant="body2" color="text.secondary">{saysLine(proposal)}</Typography>
        <SourceLine proposal={proposal} />
      </div>
      {other && <SeasonMonthsFields from={picked.from} until={picked.until} onChange={setPicked} />}
      <FormControlLabel
        control={<Checkbox size="small" checked={shifts} onChange={(e) => setShifts(e.target.checked)} />}
        label="The months shift from year to year"
      />
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <ReasonMenu label={other ? 'Yes, these months' : 'Yes'} heading="How do you know?" reasons={SEASON_CONFIRM_REASON_CODES}
          disabled={busy || (other && !isSeason(picked.from, picked.until))}
          onChoose={(reasonCode, note) => say({ answer: 'yes', reasonCode, ...given, shifts, ...withNote(note) })} />
        {!other && <Button variant="outlined" color="inherit" disabled={busy} onClick={() => setOther(true)}>Other months…</Button>}
        <ReasonMenu label="Not seasonal" heading="How do you know?" reasons={TIME_PROPOSAL_REFUSE_REASON_CODES} variant="text"
          disabled={busy} onChoose={(reasonCode, note) => say({ answer: 'no', reasonCode, ...withNote(note) })} />
      </Stack>
    </Stack>
  );
}

function TimeProposalQuestion({ item, proposal, onDone }: { item: ReviewQueueItem; proposal: TimeProposal; onDone: OnDone }) {
  const answer = useMutation({
    mutationFn: (body: Body) => answerTimeProposal(item.id, { proposalId: proposal.proposalId, ...body }),
    onSettled: (_data, error) => onDone(error ? messageFor(item, error) : undefined, item.id),
  });
  const say = (body: Body) => answer.mutate(body);
  return proposal.what === 'closure'
    ? <ClosureQuestion item={item} proposal={proposal} say={say} busy={answer.isPending} />
    : <SeasonQuestion item={item} proposal={proposal} say={say} busy={answer.isPending} />;
}

/** One card per place: a question for each closure or season OpenStreetMap proposes for it. */
export function TimeProposalCard({ items, onDone }: { items: ReviewQueueItem[]; onDone: OnDone }) {
  const first = items[0];
  if (!first) return null;
  return (
    <Card variant="outlined">
      <CardContent>
        <ItemHeader item={first} />
        <Stack spacing={3}>
          {items.flatMap((item) => (item.time_proposal
            ? [<TimeProposalQuestion key={item.time_proposal.proposalId} item={item} proposal={item.time_proposal} onDone={onDone} />]
            : []))}
        </Stack>
      </CardContent>
    </Card>
  );
}
