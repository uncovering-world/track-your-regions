/**
 * A person over their places in Famous people's places (#3462): their
 * portrait, the name, who they were, and with several places how many and the chevron that folds them.
 * With one place it is a heading and no control, since there is nothing to fold.
 *
 * A person with several places in the region has a button that shows them all on the map (`useShownPerson`).
 * It lies over the gap the head leaves before the chevron, a control beside the fold and never inside it.
 *
 * It says that the person is known worldwide while the list holds everybody,
 * once for all their rows. A list narrowed to such people says so by its box.
 *
 * The portrait lies over the head and beside its words, never inside the
 * control: its © is a button of its own. A click anywhere else on it falls
 * through to the head.
 */

import { Box, IconButton, ListItemButton, Tooltip, Typography } from '@mui/material';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import MapIcon from '@mui/icons-material/MapOutlined';
import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import type { PersonPortrait as Portrait } from '../../api/experiences';
import type { PersonGroup } from '../../utils/personRows';
import { plural } from '../../utils/plural';
import { KnownWorldwideChip } from '../shared/KnownWorldwideChip';
import { whoWords } from '../shared/lifeWords';
import { PersonPortrait, PORTRAIT_SIZE } from '../shared/PersonPortrait';
import { foldsPlaces } from './utils';

interface PersonHeaderProps {
  person: PersonGroup;
  /** Their portrait, off the region's list; none where they have none. */
  portrait: Portrait | undefined;
  expanded: boolean;
  onToggle: (qid: string) => void;
  /** Whether the map shows their places together; null for somebody it is not offered for. */
  isOnMap: boolean | null;
  onShowOnMap: (qid: string) => void;
  /** The list is narrowed to people known worldwide. */
  worldwideOnly: boolean;
}

/** Where the words begin: past the portrait. The person's places begin there too, so the eye reads one group. */
export const PAST_PORTRAIT = `${PORTRAIT_SIZE + 12}px`;
/** `rowHeight` sums the head's height from this, the portrait and the two lines below. The line is over the head, so nothing parts a person from their places. */
const HEAD = {
  pl: PAST_PORTRAIT, pr: 0, py: 1, gap: 1, minHeight: 8 + PORTRAIT_SIZE + 8 + 1,
  display: 'flex', alignItems: 'center', borderTop: '1px solid', borderColor: 'divider',
} as const;
/** The portrait over the head's left end: it takes no click but on its credit. */
const OVER_HEAD = {
  position: 'absolute', left: 0, top: 0, bottom: 0, display: 'flex', alignItems: 'center', pointerEvents: 'none', '& button': { pointerEvents: 'auto' },
} as const;

const CHEVRON = 20;
const MAP_BUTTON = 44;
/** The map button before the chevron, in the gap the head keeps for it. */
const BEFORE_CHEVRON = { position: 'absolute', right: CHEVRON + 4, top: 0, bottom: 0, display: 'flex', alignItems: 'center' } as const;

export function PersonHeader({ person, portrait, expanded, onToggle, isOnMap, onShowOnMap, worldwideOnly }: PersonHeaderProps) {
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
  const gap = isOnMap !== null && <Box sx={{ flexShrink: 0, width: MAP_BUTTON - 8 }} />;
  return (
    <Box sx={{ position: 'relative' }}>
      {folds ? (
        <ListItemButton onClick={() => onToggle(person.qid)} aria-expanded={expanded} sx={HEAD}>
          {words}
          <Typography variant="caption" color="text.secondary" sx={{ flexShrink: 0 }}>{plural(person.places.length, 'place')}</Typography>
          {gap}
          {expanded ? <ExpandLess fontSize="small" color="action" /> : <ExpandMore fontSize="small" color="action" />}
        </ListItemButton>
      ) : <Box sx={HEAD}>{words}{gap}{gap && <Box sx={{ flexShrink: 0, width: CHEVRON }} />}</Box>}
      <Box sx={OVER_HEAD}><PersonPortrait name={person.name} portrait={portrait} /></Box>
      {isOnMap !== null && (
        <Box sx={BEFORE_CHEVRON}>
          <Tooltip title={`Show ${person.name}'s places on the map`}>
            <IconButton
              aria-pressed={isOnMap}
              onClick={() => onShowOnMap(person.qid)}
              sx={{ width: MAP_BUTTON, height: MAP_BUTTON }}
            >
              <Box component="span" sx={{ display: 'grid', placeItems: 'center', width: 30, height: 30, borderRadius: '50%', ...(isOnMap && { bgcolor: 'primary.main', color: 'primary.contrastText' }) }}>
                <MapIcon sx={{ fontSize: 20 }} />
              </Box>
            </IconButton>
          </Tooltip>
        </Box>
      )}
    </Box>
  );
}
