/**
 * A run asks about a place a kind offers where little says a visitor goes
 * (#1770): fewer than two of the four witnesses vouch for it (ADR-0128), and
 * Jev reads it, sure enough, as a place with nothing to see, not a place, or
 * an object kept elsewhere — Eboracum, Roman York, under a living city; the
 * Venus of Tan-Tan, a stone in a museum. Readers still see it until someone
 * answers.
 *
 * The card says what vouched and what did not, then Jev's reading, then the
 * suggested answer: refuse it from the kind, which a curator's refusal of an
 * arrival is, and which the kept-out list can take back. Keeping it closes the
 * question for good. One section per kind asked about, so a place two kinds
 * offer is one card. A place Jev reads as gone, one that stood and was taken
 * down, is asked when it went instead (`GoneQuestion`, #3085), once for the
 * place. A travel guide's yes opens the Wikivoyage articles that
 * use the place's item (`GuideArticlesButton`, #2520).
 */

import { Fragment, useState } from 'react';
import { Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import { answerVisitQuestion, type VisitQuestionAnswered } from '../../api/curation';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { formatDateTime } from '../../utils/dateFormat';
import { ItemHeader } from './queueCard';
import { readingWords } from './VisitReadingLine';
import { JevReading } from './JevReading';
import { CrowdingWayIn } from './crowding/CrowdingWayIn';
import { GuideArticlesButton } from '../shared/GuideArticlesButton';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { SAID } from './selection/answerWords';
import { GoneQuestion } from './GoneQuestion';
import { placeInSentence } from '@tyr/shared/commemorates';

type OnDone = (message?: string) => void;
type VisitQuestion = NonNullable<ReviewQueueItem['visit_question']>;
type Witness = VisitQuestion['witnesses'][number];

/** The four witnesses, in the order a run reads them: as found, and as missing. */
const WITNESS_WORDS: Record<Witness, { found: string; missing: string }> = {
  guide: { found: 'a travel guide lists it', missing: 'no travel guide lists it' },
  photos: { found: 'photographs were taken there', missing: 'too few photographs were taken there' },
  formal: {
    found: 'Wikidata gives a heritage listing, opening hours, a visitor count or a website',
    missing: 'Wikidata gives no heritage listing, opening hours, visitor count or website',
  },
  map: { found: 'the map marks something standing there', missing: 'the map marks nothing standing there' },
};
const WITNESSES = Object.keys(WITNESS_WORDS) as Witness[];

/** What vouched for the place and what did not: a run asks only where fewer than two of the four did. */
export function witnessLines(witnesses: readonly Witness[]): { found: string | null; missing: string } {
  const missing = WITNESSES.filter(witness => !witnesses.includes(witness)).map(witness => WITNESS_WORDS[witness].missing);
  return {
    found: witnesses.length === 0 ? null : witnesses.map(witness => WITNESS_WORDS[witness].found).join('; '),
    missing: missing.join('; '),
  };
}

/** What vouched, as `witnessLines` words it, a travel guide's yes opening the articles behind it. */
function FoundWitnesses({ witnesses, membershipId, placeName }: {
  witnesses: readonly Witness[]; membershipId: number; placeName: string;
}) {
  return (
    <>
      {witnesses.map((witness, at) => (
        <Fragment key={witness}>
          {at > 0 && '; '}
          {witness === 'guide' ? (
            <GuideArticlesButton membershipId={membershipId} placeName={placeName}>{WITNESS_WORDS.guide.found}</GuideArticlesButton>
          ) : WITNESS_WORDS[witness].found}
        </Fragment>
      ))}
    </>
  );
}

/** The outcome line the page shows once the answer lands. */
function outcomeFor(item: ReviewQueueItem, result: VisitQuestionAnswered): string {
  const place = placeInSentence(item.name, 'start');
  return result.answer === 'refused'
    ? `${place}: out of ${item.kind_name}, in the kept-out list`
    : `${place}: kept in ${item.kind_name}`;
}

export function VisitQuestionCard({ items, onDone }: { items: ReviewQueueItem[]; onDone: OnDone }) {
  const several = items.length > 1;
  // Whether a place is gone is the place's: one question for every kind that reads it so.
  const gone = items.filter(item => item.visit_question?.reading === 'gone' && item.membership_id != null);
  const others = items.filter(item => !gone.includes(item));
  const sections = others.length + (gone.length > 0 ? 1 : 0);
  return (
    <Card variant="outlined">
      <CardContent>
        <ItemHeader item={items[0]} kinds={several ? items : undefined} />
        <Stack spacing={2}>
          {gone.length > 0 && (
            <GoneSection items={gone} settles={sections === 1} onDone={onDone} />
          )}
          {others.map(item => item.visit_question && item.membership_id != null && (
            <VisitSection
              key={`${item.id}:${item.membership_id}`}
              item={item}
              membershipId={item.membership_id}
              question={item.visit_question}
              heading={several ? item.kind_name : undefined}
              settles={sections === 1}
              onDone={onDone}
            />
          ))}
        </Stack>
      </CardContent>
    </Card>
  );
}

/**
 * The place's question whether it is gone: what vouched and Jev's reading, as
 * a kind's section says them, then the question (`GoneQuestion`).
 */
function GoneSection({ items, settles, onDone }: { items: ReviewQueueItem[]; settles: boolean; onDone: OnDone }) {
  const item = items[0];
  const question = item.visit_question!;
  return (
    <Stack>
      <WhatVouched item={item} membershipId={item.membership_id!} question={question} />
      <Stack sx={{ mt: 2 }}>
        <GoneQuestion item={item} membershipId={item.membership_id!} settles={settles} onDone={onDone} />
      </Stack>
      <Typography variant="caption" color="text.secondary" sx={{ mt: 1 }}>
        Asked by the run on {formatDateTime(question.askedAt)}.
      </Typography>
    </Stack>
  );
}

/** Which witnesses vouched, which did not, and Jev's reading at its level. */
function WhatVouched({ item, membershipId, question }: { item: ReviewQueueItem; membershipId: number; question: VisitQuestion }) {
  const witnesses = witnessLines(question.witnesses);
  return (
    <>
      <Typography variant="body2">
        {witnesses.found ? (
          <>
            {'One witness of four says a visitor goes here: '}
            <FoundWitnesses witnesses={question.witnesses} membershipId={membershipId} placeName={item.name} />.
          </>
        ) : 'None of the four witnesses says a visitor goes here.'}
      </Typography>
      <Typography variant="body2" color="text.secondary">Missing: {witnesses.missing}.</Typography>
      <Typography variant="body2" sx={{ mt: 1 }}>
        <JevReading confidence={question.confidence}
          words={readingWords({ reading: question.reading, confidence: question.confidence })} />.
      </Typography>
    </>
  );
}

/** One kind's question. On a card of several kinds an answer leaves the others asked, so the card stays (`settles` false). */
function VisitSection({ item, membershipId, question, heading, settles, onDone }: {
  item: ReviewQueueItem;
  membershipId: number;
  question: VisitQuestion;
  heading?: string;
  settles: boolean;
  onDone: OnDone;
}) {
  const [note, setNote] = useState('');
  const answer = useReviewAnswer({ placeId: item.id, onDone, scope: `kind:${membershipId}` });
  const decide = (decision: 'keep' | 'refuse', said: string) => answer.press({
    said: settles ? said : undefined,
    send: () => answerVisitQuestion(item.id, { decision, membershipId, note: note || undefined }),
    outcome: data => outcomeFor(item, data),
  });

  return (
    <Stack sx={heading ? { border: 1, borderColor: 'divider', borderRadius: 1, p: 2 } : undefined}>
      {heading && <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>{heading}</Typography>}

      <WhatVouched item={item} membershipId={membershipId} question={question} />
      <Typography variant="body2" sx={{ fontWeight: 600, mt: 1 }}>
        Suggested: refuse it from {item.kind_name}.
      </Typography>
      <Typography variant="caption" color="text.secondary">
        Asked by the run on {formatDateTime(question.askedAt)}. Visitors still see it until you answer; a refused
        place goes to the kept-out list, where it can be put back.
      </Typography>

      <TextField
        size="small"
        fullWidth
        label="Note (optional)"
        helperText="Kept in this place's curation history with your answer."
        value={note}
        onChange={(e) => setNote(e.target.value)}
        sx={{ my: 2 }}
      />
      <AnswerRefusal reason={answer.refusal} />
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <AnswerButton variant="contained" color="warning" busy={answer.busy} onClick={() => decide('refuse', SAID.refused)}>
          Refuse from {item.kind_name}
        </AnswerButton>
        <AnswerButton variant="outlined" busy={answer.busy} onClick={() => decide('keep', SAID.kept)}>
          Keep it
        </AnswerButton>
      </Stack>
      <CrowdingWayIn item={item} />
    </Stack>
  );
}
