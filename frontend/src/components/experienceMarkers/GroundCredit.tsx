/**
 * The credit an outline or a line drawn on the map carries (#2652).
 *
 * A square's outline and a bridge's line are OpenStreetMap's work under ODbL,
 * and ADR-0059 decision 3 asks for "© OpenStreetMap contributors" wherever that
 * data is shown, near it and visible without interaction. The basemap's own
 * attribution corner answers for the tiles, not for what is drawn over them, so
 * this is its own line, in the map's corner while an outline or a line is on
 * screen, and nothing otherwise: a credit beside nothing credits nobody, the
 * rule `ExtentLine` follows on a card. It is a control of the map's own corner,
 * set over the basemap's attribution, so on a phone, where that attribution
 * spans the map's width, the two stack rather than one covering the other.
 *
 * It asks the map what is drawn each time the map comes to rest (`idle`), so a
 * pan or a zoom that takes the last outline off screen takes the credit too.
 * Its own component with its own state: the map's sources are rendered by the
 * parent, and a credit that re-rendered them would rebuild every layer.
 */

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Box, Link, Typography } from '@mui/material';
import { mapOverlaySurface } from '../../theme/mapOverlay';
import type * as maplibregl from 'maplibre-gl';
import { LAYER_GROUND_FILL, LAYER_GROUND_LINE } from './groundLayers';

/** What is drawn: how many outlines and how many lines are on screen. */
interface Drawn { areas: number; lines: number }

/** The words before the credit: "Outline", "Lines", "Outline and line". */
export function groundCreditWords({ areas, lines }: Drawn): string | null {
  const named = (count: number, word: string) => (count > 1 ? `${word}s` : word);
  const words = [
    areas > 0 ? named(areas, 'outline') : null,
    lines > 0 ? named(lines, 'line') : null,
  ].filter((word): word is string => word !== null).join(' and ');
  return words === '' ? null : words.charAt(0).toUpperCase() + words.slice(1);
}

/** How many places' outlines and lines the map draws in view. */
function drawnOn(map: maplibregl.Map): Drawn {
  const layers = [LAYER_GROUND_FILL, LAYER_GROUND_LINE].filter(id => map.getLayer(id));
  if (layers.length === 0) return { areas: 0, lines: 0 };
  const areas = new Set<unknown>();
  const lines = new Set<unknown>();
  for (const feature of map.queryRenderedFeatures({ layers })) {
    (feature.properties?.shape === 'line' ? lines : areas).add(feature.properties?.experienceId);
  }
  return { areas: areas.size, lines: lines.size };
}

/** A control in the map's bottom-right corner that holds whatever is portalled into it. */
function cornerControl(): maplibregl.IControl & { element: HTMLDivElement } {
  const element = document.createElement('div');
  element.className = 'maplibregl-ctrl';
  return {
    element,
    onAdd: () => element,
    onRemove: () => { element.remove(); },
  };
}

export function GroundCredit({ map }: { map: maplibregl.Map | null | undefined }) {
  const [words, setWords] = useState<string | null>(null);
  const [corner, setCorner] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!map) return undefined;
    const control = cornerControl();
    map.addControl(control, 'bottom-right');
    setCorner(control.element);
    const look = () => setWords(groundCreditWords(drawnOn(map)));
    look();
    map.on('idle', look);
    return () => {
      map.off('idle', look);
      map.removeControl(control);
      setCorner(null);
    };
  }, [map]);

  if (words === null || corner === null) return null;
  return createPortal(
    // The theme's surface under the theme's text, as the attribution beside it
    // (#2774): a fixed white ground under the dark theme's light text was a
    // credit nobody could read, and this one must be read without a click.
    <Box sx={{ px: '5px', borderRadius: '3px', bgcolor: mapOverlaySurface(0.85) }}>
      <Typography variant="caption" color="text.secondary">
        {`${words} `}
        <Link
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noopener noreferrer"
          color="inherit"
          underline="hover"
        >
          © OpenStreetMap contributors
        </Link>
      </Typography>
    </Box>,
    corner,
  );
}
