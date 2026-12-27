/**
 * Which kind of place the world map draws (#910), or that it draws none (#3101), top left on the map until a region is chosen.
 *
 * The count beside a kind is of its **places** as the catalogue counts them everywhere (`GET
 * /api/experiences/kinds`); the map draws a serial site at each of its parts, so it shows more pins.
 */

import { useEffect, useRef } from 'react';
import { Box } from '@mui/material';
import { mapOverlaySurface } from '../../theme/mapOverlay';
import { ChoiceMenu } from '../shared/ChoiceMenu';
import type { WorldLayerState } from './useWorldLayer';

/**
 * How far down the map's own chrome reaches, as a CSS variable on the map pane. The hover preview
 * card takes this corner when the place pointed at lies in the bottom left one, and stands below what is here.
 */
const CHROME_BOTTOM_VAR = '--tyr-map-chrome-bottom';

export function WorldLayerControls({ world: { kinds, kindId, setKind, hidden, hide } }: { world: WorldLayerState }) {
  const control = useRef<HTMLDivElement>(null);
  const isDrawn = kinds.length > 0;

  useEffect(() => {
    const element = control.current;
    const pane = element?.offsetParent as HTMLElement | null;
    if (!element || !pane) return undefined;
    const publish = () => {
      pane.style.setProperty(CHROME_BOTTOM_VAR, `${Math.round(element.offsetTop + element.offsetHeight)}px`);
    };
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    return () => {
      observer.disconnect();
      pane.style.removeProperty(CHROME_BOTTOM_VAR);
    };
  }, [isDrawn]);

  // Nothing to choose between until the kinds have answered.
  if (!isDrawn) return null;

  return (
    <Box ref={control} role="group" aria-label="Places on the map" sx={{ position: 'absolute', top: 16, left: 16, zIndex: 2 }}>
      <ChoiceMenu
        label={hidden ? 'No places' : kinds.find(kind => kind.id === kindId)?.name ?? 'All kinds of places'}
        options={[
          { key: 'all', label: 'All kinds of places', on: kindId === null && !hidden, pick: () => setKind(null) },
          ...kinds.map(kind => ({
            key: String(kind.id), label: kind.name, count: Number(kind.experience_count), on: kind.id === kindId, pick: () => setKind(kind.id),
          })),
        ]}
        last={{ key: 'none', label: 'No places', on: hidden, pick: hide }}
        sx={{ bgcolor: mapOverlaySurface(0.95), '&:hover': { bgcolor: 'background.paper' } }}
      />
    </Box>
  );
}
