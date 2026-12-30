/**
 * One place inside an open card.
 *
 * Memoised, and it subscribes to the hover itself — the two together are the
 * point of it existing. Passed down as a prop, the hovered place travelled
 * through the card, so the card re-rendered to deliver it and every place in it
 * re-rendered to receive it: for the Historic Centre of Saint Petersburg, 112 MUI
 * `ListItem`s with their emotion styling on every mouse move between rows.
 * Profiled in the browser on that card, one hover re-rendered 1489 fibers and
 * blocked the main thread for 600-860 ms. Reading the store here instead, the
 * pointer moving between two places re-renders those two rows.
 *
 * The remaining props are chosen so the memo can hold: `visited` rather than the
 * lookup function, and callbacks the card keeps stable. `onHover` takes the id
 * back so the card does not have to bind a new closure per row on every render —
 * a bound closure is a new prop, and a new prop is the re-render this exists to
 * stop.
 */

import { memo } from 'react';
import { useHoverSelector } from '../../hooks/useHoverContext';
import { Box, ListItem, ListItemIcon, ListItemText, Checkbox, IconButton, Tooltip } from '@mui/material';
import LocationIcon from '@mui/icons-material/LocationOn';
import FixPlaceIcon from '@mui/icons-material/EditLocationAlt';
import { locationLabel, pointFullName, pointOfRow } from '../../utils/locationLabel';
import { CopyNameButton } from '../shared/CopyButton';
import { OpenInMapsLink } from '../shared/OpenInMapsLink';
import { PointArticleLink } from '../shared/PointArticleLink';
import { ApproximateLocationNote } from '../shared/ApproximateLocationNote';
import type { ExperienceLocation } from '../../api/experiences';
import { claimLabel } from '../../utils/placeClaims';
import { resolveLocationColor } from './utils';
import { LazyVisitDateLine } from '../shared/lazyVisitTrips';
import { pinRowKey } from '../shared/visitRemovals';

/**
 * A row's second line: what it says already (a curator's claim, or where a
 * place outside the region lies), and the word that the source placed the
 * point only roughly unless a curator placed it (#1912). A name corrected
 * leaves the point as rough as it was.
 */
function withApproximate(said: string | null, location: LocationRowData) {
  const placed = location.curatedFields?.includes('location') ?? false;
  const rough = !placed && location.approximate ? <ApproximateLocationNote reason={location.approximate} compact /> : null;
  if (!rough) return said ?? undefined;
  return said ? <>{said} · {rough}</> : rough;
}

/** What a row needs of a pin — the card's own display shape, not the API's. `id` is the pin's place. */
export interface LocationRowData {
  id: number;
  name: string | null;
  /** The source's reference, which names a part the source left unnamed (#1268). */
  externalRef: string | null;
  isVisited: boolean;
  /** Where it is, for the dialog a curator corrects it in. */
  latitude: number;
  longitude: number;
  /** The fields a curator has claimed on the place, so the row can say it is corrected. */
  curatedFields?: string[];
  /** The place has a picture of its own (#1270), which the "with a photo" filter keeps (#1271). */
  hasPicture?: boolean;
  /** Why the source placed it only roughly, which the row says (#1912). */
  approximate?: ExperienceLocation['approximate'];
  /** The part's own Wikipedia article, which the row links (#1963). */
  articleUrl?: string | null;
}

interface LocationRowProps {
  location: LocationRowData;
  /** The object the place belongs to, which its copied full name begins with (#1268). */
  objectName: string;
  showCheckbox: boolean;
  /** A visit write is on its way: the checkbox waits for it, so a tick never races a bulk write (#2120). */
  checkboxDisabled?: boolean;
  /** Out-of-region places are shown dimmed, are not hoverable, and carry a path. */
  outOfRegion?: boolean;
  /**
   * Where the place is, under its name: an out-of-region place's path, and a
   * cast's where it stands outside the region, which is ticked like any other
   * (ADR-0232 decision 4): Maman's cast in Ottawa on Spain's list.
   */
  regionPath?: string | null;
  onHover: (locationId: number) => void;
  onVisitedToggle: (locationId: number, isVisited: boolean) => void;
  registerRef: (locationId: number, element: HTMLElement | null) => void;
  /**
   * Offered to a curator: opens this place where it can be corrected. One stable
   * function per card, never a closure per row — the row is memoised and a fresh
   * prop on every render is the re-render this file exists to stop.
   */
  onCorrect?: (location: LocationRowData) => void;
  /** Opens this place on a card of its own (#1271): one stable function per card, like `onCorrect`. */
  onOpen?: (pointId: number, pointName: string) => void;
}

