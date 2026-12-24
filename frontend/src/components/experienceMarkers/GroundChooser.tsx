/**
 * A click on a place's outline or line selects the place (#2652), and a click
 * where outlines overlap asks which (#2776): Red Square lies inside the
 * Kremlin and Red Square's World Heritage outline, and a click on the square
 * opens a small menu at the pointer naming both, smallest first. Picking one
 * selects it; Escape or a click outside closes the menu and selects nothing.
 *
 * One component for both maps, handed the map the way the ground's credit is
 * (`GroundCredit`): Map mode renders it beside its sources, Discover beside its
 * map. A pin, a dot or a bubble drawn over the ground answers its own click
 * (`groundsUnderPointer`).
 */

import { useEffect, useRef, useState } from 'react';
import { Box, ListItemText, Menu, MenuItem, Typography } from '@mui/material';
import type * as maplibregl from 'maplibre-gl';
import { groundsUnderPointer, type GroundUnder } from './groundPointer';
import { POINTER_LAYERS } from './markerUnderPointer';
import { PlaceTitleLine } from '../shared/PlaceTitle';
import type { PlaceHere } from '../../hooks/useHoverContext';

interface GroundChooserProps {
  map: maplibregl.Map | null | undefined;
  /** A click on one place's ground: what its pin's click does; `locationId` names one of the object's places. */
  open: (experienceId: number, locationId: number | null) => void;
  /** A place picked from the menu; `open` where the map has no other answer. */
  choose?: (experienceId: number, locationId: number | null) => void;
  /** The layers drawn over the grounds that answer a click themselves; a stable array. */
  above?: readonly string[];
}

/** Where the menu stands, in the page's coordinates, and what it offers. */
interface Asked {
  left: number;
  top: number;
  places: GroundUnder[];
}

export function GroundChooser({ map, open, choose, above = POINTER_LAYERS }: GroundChooserProps) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const chooseRef = useRef(choose ?? open);
  chooseRef.current = choose ?? open;

  useEffect(() => {
    if (!map) return undefined;
    const onClick = (e: maplibregl.MapMouseEvent) => {
      const places = groundsUnderPointer(map, e.point, above);
      if (places.length === 1) {
        openRef.current(places[0].experienceId, places[0].locationId ?? null);
      } else if (places.length > 1) {
        setAsked({ left: e.originalEvent.clientX, top: e.originalEvent.clientY, places });
      }
    };
    map.on('click', onClick);
    return () => { map.off('click', onClick); };
  }, [map, above]);

  const close = () => setAsked(null);
  return (
    <Menu
      open={asked !== null}
      onClose={close}
      anchorReference="anchorPosition"
      anchorPosition={asked ? { top: asked.top, left: asked.left } : undefined}
      slotProps={{ list: { dense: true, 'aria-label': 'Places here' } }}
    >
      {asked?.places.map(place => (
        <MenuItem
          key={place.placeId}
          onClick={() => { close(); chooseRef.current(place.experienceId, place.locationId ?? null); }}
          sx={{ gap: 1, maxWidth: 320 }}
        >
          <PlaceSwatch color={place.color} />
          <ListItemText
            primary={<PlaceTitleLine name={place.name} component="span" variant="inherit" />}
            secondary={place.kindName}
            slotProps={{ primary: { noWrap: true }, secondary: { noWrap: true } }}
          />
        </MenuItem>
      ))}
    </Menu>
  );
}

/** The mark the place has on the map: ink, green where the traveller has been, red while it is open. */
export function PlaceSwatch({ color }: { color: string }) {
  return (
    <Box
      component="span"
      aria-hidden
      sx={{
        display: 'inline-block', flexShrink: 0, width: 10, height: 10, borderRadius: '50%',
        bgcolor: color, border: 1.5, borderColor: 'common.white', boxShadow: '0 0 0 1px rgba(0,0,0,0.25)',
      }}
    />
  );
}

/** How many places the hover card names before it says how many more there are. */
export const PLACES_LISTED = 5;

/**
 * The hover card's body where the pointer is over several grounds: each place
 * with its colour, its name and its kinds, smallest first, then how many more,
 * then what a click does. Both maps' hover cards draw it.
 */
export function GroundPlacesList({ places }: { places: ReadonlyArray<PlaceHere> }) {
  const listed = places.slice(0, PLACES_LISTED);
  const more = places.length - listed.length;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      {listed.map(place => (
        <Box key={`${place.experienceId}-${place.locationId ?? ''}`} sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
          <PlaceSwatch color={place.color} />
          <Box sx={{ minWidth: 0 }}>
            <PlaceTitleLine name={place.name} variant="subtitle2" sx={{ fontWeight: 700, lineHeight: 1.2 }} />
            {place.kindName && (
              <Typography variant="caption" component="div" sx={{ color: 'text.secondary', lineHeight: 1.2 }} noWrap>
                {place.kindName}
              </Typography>
            )}
          </Box>
        </Box>
      ))}
      {more > 0 && (
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          and {more.toLocaleString()} more
        </Typography>
      )}
      <Typography variant="caption" sx={{ color: 'text.secondary', fontStyle: 'italic' }}>
        Click to choose one
      </Typography>
    </Box>
  );
}
