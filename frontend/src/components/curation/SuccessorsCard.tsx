/**
 * The review page's card for what replaced a place (#3022, ADR-0225 decision
 * 21): Wikidata says St. Peter's Basilica stands where Old St. Peter's Basilica
 * stood, and a curator says whether both cards should. One question a pair, so
 * the Second Temple is asked about the Dome of the Rock and the Al-Aqsa Mosque
 * apart. The answers are the curate dialog's own calls (`ReplacementSection`);
 * the last one steps the card aside.
 */

import { Card, CardContent, Link, Stack, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import { placeInSentence } from '@tyr/shared/commemorates';
import { sayReplacedBy, takeReplacedByOff } from '../../api/parts';
import { queryKeys } from '../../api/queryKeys';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { sinceYear } from '../shared/noLongerWords';
import { SentenceWithPlaces } from '../shared/PlaceTitle';
import { propertyWords, wikidataPage } from './fieldRowWords';
import { ItemHeader } from './queueCard';
import { ReviewPlaceLink } from './ReviewPlaceLink';
import { SAID } from './selection/answerWords';

type OnDone = (message?: string) => void;
type Proposal = NonNullable<ReviewQueueItem['successor_proposals']>[number];

export function SuccessorsCard({ item, onDone }: { item: ReviewQueueItem; onDone: OnDone }) {
  const proposals = item.successor_proposals ?? [];
  return (
    <Card variant="outlined">
      <CardContent>
        <ItemHeader item={item} />
        <Stack spacing={3}>
          {proposals.map(proposal => (
            <Question key={proposal.id} item={item} proposal={proposal} settles={proposals.length === 1} onDone={onDone} />
          ))}
        </Stack>
      </CardContent>
    </Card>
  );
}

/** One pair's question. With another still asked the card stays (`settles` false). */
function Question({ item, proposal, settles, onDone }: {
  item: ReviewQueueItem; proposal: Proposal; settles: boolean; onDone: OnDone;
}) {
  const queryClient = useQueryClient();
  const answer = useReviewAnswer({ placeId: item.id, onDone, scope: `successor:${proposal.id}` });
  const [gone, successor] = [placeInSentence(item.name), placeInSentence(proposal.name)];
  const since = sinceYear(proposal);
  const press = (yes: boolean) => answer.press({
    said: settles ? SAID.saved : undefined,
    send: () => (yes ? sayReplacedBy : takeReplacedByOff)(item.id, proposal.id),
    outcome: () => `${placeInSentence(proposal.name, 'start')} ${yes ? 'stands' : 'does not stand'} where ${gone} stood`,
    onSaved: () => queryClient.invalidateQueries({ queryKey: queryKeys.experience.one(proposal.id) }),
  });
  return (
    <Stack spacing={1}>
      <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>
        <SentenceWithPlaces sentence={`Does ${successor} stand where ${gone} stood?`} names={[proposal.name, item.name]} />
      </Typography>
      {/* Underlined, since a link inside a sentence is not told from its words by colour. */}
      <Typography variant="body2" sx={{ '& a': { textDecoration: 'underline' } }}>
        See <ReviewPlaceLink place={proposal} />{since ? `, there since ${since}` : ''}. Wikidata says so in{' '}
        <Link href={wikidataPage(proposal.item, proposal.property)} target="_blank" rel="noopener noreferrer">
          {propertyWords(proposal.property)}
        </Link>.
      </Typography>
      <Typography variant="body2" color="text.secondary">
        After a yes, each card names the other. A visit to one is not a visit to the other.
      </Typography>
      <AnswerRefusal reason={answer.refusal} />
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <AnswerButton variant="contained" busy={answer.busy} aria-label={`Yes, ${successor} stands there`} onClick={() => press(true)}>
          Yes, it stands there
        </AnswerButton>
        <AnswerButton variant="outlined" busy={answer.busy} aria-label={`No, ${successor} does not stand there`} onClick={() => press(false)}>
          No, it does not
        </AnswerButton>
      </Stack>
    </Stack>
  );
}
