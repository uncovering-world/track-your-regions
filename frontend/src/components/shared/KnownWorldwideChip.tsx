/**
 * Says that a famous person's marker names somebody known all over the world
 * (ADR-0277 decision 2): one of the 500 people read about in nearly every part
 * of it, such as Ada Lovelace. A marker of a person honoured near their
 * birthplace alone carries nothing.
 *
 * It states how widely the person is known and praises nobody, since Stalin
 * is among the 500. "Person", because the plaque itself is known to few. It is
 * a fact about a person and never the *iconic* of a work (ADR-0225), so it has
 * neither that badge's word nor its colour.
 *
 * A place in several kinds says it in Famous people's places alone (`ofKnownWorldwide`).
 *
 * On a list's row it is sized as the marks beside it (`TreasuresInsideChip`).
 * On a card it is sized as the type's chip, takes focus, and a tap opens its
 * help, which on a row would open the card.
 */

import { Chip, Tooltip } from '@mui/material';
import PublicIcon from '@mui/icons-material/Public';
import { WORLD_LIST_SIZE } from '@tyr/shared/commemorates';
import type { Experience } from '../../api/experiences';
import { ofKnownWorldwide } from '../../utils/typeChoices';

const LABEL = 'Person known worldwide';
const MEANING = `Names one of the ${WORLD_LIST_SIZE} people read about in nearly every part of the world`;

export function KnownWorldwideChip({ place, on }: {
  place: Pick<Experience, 'kind_id' | 'person_known_worldwide'>;
  on: 'row' | 'card';
}) {
  if (!ofKnownWorldwide(place)) return null;
  const onCard = on === 'card';
  return (
    <Tooltip title={MEANING} describeChild {...(onCard ? { enterTouchDelay: 0, leaveTouchDelay: 5000 } : {})}>
      <Chip
        size="small"
        variant="outlined"
        icon={<PublicIcon aria-hidden="true" sx={onCard ? undefined : { fontSize: '0.75rem !important' }} />}
        label={LABEL}
        {...(onCard ? { tabIndex: 0 } : {})}
        sx={onCard ? undefined : {
          height: 18,
          fontSize: '0.6rem',
          fontWeight: 700,
          flexShrink: 0,
          '& .MuiChip-label': { px: 0.5 },
          '& .MuiChip-icon': { ml: 0.25, mr: 0 },
        }}
      />
    </Tooltip>
  );
}
