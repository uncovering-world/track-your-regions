/**
 * The curate dialog's *What stood here before or after* (#3022, ADR-0351): a
 * curator says which place stands where this one stood, or which stood where
 * this one stands, picked from the catalogue by name or from those near it.
 * Said on either card, it shows on both, and *Remove* takes it off both. Each
 * is saved at once, never by Save Changes.
 */

import { useRef, useState } from 'react';
import { Alert, Box, Button, Divider, Stack, Typography } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ExperienceDetail } from '../../api/experiences';
import { sayReplacedBy, takeReplacedByOff } from '../../api/parts';
import { queryKeys } from '../../api/queryKeys';
import { PartSearch } from '../curation/parts/PartSearch';
import { sinceYear, stoodYears } from './noLongerWords';
import { NamedPlace } from './PlaceTitle';

/** Which of the two is asked: the place that came after this one, or the one before it. */
type Side = 'after' | 'before';

const PROMPTS: Record<Side, string> = {
  after: 'Find the place that came after it',
  before: 'Find the place that stood there before',
};

export function ReplacementSection({ experienceId, name, detail, onAnswered }: {
  experienceId: number;
  name: string;
  /** The place's own read; none while it is on its way or failed, when the section waits. */
  detail: Pick<ExperienceDetail, 'replaced_by' | 'replaces'> | undefined;
  /** After a change landed: the caller refreshes what shows the place. */
  onAnswered: () => void;
}) {
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState<Side | null>(null);
  // The side last asked: closing its search gives the focus back to the button that opened it.
  const last = useRef<Side | null>(null);
  const act = useMutation({
    mutationFn: ({ side, other, remove }: { side: Side; other: number; remove: boolean }) => {
      const [gone, successor] = side === 'after' ? [experienceId, other] : [other, experienceId];
      return remove ? takeReplacedByOff(gone, successor) : sayReplacedBy(gone, successor);
    },
    onSuccess: () => setAsking(null),
    // A refusal says the card moved on, so what it shows is read again too.
    onSettled: (_data, _error, { other }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.curation.partCandidatesAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.experience.curationLogAll });
      queryClient.invalidateQueries({ queryKey: queryKeys.experience.one(other) });
      onAnswered();
    },
  });
  if (!detail) return null;
  const open = (side: Side) => {
    act.reset();
    last.current = side;
    setAsking(side);
  };
  const row = (side: Side, place: ExperienceDetail['replaces'][number]) => {
    const years = side === 'after' ? sinceYear(place) : stoodYears(place);
    return (
      <Stack key={`${side}-${place.id}`} direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
        <Typography variant="body2">
          {side === 'after' ? 'After it: ' : 'Before it: '}<NamedPlace name={place.name} />{years ? ` (${years})` : ''}
        </Typography>
        {place.may_remove && (
          <Button
            size="small" variant="text" disabled={act.isPending} aria-label={`Remove ${place.name}`}
            onClick={() => act.mutate({ side, other: place.id, remove: true })}
          >
            Remove
          </Button>
        )}
      </Stack>
    );
  };
  return (
    <>
      <Divider sx={{ my: 2 }} />
      <Typography variant="subtitle2">What stood here before or after</Typography>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
        For another place on the same spot. Each card names the other, and a visit to one is not a visit to the other.
      </Typography>
      <Stack spacing={1} sx={{ mt: 0.5 }}>
        {detail.replaces.map(place => row('before', place))}
        {detail.replaced_by.map(place => row('after', place))}
      </Stack>
      {act.isError && <Alert severity="error" sx={{ py: 0, mt: 1 }}>{(act.error as Error).message}</Alert>}
      {asking ? (
        <Box sx={{ mt: 1 }}>
          <PartSearch
            key={asking} experienceId={experienceId} selfName={name} role="stead" autoFocus pending={act.isPending}
            prompt={PROMPTS[asking]} chooseLabel={asking === 'after' ? 'Came after it' : 'Stood there before'}
            onChoose={candidate => act.mutate({ side: asking, other: candidate.place.id, remove: false })}
          />
          <Button size="small" sx={{ mt: 1 }} disabled={act.isPending} onClick={() => setAsking(null)}>Cancel</Button>
        </Box>
      ) : (
        <Stack direction="row" spacing={1} sx={{ mt: 0.5 }} flexWrap="wrap" useFlexGap>
          <Button size="small" disabled={act.isPending} autoFocus={last.current === 'before'} onClick={() => open('before')}>+ What stood here before</Button>
          <Button size="small" disabled={act.isPending} autoFocus={last.current === 'after'} onClick={() => open('after')}>+ What came after it</Button>
        </Stack>
      )}
    </>
  );
}
