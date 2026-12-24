/**
 * A person over their places in Famous people's places (#3462): the name, who
 * they were, and with several places how many and the chevron that folds them.
 * With one place it is a heading and no control, since there is nothing to fold.
 *
 * It says that the person is known worldwide while the list holds everybody,
 * once for all their rows. A list narrowed to such people says so by its box.
 */

import { Box, ListItemButton, Typography } from '@mui/material';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import type { PersonGroup } from '../../utils/personRows';
import { plural } from '../../utils/plural';
import { KnownWorldwideChip } from '../shared/KnownWorldwideChip';
import { whoWords } from '../shared/lifeWords';
import { foldsPlaces } from './utils';

interface PersonHeaderProps {
  person: PersonGroup;
  expanded: boolean;
  onToggle: (qid: string) => void;
  /** The list is narrowed to people known worldwide. */
  worldwideOnly: boolean;
}

/** `rowEstimate` sums the head's height from this and the two lines below. */
const HEAD = { px: 2, py: 1, gap: 1, display: 'flex', alignItems: 'center', borderBottom: '1px solid', borderColor: 'divider' } as const;

export function PersonHeader({ person, expanded, onToggle, worldwideOnly }: PersonHeaderProps) {
  const folds = foldsPlaces(person);
  const words = (
    <Box sx={{ flex: 1, minWidth: 0 }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1, rowGap: 0.25 }}>
        <Typography variant="body2" component="div" sx={{ fontWeight: 700 }} {...(folds ? {} : { role: 'heading', 'aria-level': 3 })}>
          {person.name}
        </Typography>
        {person.worldwide && !worldwideOnly && <KnownWorldwideChip place={{ kind_id: FAMOUS_PEOPLES_PLACES_KIND_ID, person_known_worldwide: true }} on="row" />}
      </Box>
      {person.who !== null && (
        <Typography variant="caption" component="div" color="text.secondary" sx={{ lineHeight: 1.3 }}>{whoWords(person.who)}</Typography>
      )}
    </Box>
  );
  if (!folds) return <Box sx={HEAD}>{words}</Box>;
  return (
    <ListItemButton onClick={() => onToggle(person.qid)} aria-expanded={expanded} sx={HEAD}>
      {words}
      <Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0 }}>{plural(person.places.length, 'place')}</Typography>
      {expanded ? <ExpandLess fontSize="small" color="action" /> : <ExpandMore fontSize="small" color="action" />}
    </ListItemButton>
  );
}
