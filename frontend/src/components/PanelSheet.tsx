import { useRef, type FocusEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Box } from '@mui/material';
import { nearestStop, stopAbove, stopBelow, SHEET_HEIGHT, SHEET_LEAST, sheetPixels, type SheetStop } from './sheetStops';

/** A finger that moved less than this pressed; it did not drag. */
const DRAG_FROM = 6;

/** How far ahead a flick carries the sheet, in milliseconds of its speed. */
const FLICK_MS = 180;

/** A finger still for longer than this before it lets go did not flick. */
const STILL_MS = 80;

/** What the sheet is dragged by, which is in view at every height. */
const ITS_TOP = '[data-sheet-grip], [data-panel-bar]';

interface PanelSheetProps {
  stop: SheetStop;
  onStop: (stop: SheetStop) => void;
  children: ReactNode;
}

/**
 * The map's panel as its width asks (ADR-0314): a column beside the map from the tablet's width, and
 * on a phone a sheet over it that stands at one of three heights. The sheet is dragged by its top,
 * the grip and the bar with the search, and the grip is a button too, for a press and the keyboard.
 */
export function PanelSheet({ stop, onStop, children }: PanelSheetProps) {
  const sheet = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; from: number; height: number; moved: boolean; y: number; at: number; speed: number } | null>(null);
  const frameHeight = () => sheet.current?.parentElement?.clientHeight ?? 0;

  const start = (event: PointerEvent<HTMLDivElement>) => {
    const element = sheet.current;
    const byItsTop = event.target instanceof Element && event.target.closest(ITS_TOP) !== null;
    if (!element || !byItsTop || !event.isPrimary || getComputedStyle(element).position !== 'absolute') return;
    drag.current = { id: event.pointerId, from: event.clientY, height: element.offsetHeight, moved: false, y: event.clientY, at: event.timeStamp, speed: 0 };
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const held = drag.current;
    const element = sheet.current;
    if (!held || !element || held.id !== event.pointerId) return;
    if (!held.moved) {
      // Let go outside the sheet, whose release never came here: a mouse that comes back drags nothing.
      if (event.buttons === 0) {
        drag.current = null;
        return;
      }
      if (Math.abs(event.clientY - held.from) < DRAG_FROM) return;
      held.moved = true;
      element.setPointerCapture(event.pointerId);
    }
    const since = Math.max(1, event.timeStamp - held.at);
    held.speed = (held.y - event.clientY) / since;
    held.y = event.clientY;
    held.at = event.timeStamp;
    const height = Math.min(sheetPixels('full', frameHeight()), Math.max(sheetPixels('low', frameHeight()), held.height + held.from - event.clientY));
    element.style.transition = 'none';
    element.style.height = `${height}px`;
  };
  const end = (event: PointerEvent<HTMLDivElement>) => {
    const held = drag.current;
    const element = sheet.current;
    drag.current = null;
    if (!held?.moved || !element) return;
    const height = element.offsetHeight + (event.type === 'pointercancel' || event.timeStamp - held.at > STILL_MS ? 0 : held.speed * FLICK_MS);
    element.style.transition = '';
    element.style.height = '';
    onStop(nearestStop(height, frameHeight()));
  };

  const byKey = (event: KeyboardEvent) => {
    if (event.key === 'ArrowUp') onStop(stopAbove(stop));
    else if (event.key === 'ArrowDown') onStop(stopBelow(stop));
    else return;
    event.preventDefault();
  };
  /** Typing needs the room the phone's keyboard takes from the screen, and the keyboard's focus is never on a row out of sight. */
  const showWhatIsFocused = (event: FocusEvent) => {
    const { target } = event;
    if (target instanceof HTMLInputElement && target.type === 'text') onStop('full');
    else if (stop === 'low' && target.matches(':focus-visible') && !target.closest(ITS_TOP)) onStop('half');
  };

  return (
    <Box
      ref={sheet}
      data-sheet={stop}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onFocus={showWhatIsFocused}
      sx={theme => ({
        minHeight: 0, display: 'flex', flexDirection: 'column', bgcolor: 'background.paper', borderColor: 'divider', borderStyle: 'solid',
        [theme.breakpoints.up('sm')]: { flex: '0 0 auto', width: 320, borderWidth: '0 1px 0 0' },
        [theme.breakpoints.up('md')]: { width: 'clamp(400px, 42vw, 640px)' },
        [theme.breakpoints.down('sm')]: {
          position: 'absolute', zIndex: 3, insetInline: 0, bottom: 0, height: SHEET_HEIGHT[stop], minHeight: SHEET_LEAST, maxHeight: '100%', overflow: 'hidden',
          borderWidth: '1px 0 0', borderRadius: stop === 'full' ? 0 : '16px 16px 0 0', boxShadow: stop === 'full' ? 'none' : theme.shadows[8],
          transition: 'height 220ms cubic-bezier(.2,.8,.2,1)',
          '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
          '& [data-panel-bar]': { touchAction: 'none', pt: 0 },
        },
      })}
    >
      <Box
        component="button"
        type="button"
        data-sheet-grip=""
        aria-label={stop === 'half' ? 'Show the list on the whole screen' : 'Show the map and the list'}
        onClick={() => onStop(stop === 'half' ? 'full' : 'half')}
        onKeyDown={byKey}
        sx={{
          display: { xs: 'grid', sm: 'none' }, placeItems: 'center', flexShrink: 0, width: '100%', height: 24, p: 0, border: 0,
          bgcolor: 'transparent', cursor: 'grab', touchAction: 'none',
          '&::before': { content: '""', width: 40, height: 4, borderRadius: 2, bgcolor: 'text.disabled' },
          '&:focus-visible': { outline: '2px solid', outlineOffset: '-4px' },
        }}
      />
      <Box sx={{ flex: '1 1 0', minHeight: 0 }}>{children}</Box>
    </Box>
  );
}
