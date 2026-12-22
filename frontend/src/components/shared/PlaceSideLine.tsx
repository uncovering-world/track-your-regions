/**
 * The question which side of a place the traveller was on (ADR-0219 decision
 * 5, #2892), in the form of the "Where in France were you?" line
 * (`RegionNarrowLine`): one line and a pop-up list of the regions the place
 * lies in, no more. The Øresund Bridge lies in Hovedstaden and Skåne, so a
 * tick on it paints neither until the traveller says.
 *
 * On a region's row (`named`) it asks with the place's name, "Øresund Bridge:
 * Hovedstaden or Skåne?", until a side is said, and goes then. On the place's
 * card it asks the same without the name, and once answered says where the
 * traveller was, "You were in Skåne.", with *Change*: its list marks the sides
 * said, and picking one takes it back (`onTakeBack`). Picking a side ticks
 * its region; two sides are two ticks. The list ends with *Both*, or *All
 * 10* for the reef, which ticks every side not yet said in one step: having
 * driven across, a traveller chooses both (#3041).
 *
 * A place in more regions than a sentence can name, the Great Barrier Reef in
 * ten, asks "which of its 10 regions" and lists them all.
 */

import { useState } from 'react';
import { Box, Button, Divider, ListItemIcon, ListItemText, Menu, MenuItem, Typography } from '@mui/material';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import CheckIcon from '@mui/icons-material/Check';
import { sideSaid, type PlaceWithSides } from '../../hooks/usePlaceSides';
import { placeInSentence } from '@tyr/shared/commemorates';

/** The most regions a question names in its sentence; more are counted, and named in the list. */
const NAMED_AT_MOST = 3;

/** "Hovedstaden or Skåne", "Cook, Isaac and Mackay": names joined as a sentence lists them. */
function joined(names: string[], last: 'or' | 'and'): string {
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} ${last} ${names[names.length - 1]}`;
}

/** The question, with the place's name on a region's row and without it on the place's card. */
export function sideQuestion(place: PlaceWithSides, named: boolean): string {
  const lead = placeInSentence(place.name, 'start');
  const names = place.sides.map(side => side.name);
  if (names.length > NAMED_AT_MOST) {
    const which = `which of its ${names.length} regions were you in?`;
    return named ? `${lead}: ${which}` : `${which[0].toUpperCase()}${which.slice(1)}`;
  }
  return named ? `${lead}: ${joined(names, 'or')}?` : `Which region were you in: ${joined(names, 'or')}?`;
}

/** Where the traveller said they were: "You were in Skåne.", or a count where the names are too many. */
export function sideAnswer(place: PlaceWithSides): string {
  const said = place.sides.filter(side => side.ticked).map(side => side.name);
  return said.length > NAMED_AT_MOST
    ? `You were in ${said.length} of its ${place.sides.length} regions.`
    : `You were in ${joined(said, 'and')}.`;
}

/** The list's last choice, every side at once: "Both" of two, "All 10" of the reef's ten. */
export function allSidesLabel(place: PlaceWithSides): string {
  return place.sides.length === 2 ? 'Both' : `All ${place.sides.length}`;
}

export function PlaceSideLine({ place, named, disabled, onPick, onTakeBack, canTakeBack }: {
  /** The place and the regions it lies in, each said or not. */
  place: PlaceWithSides;
  /** On a region's row, where the question names its place; on the place's own card it does not. */
  named: boolean;
  /** A visit write is on its way. */
  disabled: boolean;
  /** Tick the regions picked: the side the traveller was on, or every side not yet said. */
  onPick: (regionIds: number[]) => void;
  /** Untick a side said, from the place's card. */
  onTakeBack?: (regionId: number) => void;
  /**
   * Whether the side's own tick is the traveller's to take back: a side said
   * by a tick on a region under it, or in another view, is taken back there.
   */
  canTakeBack?: (regionId: number) => boolean;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const said = sideSaid(place);
  const question = sideQuestion(place, named);
  const unsaid = place.sides.filter(side => !side.ticked).map(side => side.id);
  const pick = (regionId: number, ticked: boolean) => {
    setAnchor(null);
    if (!ticked) onPick([regionId]);
    else onTakeBack?.(regionId);
  };

  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, py: 0.5, pl: named ? 2 : 0 }}>
      <Typography variant="body2">{said ? sideAnswer(place) : question}</Typography>
      <Button
        size="small"
        variant="outlined"
        endIcon={<ArrowDropDownIcon />}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={(e) => { e.stopPropagation(); setAnchor(e.currentTarget); }}
      >
        {said ? 'Change' : 'Choose a region'}
      </Button>
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={() => setAnchor(null)}
        onClick={(e) => e.stopPropagation()}
        slotProps={{ paper: { sx: { maxHeight: 320 } } }}
        MenuListProps={{ 'aria-label': question }}
      >
        {place.sides.map(side => (
          <MenuItem
            key={side.id}
            role="menuitemcheckbox"
            aria-checked={side.ticked}
            // A side said is taken back from the place's card alone, where its own tick is on it.
            disabled={side.ticked && !(onTakeBack && canTakeBack?.(side.id))}
            onClick={() => pick(side.id, side.ticked)}
          >
            {side.ticked && <ListItemIcon><CheckIcon fontSize="small" /></ListItemIcon>}
            <ListItemText inset={!side.ticked && said}>{side.name}</ListItemText>
          </MenuItem>
        ))}
        {unsaid.length > 1 && <Divider />}
        {unsaid.length > 1 && (
          <MenuItem onClick={() => { setAnchor(null); onPick(unsaid); }}>
            <ListItemText inset={said}>{allSidesLabel(place)}</ListItemText>
          </MenuItem>
        )}
      </Menu>
    </Box>
  );
}
