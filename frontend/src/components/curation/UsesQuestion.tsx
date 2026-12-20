/**
 * The question a place's uses ask (#3133, ADR-0217 decision 2, mock B): what
 * the source says the place was, one row per use, each a question of its own,
 * in the words of the kind's types and, on a place of worship, its spans not
 * in worship. Hagia Sophia's item reads a mosque from 1453 until 1931, not in
 * worship from 1935 until 2020, and a mosque since 2020. The curator says yes
 * or no to each, may add a use the source does not name (a church from 537
 * until 1453), one of the kind's types or a span not in worship, picks how
 * they know, and one button records it, saying how many uses it keeps:
 * "Save: 4 uses". The uses the place holds already are rows too, answered yes
 * until the curator says no, so the answer drops none the curator did not
 * see: the Registan's end of use of 1420, which another source read, stays
 * beside the span this one names. Readers see none of the source's uses until
 * then, and no list moves on the answer: a use names no kind.
 */

import { useState } from 'react';
import {
  Button, IconButton, Link, MenuItem, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { PERIOD_CONFIRM_REASON_CODES, PERIOD_REFUSE_REASON_CODES } from '@tyr/shared/curationLog';
import { sameUse, keyOfUse } from '@tyr/shared/lifetime';
import { addableUses } from '@tyr/shared/placeTypes';

import { answerHeldPeriod, type HeldPeriod, type HeldPeriodAnswerBody } from '../../api/curation';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import type { ReviewAnswer } from '../../hooks/useReviewAnswer';
import { safeHref } from '../../utils/safeHref';
import { wikidataItemUrl } from '../../utils/wikidataLinks';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { answerNote, ChoiceButton, ReasonPick, saveLabel, type PickedReason } from '../shared/ReasonPick';
import { chosenDay, DayChoice, dayWords, NOTHING_TYPED, type DayPick, type PickedDay } from '../shared/DayChoice';
import { periodDateWords, type Period } from '../shared/periodWords';
import { wordsOfUse } from '../shared/noLongerWords';
import { SAID } from './selection/answerWords';

type Confirm = (typeof PERIOD_CONFIRM_REASON_CODES)[number];
type Refuse = (typeof PERIOD_REFUSE_REASON_CODES)[number];

/** How a curator knows a place's uses, a yes or a no alike: every one is in both lists the server holds the answer to. */
const USE_REASONS = ['place-history', 'official-notice', 'own-website', 'other'] as const satisfies readonly (Confirm & Refuse)[];

/** What a use may say: a type of a kind's vocabulary, or a span not in worship (the body's closed list). */
type UseValue = NonNullable<HeldPeriodAnswerBody['uses']>['added'][number]['what'];

/** A use the curator adds, with its days: null where its start is not known, or where it still holds. */
interface AddedUse { what: UseValue; from: PickedDay | null; until: PickedDay | null }

/** A use as its row opens with it: "A mosque", "Not in worship", or "In use" where its source names none. */
const rowWords = (what: string | null | undefined): string => (what ? wordsOfUse(what) ?? what : 'In use');

/**
 * What a curator may add a use as, beside the uses the card shows, the place's
 * and the source's (`addableUses`, the rule the server takes an added use by):
 * Hagia Sophia's card offers Cathedral, Church and the rest, then Not in
 * worship, whichever of its memberships asks; a bridge's, Aqueduct, Bridge and
 * the rest.
 */
function optionsOfUses(held: Pick<HeldPeriod, 'current' | 'proposed'>): { value: UseValue; label: string }[] {
  return addableUses([...held.current, ...held.proposed].map((period) => period.what))
    .map(({ value, label }) => ({ value: value as UseValue, label }));
}

/** When a use ended, as its row says it: its day, "still" while it holds, or "Not known". */
function untilWords(period: Pick<Period, 'ended' | 'until'>): string {
  if (!period.ended) return 'still';
  return period.until ? periodDateWords(period.until) : 'Not known';
}

/** One row of the table: a use the place holds now, or one the source names that the place does not hold yet. */
interface UseRow { key: string; of: 'current' | 'proposed'; index: number; period: Period }

/**
 * A row's key in the answers: whose use it is and the use itself (`keyOfUse`),
 * so an answer stays with the use it was given to when the list changes
 * under the card, and a use the card has not shown before starts unanswered.
 */
const rowKey = (of: UseRow['of'], period: Period): string => `${of}:${keyOfUse(period)}`;

/**
 * The table's rows: the uses the place holds now, so the answer drops none
 * the curator did not see, then the source's, each one the place already
 * holds shown once, as the place's (`sameUse`).
 */
function tableRows(held: Pick<HeldPeriod, 'current' | 'proposed'>): UseRow[] {
  const current = held.current.map((period, index): UseRow => ({ key: rowKey('current', period), of: 'current', index, period }));
  const proposed = held.proposed.flatMap((period, index): UseRow[] => (held.current.some((own) => sameUse(own, period))
    ? []
    : [{ key: rowKey('proposed', period), of: 'proposed', index, period }]));
  return [...current, ...proposed];
}

/** How many uses the answer keeps, as its button says it: "4 uses", "1 use", "none of these". */
function keptWords(count: number): string {
  if (count === 0) return 'none of these';
  return count === 1 ? '1 use' : `${count} uses`;
}

/** The fields of a use the curator adds: one of the kind's types or not in worship, from when and until when, and the one button that adds it. */
function AddUse({ options, onAdd, onCancel }: {
  options: readonly { value: UseValue; label: string }[]; onAdd: (use: AddedUse) => void; onCancel: () => void;
}) {
  const [what, setWhat] = useState<UseValue | ''>('');
  const [fromPick, setFromPick] = useState<DayPick>('other');
  const [fromTyped, setFromTyped] = useState(NOTHING_TYPED);
  const [untilPick, setUntilPick] = useState<DayPick>('other');
  const [untilTyped, setUntilTyped] = useState(NOTHING_TYPED);
  const from = chosenDay(fromPick, null, fromTyped);
  const until = chosenDay(untilPick, null, untilTyped);
  const ready = what !== '' && from !== undefined && until !== undefined;
  return (
    <Stack spacing={1.5} sx={{ pt: 1 }}>
      <TextField select size="small" label="What it was" value={what} sx={{ maxWidth: 320 }} onChange={(e) => setWhat(e.target.value as UseValue)}>
        {options.map((option) => <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>)}
      </TextField>
      <DayChoice label="From" offer={null} pick={fromPick} onPick={setFromPick} typed={fromTyped} onType={setFromTyped} withEra />
      <DayChoice label="Until" offer={null} pick={untilPick} onPick={setUntilPick} typed={untilTyped} onType={setUntilTyped}
        withEra unknownLabel="Still in use" />
      <Stack direction="row" spacing={1}>
        <Button variant="outlined" disabled={!ready}
          onClick={() => ready && onAdd({ what, from, until })}>
          Add this use
        </Button>
        <Button color="inherit" onClick={onCancel}>Cancel</Button>
      </Stack>
    </Stack>
  );
}

export function UsesQuestion({ item, held, answering, settles, refusal, onSend }: {
  item: ReviewQueueItem;
  held: HeldPeriod;
  /** The card's answer, which every question of it sends through. */
  answering: ReviewAnswer;
  /** This question is the last the card asks: its answer steps the card aside. */
  settles: boolean;
  /** Why this question's answer was not saved, where it was the one sent. */
  refusal: string | null;
  onSend: () => void;
}) {
  const [said, setSaid] = useState<Record<string, 'yes' | 'no'>>({});
  const [added, setAdded] = useState<AddedUse[]>([]);
  const [adding, setAdding] = useState(false);
  const [reason, setReason] = useState<PickedReason<(typeof USE_REASONS)[number]> | null>(null);
  const [note, setNote] = useState('');
  const href = safeHref(item.external_id ? wikidataItemUrl(item.external_id) : null);
  const source = href ? <Link href={href} target="_blank" rel="noopener noreferrer">{held.source} ↗</Link> : held.source;
  const busy = answering.busy;
  const question = <>Was <strong>{item.name}</strong> each of these, in these years?</>;
  const readOn = new Date(held.askedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

  const rows = tableRows(held);
  const options = optionsOfUses(held);
  // The place's own uses start at yes: what readers see stays unless the curator takes it off.
  const answerOf = (row: UseRow) => said[row.key] ?? (row.of === 'current' ? 'yes' : undefined);
  // Each use the place holds, named as the card shows it: the server refuses the answer where the list has changed since.
  const current = rows.flatMap((row) => (row.of === 'current' ? [{ use: keyOfUse(row.period), keep: answerOf(row) === 'yes' }] : []));
  const confirmed = rows.flatMap((row) => (row.of === 'proposed' && answerOf(row) === 'yes' ? [row.index] : []));
  const kept = current.filter((one) => one.keep).length + confirmed.length + added.length;
  const ready = rows.every((row) => answerOf(row) !== undefined) && !!reason && !adding;
  // Nothing changes where the place's own uses all stay and nothing new is kept: that is the no.
  const changes = current.some((one) => !one.keep) || confirmed.length + added.length > 0;

  const record = () => {
    if (!ready || !reason) return;
    const words = answerNote(reason, note);
    const body: Pick<HeldPeriodAnswerBody, 'answer' | 'reasonCode' | 'uses' | 'note'> = changes
      ? { answer: 'yes', reasonCode: reason.reasonCode, uses: { current, confirmed, added } }
      : { answer: 'no', reasonCode: reason.reasonCode };
    onSend();
    answering.press({
      send: () => answerHeldPeriod(item.id, {
        recordId: held.recordId, ofMembership: held.ofMembership, says: held.says,
        expected: { askedAt: held.askedAt }, ...body, ...(words ? { note: words } : {}),
      }),
      said: settles ? SAID.saved : undefined,
    });
  };

  return (
    <Stack spacing={1.5}>
      <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>{question}</Typography>
      <Table size="small" aria-label="Uses">
        <TableHead>
          <TableRow>
            <TableCell>Use</TableCell>
            <TableCell>From</TableCell>
            <TableCell>Until</TableCell>
            <TableCell>Read from</TableCell>
            <TableCell aria-label="Answer" />
          </TableRow>
        </TableHead>
        <TableBody>
          {added.map((use, index) => (
            <TableRow key={`added-${index}`}>
              <TableCell>{rowWords(use.what)}</TableCell>
              <TableCell>{use.from ? dayWords(use.from) : 'Not known'}</TableCell>
              <TableCell>{use.until ? dayWords(use.until) : 'still'}</TableCell>
              <TableCell>Your answer</TableCell>
              <TableCell>
                <IconButton size="small" aria-label={`Remove ${rowWords(use.what).toLowerCase()}`} disabled={busy}
                  onClick={() => setAdded((all) => all.filter((_, at) => at !== index))}>
                  <CloseIcon fontSize="small" />
                </IconButton>
              </TableCell>
            </TableRow>
          ))}
          {rows.map((row) => {
            const words = rowWords(row.period.what);
            const from = row.period.from ? periodDateWords(row.period.from) : 'Not known';
            return (
              <TableRow key={row.key}>
                <TableCell>{words}</TableCell>
                <TableCell>{from}</TableCell>
                <TableCell>{untilWords(row.period)}</TableCell>
                <TableCell>{row.of === 'current' ? 'Readers see this' : source}</TableCell>
                <TableCell>
                  <Stack direction="row" spacing={1} role="group" aria-label={`${words} ${row.period.from ? from : ''}`.trim()}>
                    <ChoiceButton size="small" on={answerOf(row) === 'yes'} disabled={busy}
                      onClick={() => setSaid((all) => ({ ...all, [row.key]: 'yes' }))}>Yes</ChoiceButton>
                    <ChoiceButton size="small" on={answerOf(row) === 'no'} disabled={busy}
                      onClick={() => setSaid((all) => ({ ...all, [row.key]: 'no' }))}>No</ChoiceButton>
                  </Stack>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      <Typography color="text.secondary" component="p" sx={{ fontSize: 13 }}>
        Read {readOn}. {held.current.length > 0 ? 'Readers see only the place\'s own until you answer.' : 'Readers see none of these until you answer.'}
        {' '}Its lists do not change.
      </Typography>
      {adding
        ? (
          <AddUse options={options}
            onAdd={(use) => { setAdded((all) => [...all, use]); setAdding(false); }} onCancel={() => setAdding(false)} />
        )
        : (
          <div>
            <Button size="small" sx={{ textTransform: 'none' }} disabled={busy || added.length >= 20 || options.length === 0} onClick={() => setAdding(true)}>
              Add a use…
            </Button>
          </div>
        )}
      <ReasonPick label="How do you know?" reasons={USE_REASONS} value={reason} onChange={setReason} disabled={busy} />
      <TextField size="small" fullWidth label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <div>
        <AnswerRefusal reason={refusal} />
        <AnswerButton variant="contained" busy={busy} disabled={!ready} onClick={record}>{saveLabel(keptWords(kept))}</AnswerButton>
      </div>
    </Stack>
  );
}
