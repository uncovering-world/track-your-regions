/**
 * A place one kind's source stopped listing while another source still lists
 * it, and the one question that leaves: is it still of that kind? (#1264)
 *
 * The Capitoline Museums after a merge: the art-museum source goes on listing
 * them, the Archaeology run stopped finding them after a Wikidata
 * reclassification. The place has not gone anywhere — readers still see it —
 * so "no longer exists" is not offered here; that question is the place's own
 * card, once every source has stopped listing it. One card per place, with a
 * section per kind that lost it.
 */

import { useState } from 'react';
import {
  Typography, Card, CardContent, Stack, TextField,
} from '@mui/material';
import { setExperienceState } from '../../api/curation';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import type { SourceMembership } from '@tyr/shared/lifecycle';
import { formatDateTime } from '../../utils/dateFormat';
import { ItemHeader } from './queueCard';
import { CrowdingWayIn } from './crowding/CrowdingWayIn';
import { HeritageMissingAnswer } from './HeritageMissing';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { SAID } from './selection/answerWords';

type OnDone = (message?: string) => void;

export function KindMissingCard({ items, onDone }: { items: ReviewQueueItem[]; onDone: OnDone }) {
  return (
    <Card variant="outlined">
      <CardContent>
        <ItemHeader item={items[0]} kinds={items.length > 1 ? items : undefined} />
        <Stack spacing={2}>
          {items.map(item => (
            <KindSection key={`${item.id}:${item.membership_id ?? ''}`} item={item} settles={items.length === 1} onDone={onDone} />
          ))}
        </Stack>
      </CardContent>
    </Card>
  );
}

/** One kind's question. On a card of several kinds an answer leaves the others asked, so the card stays (`settles` false). */
function KindSection({ item, settles, onDone }: { item: ReviewQueueItem; settles: boolean; onDone: OnDone }) {
  // A World Heritage Site asks whether the List removed it, and on which day (#2648).
  if (item.list_kept_outside === true) {
    return (
      <Stack sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 2 }}>
        <HeritageMissingAnswer item={item} onDone={onDone} membershipId={item.membership_id ?? undefined} settles={settles} />
        <CrowdingWayIn item={item} />
      </Stack>
    );
  }
  return <ListedKindSection item={item} settles={settles} onDone={onDone} />;
}

function ListedKindSection({ item, settles, onDone }: { item: ReviewQueueItem; settles: boolean; onDone: OnDone }) {
  const [note, setNote] = useState('');
  const kind = item.kind_name;
  const seen = item.seen_in ?? [];
  const answer = useReviewAnswer({ placeId: item.id, onDone, scope: `kind:${item.membership_id ?? ''}` });
  const decide = (membership: SourceMembership, said: string) => answer.press({
    said: settles ? said : undefined,
    send: () => setExperienceState(item.id, {
      membership,
      note: note || undefined,
      membershipId: item.membership_id ?? undefined,
      // The kind as this card shows it, its flag included: a run that finds
      // the place again clears the flag, and taking it out of the kind then
      // would take out a place its source lists again.
      expected: { membership: item.source_membership, flagged: item.missing_since != null },
    }),
  });

  return (
    <Stack sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 2 }}>
      <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
        {kind}’s source no longer lists this place
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Last listed before {item.missing_since ? formatDateTime(item.missing_since) : 'an earlier run'}.
        {seen.length > 0 && ` Readers still see it under ${seen.join(', ')}.`}
      </Typography>
      <TextField
        size="small"
        fullWidth
        label="Note (optional)"
        helperText="Kept with your answer in this place’s curation history, and beside it in the kept-out list."
        value={note}
        onChange={(e) => setNote(e.target.value)}
        sx={{ mb: 2 }}
      />
      <AnswerRefusal reason={answer.refusal} />
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <AnswerButton variant="outlined" busy={answer.busy} onClick={() => decide('former', SAID.takenOut)}>
          No longer {kind} — take it out of that list
        </AnswerButton>
        <AnswerButton variant="text" busy={answer.busy} onClick={() => decide('present', SAID.stillListed)}>
          False alarm — it stays under {kind}
        </AnswerButton>
      </Stack>
      <CrowdingWayIn item={item} />
    </Stack>
  );
}
