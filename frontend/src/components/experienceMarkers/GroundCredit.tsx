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
 * An outline a curator took from a Commons map file is credited by that file
 * and its licence (`OutlineCredit`, ADR-0354), beside OpenStreetMap's credit
 * where both are on screen and alone where no other ground is.
 *
 * It asks the map what is drawn each time the map comes to rest (`idle`), so a
 * pan or a zoom that takes the last outline off screen takes the credit too.
 * Its own component with its own state: the map's sources are rendered by the
 * parent, and a credit that re-rendered them would rebuild every layer.
 */

import { Fragment, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Box, Typography } from '@mui/material';
import type { CommonsOutline } from '@tyr/shared/outlineCredits';
import { mapOverlaySurface } from '../../theme/mapOverlay';
import type * as maplibregl from 'maplibre-gl';
import { OsmCreditLink } from '../shared/OsmCreditLink';
import { OutlineCredit } from '../shared/OutlineCredit';
import { GROUND_LAYERS } from './groundLayers';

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

/** The credit in the corner: its words, whether OpenStreetMap drew any of it, and the Commons files that drew the rest. */
interface Credit { words: string; osm: boolean; files: CommonsOutline[] }

/** The credit of what the map draws in view, or null where it draws no outline and no line. */
function creditOn(map: maplibregl.Map): Credit | null {
  const layers = GROUND_LAYERS.filter(id => map.getLayer(id));
  if (layers.length === 0) return null;
  const areas = new Set<unknown>();
  const lines = new Set<unknown>();
  const files = new Map<string, CommonsOutline>();
  let osm = false;
  for (const { properties } of map.queryRenderedFeatures({ layers })) {
    (properties?.shape === 'line' ? lines : areas).add(properties?.experienceId);
    if (properties?.commonsFile) files.set(properties.commonsFile, { file: properties.commonsFile, licence: properties.commonsLicence });
    else osm = true;
  }
  const words = groundCreditWords({ areas: areas.size, lines: lines.size });
  return words === null ? null : { words, osm, files: [...files.values()].sort((a, b) => a.file.localeCompare(b.file)) };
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
  const [credit, setCredit] = useState<Credit | null>(null);
  const [corner, setCorner] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!map) return undefined;
    const control = cornerControl();
    map.addControl(control, 'bottom-right');
    setCorner(control.element);
    // The credit already shown is kept, so a pan that changes nothing draws nothing again.
    const look = () => setCredit((shown) => {
      const now = creditOn(map);
      return JSON.stringify(now) === JSON.stringify(shown) ? shown : now;
    });
    look();
    map.on('idle', look);
    return () => {
      map.off('idle', look);
      map.removeControl(control);
      setCorner(null);
    };
  }, [map]);

  if (credit === null || corner === null) return null;
  return createPortal(
    // The theme's surface under the theme's text, as the attribution beside it
    // (#2774): a fixed white ground under the dark theme's light text was a
    // credit nobody could read, and this one must be read without a click.
    <Box sx={{ px: '5px', borderRadius: '3px', bgcolor: mapOverlaySurface(0.85) }}>
      <Typography variant="caption" color="text.secondary">
        {`${credit.words} `}
        {credit.osm && <OsmCreditLink />}
        {credit.files.map((commons, index) => (
          <Fragment key={commons.file}>
            {(credit.osm || index > 0) && ' · '}
            <OutlineCredit commons={commons} />
          </Fragment>
        ))}
      </Typography>
    </Box>,
    corner,
  );
}
