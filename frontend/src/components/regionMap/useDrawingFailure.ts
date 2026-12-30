import { useCallback, useState } from 'react';

/**
 * Whether this browser cannot draw the main map, told by the map's own failure: asking first
 * (`isWebGLAvailable`) opens a drawing context of its own, 40 ms of a cheap phone. react-map-gl hands on what
 * the map's constructor throws, with no map as its `target`: a refused context, or a browser that throws at the
 * asking. Every other error of the map comes with the map, and goes to the console alone.
 */
export function useDrawingFailure() {
  const [cannotDraw, setCannotDraw] = useState(false);
  const handleMapError = useCallback(({ target, error }: { target: unknown; error: Error }) => {
    console.error(error);
    if (!target) setCannotDraw(true);
  }, []);
  return { cannotDraw, handleMapError };
}
