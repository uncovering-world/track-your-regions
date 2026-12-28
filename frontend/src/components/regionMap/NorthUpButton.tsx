import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { Box, IconButton, Tooltip, type SxProps, type Theme } from '@mui/material';
import { mapButtonLook } from './mapButtonLook';

/** Less than this is not seen as a turn or a tilt, in degrees. */
const STRAIGHT_WITHIN = 0.5;

const isStraight = (map: maplibregl.Map) => Math.abs(map.getBearing()) < STRAIGHT_WITHIN && map.getPitch() < STRAIGHT_WITHIN;

/**
 * The way back from a map turned or tilted (#3701): a needle that shows where north is, there only
 * while the map is not straight. A press puts north up and lays the map flat, and what stands in its
 * middle stays there. The needle follows the hand past React, since a turn tells every frame.
 */
export function NorthUpButton({ map }: { map: maplibregl.Map | null }) {
  const [shown, setShown] = useState(false);
  const needle = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!map) return;
    const follow = () => {
      setShown(!isStraight(map));
      if (needle.current) needle.current.style.setProperty('--turn', northAt(map));
    };
    follow();
    map.on('rotate', follow);
    map.on('pitch', follow);
    return () => {
      map.off('rotate', follow);
      map.off('pitch', follow);
    };
  }, [map]);

  if (!map || !shown) return null;
  return (
    <Tooltip title="Straighten the map" placement="left">
      <IconButton
        aria-label="Straighten the map, north up"
        sx={[mapButtonLook, { width: 42, height: 42, p: 0 }] as SxProps<Theme>}
        onClick={() => {
          map.resetNorthPitch();
          // The button leaves with the turn, so the keyboard goes on from the map.
          map.getCanvas().focus({ preventScroll: true });
        }}
      >
        <Box
          component="svg" ref={needle} viewBox="-17 -17 34 34" aria-hidden
          sx={{ width: 34, height: 34, color: 'text.primary' }} style={{ '--turn': northAt(map) } as CSSProperties}
        >
          <g style={{ transform: 'rotate(var(--turn))' }}>
            <path d="M0-7.5 4 3H-4Z" fill="currentColor" />
            <path d="M0 13.5 4 3H-4Z" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          </g>
          {/* The letter goes round with the needle's tip and stays upright. */}
          <path
            d="M-2.6 3V-3L2.6 3V-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round"
            style={{ transform: 'rotate(var(--turn)) translateY(-12.5px) rotate(calc(-1 * var(--turn)))' }}
          />
        </Box>
      </IconButton>
    </Tooltip>
  );
}

/** Where north lies on the screen, clockwise from its top. */
const northAt = (map: maplibregl.Map) => `${-map.getBearing()}deg`;
