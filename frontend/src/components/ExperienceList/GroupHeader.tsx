/**
 * One kind heading in the experience list: its name, its count, and the
 * curator's way to add an object under it.
 *
 * Split out of `ExperienceList` when the view filter (#553) gave the count a
 * second number and pushed that file past the 800-line rule in
 * `docs/tech/development-guide.md`. Presentational: every piece of state it
 * reads and every handler it calls belongs to the list.
 */

import { Box, Chip, ListItem, ListItemButton, ListItemText, Typography, Tooltip, IconButton } from '@mui/material';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import AddIcon from '@mui/icons-material/Add';
import type { ExperienceGroupLike } from './utils';
import type { Narrowing, NarrowingOffer } from '../../utils/typeChoices';
import { typeLabelFor } from '../../utils/experienceTypes';
import { KnownWorldwideSwitch } from '../shared/KnownWorldwideSwitch';
import { OsmCreditLink } from '../shared/OsmCreditLink';
import { showsMapAddress } from '../../utils/personRows';

interface GroupHeaderProps {
  group: ExperienceGroupLike;
  expanded: boolean;
  onToggle: () => void;
  /**
   * How many the kind holds in the whole region, or null when the list is
   * not filtering — where it would only repeat the number already printed.
   */
  regionTotal: number | null;
  canAdd: boolean;
  onAdd: () => void;
  /** What the kind's rows offer to narrow by, drawn under the header of an open group: a switch, and the types as chips. */
  offer?: NarrowingOffer;
  onNarrow?: (to: Narrowing) => void;
  /** The kind, whose own vocabulary labels a chip (`typeLabelFor`). */
  kindId?: number | null;
}

export function GroupHeader({
  group, expanded, onToggle, regionTotal, canAdd, onAdd, offer, onNarrow, kindId = null,
}: GroupHeaderProps) {
  // Both numbers while the view is filtering: "12 of 467" says what is here *and*
  // that the kind holds more, which one number cannot (#553).
  const shown = group.experiences.length;
  const count = regionTotal !== null && regionTotal > shown ? `${shown} of ${regionTotal}` : `${shown}`;
  // The row's name as it is: since migration 045 no source row starts with
  // "Top ", so "Add new art museums" needs nothing stripped (#818).
  const addLabel = `Add new ${group.kindName.toLowerCase()}`;

  const header = (
    <ListItem
      component="div"
      disablePadding
      sx={{ bgcolor: 'background.shade100', '&:hover': { bgcolor: 'background.shade200' } }}
    >
      {/* A button, not a `div` with an `onClick`: this is the control that opens
          and closes a kind, and on a `div` it cannot be reached by keyboard
          at all, nor does anything announce whether the group is open. The add
          button stays outside it — a button inside a button is invalid, and its
          click must not toggle the group.

          No `aria-controls`: the rows of an expanded group are absolutely
          positioned siblings produced by the virtualiser, not children of one
          element, so there is no id to point at. A reference to nothing is worse
          than none; `aria-expanded` alone still announces the state. */}
      <ListItemButton onClick={onToggle} aria-expanded={expanded}>
        <ListItemText
          primary={
            <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
              {group.kindName} ({count})
            </Typography>
          }
        />
        {/* Inside the button, not beside it: the chevron is the thing a reader
            aims at to open a kind, and as a sibling of the button it is
            inert — the button's `flexGrow` stops at the add button. That also
            leaves the two headers extracted from this file behaving alike. */}
        {expanded ? <ExpandLess /> : <ExpandMore />}
      </ListItemButton>
      {/* Per-source "+" button to create a new experience under this source */}
      {canAdd && (
        <Tooltip title={addLabel}>
          <IconButton
            size="small"
            aria-label={addLabel}
            onClick={(e) => {
              e.stopPropagation();
              onAdd();
            }}
            sx={{ mr: 0.5 }}
          >
            <AddIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
    </ListItem>
  );
  const narrows = offer && onNarrow && (offer.types.length > 0 || offer.worldwide !== null);
  const owesCredit = showsMapAddress(group.byPerson);
  if (!expanded || (!narrows && !owesCredit)) return header;
  return (
    <Box>
      {header}
      {narrows && <GroupNarrowing kindName={group.kindName} kindId={kindId} offer={offer} onNarrow={onNarrow} />}
      {/* Once over the rows, which show the addresses the map gave (ADR-0312, ADR-0059). */}
      {owesCredit && (
        <Typography variant="caption" color="text.secondary" component="div" sx={{ px: 2, py: 0.5 }}>
          <OsmCreditLink />
        </Typography>
      )}
    </Box>
  );
}

interface GroupNarrowingProps {
  kindName: string;
  kindId: number | null;
  offer: NarrowingOffer;
  onNarrow: (to: Narrowing) => void;
}

/**
 * An open group of several types narrows to one, as Discover's list does (#589):
 * the rows and the map's pins follow, and the choice resets with the region.
 */
function GroupNarrowing({ kindName, kindId, offer, onNarrow }: GroupNarrowingProps) {
  const { types, size, worldwide, total, active } = offer;
  const { type: activeType } = active;
  const onType = (type: string | null) => onNarrow({ ...active, type });
  return (
    <Box role="group" aria-label={`Narrow ${kindName}`}
      sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, px: 2, py: 0.75, borderBottom: '1px solid', borderColor: 'divider' }}>
      <KnownWorldwideSwitch count={worldwide} total={total} checked={active.worldwide} onChange={only => onNarrow({ ...active, worldwide: only })} />
      {types.length > 0 && <Chip size="small" label={`All ${size}`}
        variant={activeType === null ? 'filled' : 'outlined'} color={activeType === null ? 'primary' : 'default'}
        onClick={() => onType(null)} aria-pressed={activeType === null} />}
      {types.map(choice => (
        <Chip key={choice.type} size="small" label={`${typeLabelFor(kindId, choice.type)} ${choice.count}`}
          variant={activeType === choice.type ? 'filled' : 'outlined'}
          color={activeType === choice.type ? 'primary' : 'default'}
          onClick={() => onType(activeType === choice.type ? null : choice.type)}
          aria-pressed={activeType === choice.type} />
      ))}
    </Box>
  );
}
