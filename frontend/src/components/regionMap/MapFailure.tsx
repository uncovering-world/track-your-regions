import { useEffect, useRef, useState } from 'react';
import { useMap } from 'react-map-gl/maplibre';
import type { ErrorEvent as MapErrorEvent, Map as MapLibreMap, MapSourceDataEvent, Source, Tile } from 'maplibre-gl';
import { ReadFailedNote } from '../shared/ReadFailedNote';

/** What an error of a source carries (`SourceErrorEvent` in `useMapFeatureState.ts`), with the piece it was about. */
type PieceError = MapErrorEvent & { sourceId?: string; tile?: Tile };

/** Sources read piece by piece from a server; a shape the page draws itself has none to miss. */
const FROM_A_SERVER = new Set(['vector', 'raster', 'raster-dem']);

/**
 * The pieces of the map that were asked for and did not come, by the source they are of: the borders,
 * the relief, the names or the streets. A piece the map no longer needs is not missed. A server that
 * holds nothing at a piece answers so (404 or 204), and MapLibre reports no error for it.
 */
function followFailures(map: MapLibreMap, tell: (isMissing: boolean) => void) {
  const pieces = new Map<Tile, Source>();
  /** Sources whose own description did not come, so no piece was asked for at all: the streets. */
  const whole = new Set<Source>();
  const isOnMap = (source: Source) => map.getSource(source.id) === source;

  const say = () => {
    for (const [tile, source] of pieces) if (tile.uses === 0 || !isOnMap(source)) pieces.delete(tile);
    for (const source of whole) if (!isOnMap(source)) whole.delete(source);
    tell(pieces.size + whole.size > 0);
  };
  const onError = ({ sourceId, tile }: PieceError) => {
    const source = sourceId === undefined ? undefined : map.getSource(sourceId);
    if (!source || !FROM_A_SERVER.has(source.type)) return;
    if (tile) pieces.set(tile, source);
    else whole.add(source);
    say();
  };
  const onData = ({ tile }: MapSourceDataEvent) => {
    if (pieces.size + whole.size === 0) return;
    pieces.delete(tile as Tile);
    say();
  };
  const askAgain = () => {
    const missing = [...pieces];
    const described = [...whole];
    pieces.clear();
    whole.clear();
    say();
    for (const [tile, source] of missing) if (isOnMap(source)) map.refreshTiles(source.id, [tile.tileID.canonical]);
    for (const source of described) {
      if (isOnMap(source) && 'setUrl' in source && 'url' in source) (source as { setUrl: (url: string) => void; url: string }).setUrl(source.url as string);
    }
  };

  map.on('error', onError);
  map.on('sourcedata', onData);
  // Where the map moves on, what it left is missed no more, though the new pieces may be long in coming.
  map.on('moveend', say);
  map.on('idle', say);
  window.addEventListener('online', askAgain);
  return {
    askAgain,
    stop: () => {
      map.off('error', onError);
      map.off('sourcedata', onData);
      map.off('moveend', say);
      map.off('idle', say);
      window.removeEventListener('online', askAgain);
    },
  };
}

/**
 * Says that part of the map did not load, and asks for it again: by the button, and by itself once the
 * device is back on the network. It stands inside the map, before its sources, to hear their first errors.
 */
export function MapFailure({ onChange }: { onChange: (isMissing: boolean) => void }) {
  const map = useMap().current?.getMap();
  const [isMissing, setIsMissing] = useState(false);
  const askAgain = useRef(() => {});

  useEffect(() => {
    if (!map) return;
    const followed = followFailures(map, setIsMissing);
    askAgain.current = followed.askAgain;
    return followed.stop;
  }, [map]);
  useEffect(() => { onChange(isMissing); }, [isMissing, onChange]);

  if (!isMissing) return null;
  return (
    // Above the map's corner, where the credits of its ground and of an outline have to stay in sight.
    <ReadFailedNote
      onRetry={() => {
        askAgain.current();
        // The button pressed is gone, so the keyboard goes to the map.
        map?.getCanvas().focus({ preventScroll: true });
      }}
      sx={{
        position: 'absolute', zIndex: 2, bottom: 'calc(56px + var(--map-covered, 0px))', left: '50%', transform: 'translateX(-50%)',
        width: 'max-content', maxWidth: 'calc(100% - 32px)', boxShadow: 1,
      }}
    >
      Part of the map did not load.
    </ReadFailedNote>
  );
}