/**
 * What opening a row needs. The mouse may click anywhere on the row but on a
 * control in its secondary action — the copy, the correction and the visited
 * box answer for their own press. The keyboard and assistive technology reach
 * it through the place's name alone, which is the button: a row that were the
 * button would hold those three controls inside it, and a button's children
 * are presentational, so they would stop being announced.
 */
function openHandlers(open: (() => void) | null) {
  if (!open) return { row: {}, name: {} };
  return {
    row: {
      onClick: (event: React.MouseEvent) => {
        if ((event.target as HTMLElement).closest('.MuiListItemSecondaryAction-root')) return;
        open();
      },
    },
    name: {
      role: 'button',
      tabIndex: 0,
      onKeyDown: (event: React.KeyboardEvent) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          open();
        }
      },
    },
  };
}

/**
 * The row's actions take their own width in its line, so a long name wraps
 * beside them instead of running under them (#2840). `secondaryAction` puts
 * them out of the flow and keeps 48 px for them, the width of one button; the
 * row holds an article link and three or four buttons, which a name such as
 * "Großsiedlung Siemensstadt (Ringsiedlung)" reaches at desktop width. Hidden
 * buttons keep their width, so a row does not reflow under the pointer.
 */
const INLINE_ACTIONS = {
  pr: 2,
  '& .MuiListItemSecondaryAction-root': { position: 'static', transform: 'none', flexShrink: 0, ml: 1 },
} as const;

/** A dimmed row is pointed at only where it opens. */
function dimmedCursor(opener: ReturnType<typeof openHandlers>): 'pointer' | 'default' {
  return 'onClick' in opener.row ? 'pointer' : 'default';
}

