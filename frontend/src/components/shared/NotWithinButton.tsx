/**
 * A curator's no to a place lying within another (#2125), on the place's own
 * card, beside the line that says it: the Alexander Column "Stands on Palace
 * Square". What lies within what is derived from where the places are drawn,
 * and a drawing can be wrong on the ground: a statue pinned inside a temple
 * complex's outline that stands outside its walls. The no keeps the pair from
 * being derived again until it is taken back from the place's history.
 * Loaded only where the read says the caller may give the no, a curator
 * whose scope reaches both places (`LiesWithinLines`), so a visitor's card
 * and a curator's outside that scope carry none of it.
 */

import { Alert, Box, Button, Typography } from '@mui/material';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ExperienceDetail } from '../../api/experiences';
import { refuseLiesWithin } from '../../api/curation';
import { queryKeys } from '../../api/queryKeys';
import { invalidateExperiences } from '../../utils/queryInvalidation';
import { NamedPlace } from './PlaceTitle';

type Outer = ExperienceDetail['lies_within'][number];

/** How the place lies in the other, as the geometry says it. */
const BASIS_WORDS: Record<Outer['basis'], string> = {
  point: 'Its point is inside the outline of',
  outline: 'Its outline is inside the outline of',
  line: 'Its line is inside the outline of',
};

export default function NotWithinButton({ placeId, outer }: { placeId: number; outer: Outer }) {
  const queryClient = useQueryClient();
  const refuse = useMutation({
    mutationFn: () => refuseLiesWithin(placeId, outer.id),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.experience.curationLogAll });
      invalidateExperiences(queryClient, { experienceId: placeId });
      // The outer place's card lists the inner one under "Within it".
      queryClient.invalidateQueries({ queryKey: queryKeys.experience.one(outer.id) });
    },
  });
  return (
    <Box sx={{ mt: -1, mb: 1.5 }}>
      <Typography variant="caption" color="text.secondary">
        {BASIS_WORDS[outer.basis]} <NamedPlace name={outer.name} />.
      </Typography>
      <Button size="small" sx={{ ml: 1 }} disabled={refuse.isPending} onClick={() => refuse.mutate()}>
        {outer.square ? 'Not on it' : 'Not within it'}
      </Button>
      {refuse.isError && <Alert severity="error" sx={{ py: 0, mt: 0.5 }}>{(refuse.error as Error).message}</Alert>}
    </Box>
  );
}