function LocationRowComponent({
  location, objectName, showCheckbox, checkboxDisabled = false, outOfRegion, regionPath,
  onHover, onVisitedToggle, registerRef, onCorrect, onOpen,
}: LocationRowProps) {
  const point = pointOfRow(location);
  const fullName = pointFullName(objectName, point);
  const label = locationLabel(point);
  const opener = openHandlers(onOpen ? () => onOpen(location.id, label) : null);
  // One boolean, so this row re-renders only when the pointer arrives at or
  // leaves it. An out-of-region place is not hoverable and is drawn dimmed, so it
  // selects a constant false and never re-renders for a hover at all.
  const hovered = useHoverSelector(s => !outOfRegion && s.hoveredLocationId === location.id);

  if (outOfRegion) {
    return (
      <Box
        component="li"
        sx={{ listStyle: 'none' }}
        ref={(el: HTMLElement | null) => registerRef(location.id, el)}
      >
        <ListItem
          component="div"
          dense
          {...opener.row}
          sx={{
            ...INLINE_ACTIONS,
            py: 0.5, opacity: 0.4, bgcolor: 'background.shade100', cursor: dimmedCursor(opener),
            '& .place-fix, & .place-copy, & .place-maps': { opacity: 0, transition: 'opacity 0.15s ease' },
            '&:hover .place-fix, &:focus-within .place-fix, &:hover .place-copy, &:focus-within .place-copy, &:hover .place-maps, &:focus-within .place-maps, & .place-maps[aria-expanded="true"], & .place-maps:has([aria-expanded="true"])': { opacity: 1 },
            // A touch screen has no hover to reveal them: the row's actions stay shown there.
            '@media (hover: none)': { '& .place-fix, & .place-copy, & .place-maps': { opacity: 1 } },
          }}
          // A place outside the region is still a place a curator is looking at,
          // and a place a reader may want the name of.
          secondaryAction={(
            <Box sx={{ display: 'flex', alignItems: 'center' }}>
              <PointArticleLink href={location.articleUrl} name={label} />
              <CopyNameButton fullName={fullName} className="place-copy" />
              <OpenInMapsLink point={location} label={fullName} compact className="place-maps" />
              {onCorrect && <FixPlaceButton location={location} onCorrect={onCorrect} />}
            </Box>
          )}
        >
          <ListItemIcon sx={{ minWidth: 28 }}>
            <LocationIcon fontSize="small" color="disabled" />
          </ListItemIcon>
          <ListItemText
            primary={label}
            // An empty path is a place whose group already says where it is
            // (#1271); a point placed only roughly says so beside it (#1912).
            secondary={withApproximate(regionPath ?? 'Outside region', location)}
            slotProps={{
              primary: { variant: 'body2', sx: { color: 'text.disabled' }, ...opener.name },
              secondary: { variant: 'caption', sx: { fontSize: '0.65rem' } },
            }}
          />
        </ListItem>
      </Box>
    );
  }

  return (
    // An `li`, because the `List` around these renders a `ul` and a bare `div`
    // is a child it may not have. The `ListItem` inside is the `div`, so the
    // list reads as one item per place to anything speaking the page aloud.
    <Box
      component="li"
      sx={{ listStyle: 'none' }}
      ref={(el: HTMLElement | null) => registerRef(location.id, el)}
    >
      <ListItem
        component="div"
        dense
        sx={{
          ...INLINE_ACTIONS,
          py: 0.5,
          // `action.hover`, not `primary.100`: this theme defines
          // `palette.primary.main` alone, so `primary.100` resolved to nothing
          // and a place hovered *from the map* got no background at all — while
          // the same row under the pointer got one from the `&:hover` below.
          // The two hovers mean the same thing and now look the same.
          bgcolor: hovered ? 'action.hover' : 'transparent',
          cursor: 'pointer',
          '&:hover': { bgcolor: 'action.hover' },
          transition: 'background-color 0.15s ease',
          // The curator's action lives in the row's own line and shows for the
          // row under the pointer, the one holding keyboard focus, or the one lit
          // from the map — thirty rows do not carry thirty pencils. Opacity, not
          // display: the button stays in the tab order, which is what reveals it.
          '& .place-fix, & .place-copy, & .place-maps': { opacity: hovered ? 1 : 0, transition: 'opacity 0.15s ease' },
          '&:hover .place-fix, &:focus-within .place-fix, &:hover .place-copy, &:focus-within .place-copy, &:hover .place-maps, &:focus-within .place-maps, & .place-maps[aria-expanded="true"], & .place-maps:has([aria-expanded="true"])': { opacity: 1 },
          // A touch screen has no hover to reveal them: the row's actions stay shown there.
          '@media (hover: none)': { '& .place-fix, & .place-copy, & .place-maps': { opacity: 1 } },
        }}
        onMouseEnter={() => onHover(location.id)}
        {...opener.row}
        secondaryAction={
          (
            <Box sx={{ display: 'flex', alignItems: 'center' }}>
              <PointArticleLink href={location.articleUrl} name={label} />
              <CopyNameButton fullName={fullName} className="place-copy" />
              <OpenInMapsLink point={location} label={fullName} compact className="place-maps" />
              {onCorrect && <FixPlaceButton location={location} onCorrect={onCorrect} />}
              {showCheckbox && (
                <Checkbox
                  edge="end"
                  checked={location.isVisited}
                  disabled={checkboxDisabled}
                  size="small"
                  onChange={() => onVisitedToggle(location.id, location.isVisited)}
                  inputProps={{ 'aria-label': `I have been to ${label}` }}
                  sx={{ '&.Mui-checked': { color: 'success.main' } }}
                />
              )}
            </Box>
          )
        }
      >
        <ListItemIcon sx={{ minWidth: 28 }}>
          <LocationIcon fontSize="small" color={hovered ? 'primary' : 'action'} />
        </ListItemIcon>
        <ListItemText
          primary={label}
          // "pin corrected" under the name where a curator has moved it: without
          // the word, a pin somebody put there reads as the source's. Else the
          // word that the source placed it only roughly (#1912), which a curator's
          // placement clears.
          secondary={withApproximate(
            [regionPath, claimLabel(location.curatedFields)].filter(Boolean).join(' · ') || null, location,
          )}
          slotProps={{
            primary: {
              ...opener.name,
              variant: 'body2',
              sx: {
                textDecoration: location.isVisited ? 'line-through' : 'none',
                color: resolveLocationColor(hovered, location.isVisited),
                fontWeight: hovered ? 600 : 400,
              },
            },
            secondary: { variant: 'caption' },
          }}
        />
      </ListItem>
      {showCheckbox && <LazyVisitDateLine at={pinRowKey(location.id)} />}
    </Box>
  );
}

/**
 * The way into the correction dialog from a place's row, for a curator.
 *
 * Named for the place: a list of thirty bare pencil icons is a list a screen reader
 * cannot use. The closure is made here, inside the memoised row, where a fresh
 * function costs this row's render and nobody else's.
 */
function FixPlaceButton({ location, onCorrect }: {
  location: LocationRowData;
  onCorrect: (location: LocationRowData) => void;
}) {
  const label = `Fix ${locationLabel(pointOfRow(location))}`;
  return (
    <Tooltip title="Move or rename this place">
      <IconButton className="place-fix" size="small" aria-label={label} onClick={() => onCorrect(location)}>
        <FixPlaceIcon fontSize="small" />
      </IconButton>
    </Tooltip>
  );
}

export const LocationRow = memo(LocationRowComponent);
