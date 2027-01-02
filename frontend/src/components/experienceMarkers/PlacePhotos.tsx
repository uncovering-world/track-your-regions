/**
 * The photographs of the places by the streets (ADR-0353 decision 4), each where it covers no name, no other
 * place and nothing that lies over the map (`photoRoom.ts`). They are found once the map is still.
 *
 * Pictures over the map and not in it: Wikimedia's redirect to a thumbnail lets no page read its pixels.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Marker } from 'react-map-gl/maplibre';
import type * as maplibregl from 'maplibre-gl';
import { Box, ButtonBase, useTheme } from '@mui/material';
import { useHoverActions } from '../../hooks/useHoverContext';
import { MAP } from '../../theme/tokens';
import { toThumbnailUrl } from '../../utils/imageUrl';
import { pointPicture } from '../../utils/pointPicture';
import { ImageCreditLine } from '../shared/ImageCreditLine';
import { isPinOfAny, type MarkerData } from './buildMarkers';
import { GROUND_LAYERS } from './groundLayers';
import type { markHoveredGround } from './groundPointer';
import { buildPointHoverData, EMPTY_FC } from './layers';
import { PALE } from './onePerson';
import { LAYER_HIGHLIGHT_POINT, MARKER_LAYERS } from './scene';
import type { previewOfMarker } from './useMarkerInteractions';
import { type Frame, frameOfGround, inOrder, isLarge, PHOTO, type PhotoShown, PHOTOS_FROM, placePhotos, type Side } from './photoRoom';

interface PlacePhotosProps {
  map: maplibregl.Map;
  pins: readonly MarkerData[];
  bestFirst: readonly { id: number }[];
  /** The outlines and lines in hand, by the place that stands on each, wherever its pin is. */
  grounds: Readonly<Record<number, { extent: readonly number[]; geometry?: unknown }>>;
  /** The open place, whose picture its card shows. */
  openId: number | null;
  /** One person's places while the map shows them together: the photographs of the rest stand back. */
  chosen?: ReadonlySet<number>;
  open: (experienceId: number, locationId: number | null) => void;
  /** The pointer or the keyboard has come to a photograph, as to its dot, or has left it. `at` is what the card in the corner stands clear of. */
  point: (pin: MarkerData | null, at?: [longitude: number, latitude: number]) => void;
}

interface PhotosOnMapProps extends Omit<PlacePhotosProps, 'point'> {
  setHoverData: (data: GeoJSON.FeatureCollection) => void;
  /** The map's own two, handed over: imported here, what they share with the circles' code would be a file more on every page. */
  mark: typeof markHoveredGround;
  previewOf: typeof previewOfMarker;
}

/** The photographs, each answering the pointer as its dot does; where the place stands on its ground, the ground is marked. */
export function PhotosOnMap({ setHoverData, mark, previewOf, ...photos }: PhotosOnMapProps) {
  const { map, grounds } = photos;
  const { setHoveredFromMarker, setHoverPreview } = useHoverActions();
  const held = useRef(grounds);
  held.current = grounds;
  const point = useCallback<PlacePhotosProps['point']>((pin, at) => {
    const isDrawn = pin && held.current[pin.locationId ?? pin.experienceId]?.geometry != null;
    mark(map, isDrawn ? [pin.locationId ?? pin.experienceId] : []);
    setHoverData(pin && !isDrawn ? buildPointHoverData([pin.longitude, pin.latitude]) : EMPTY_FC);
    setHoveredFromMarker(pin?.experienceId ?? null, pin?.locationId ?? null);
    setHoverPreview(pin && previewOf(pin, at ?? [pin.longitude, pin.latitude]));
  }, [map, mark, previewOf, setHoverData, setHoveredFromMarker, setHoverPreview]);
  return <PlacePhotos {...photos} point={point} />;
}

export function PlacePhotos({ map, pins, bestFirst, grounds, openId, chosen, open, point }: PlacePhotosProps) {
  const ranked = useMemo(() => inOrder(pins.filter(pin => openId === null || !pin.experienceIds.includes(openId)), bestFirst), [pins, bestFirst, openId]);
  const [shown, setShown] = useState<PhotoShown[]>([]);
  useEffect(() => {
    // A photograph keeps its size while the map changes its own, so it goes until the map is still.
    const clear = () => setShown(was => (was.length === 0 ? was : []));
    const look = () => setShown((was) => {
      const now = map.getZoom() < PHOTOS_FROM ? [] : photosOn(map, ranked, grounds, was);
      return isSame(was, now) ? was : now;
    });
    map.on('zoomstart', clear);
    map.on('idle', look);
    if (!map.isMoving()) look();
    return () => { map.off('zoomstart', clear); map.off('idle', look); };
  }, [map, ranked, grounds]);
  return shown.map(photo => <Photo key={photo.pin.id} photo={photo} isPale={chosen !== undefined && !isPinOfAny(photo.pin, chosen)} open={open} point={pin => point(pin, pin ? besideCard(map, photo) : undefined)} />);
}

const isSame = (was: readonly PhotoShown[], now: readonly PhotoShown[]) => was.length === now.length
  && now.every(({ pin, offset }, i) => pin === was[i].pin && offset.join() === was[i].offset.join());

/** The place a feature of the map is of: a part is a place of its own, though its pin names its whole too. */
const placeOf = ({ placeId, locationId, experienceId }: Record<string, unknown>) => Number(placeId ?? locationId ?? experienceId);
/** Whether a pin stands for a place: its own, or another object's at the same point. */
const isOf = (pin: MarkerData, place: number) => place === (pin.locationId ?? pin.experienceId)
  || (place !== pin.experienceId && pin.experienceIds.includes(place));

function photosOn(map: maplibregl.Map, ranked: readonly MarkerData[], grounds: PlacePhotosProps['grounds'], was: readonly PhotoShown[]): PhotoShown[] {
  const bounds = map.getBounds();
  const inView = ranked.filter(pin => bounds.contains([pin.longitude, pin.latitude]));
  // Every name on the map, and every place on it.
  const names = map.getLayersOrder().filter(id => map.getLayer(id)?.type === 'symbol');
  const layers = [...names, ...[...MARKER_LAYERS, LAYER_HIGHLIGHT_POINT, ...GROUND_LAYERS].filter(id => map.getLayer(id))];
  const covers = (room: Frame, pin: MarkerData) =>
    map.queryRenderedFeatures([[room.left, room.top], [room.right, room.bottom]], { layers }).some(({ properties, geometry }) => {
      const place = placeOf(properties);
      if (isOf(pin, place)) return false;
      // On a corner of an old town's wide outline a photograph hides nothing of it.
      const ground = geometry.type.endsWith('Polygon') && grounds[place];
      return !(ground && isLarge(frameOfGround(ground.extent, at => map.project(at))));
    });
  return placePhotos(inView, at => map.project(at), (room, pin) => isBareMap(map, room) && !covers(room, pin), was);
}

/** Whether nothing of the page lies over the map in a frame: the buttons, the credits, a phone's sheet. */
function isBareMap(map: maplibregl.Map, { left, top, right, bottom }: Frame): boolean {
  const around = map.getCanvasContainer();
  // Of the map's own box: the canvas's wrapper has no height.
  const from = map.getContainer().getBoundingClientRect();
  return [left, (left + right) / 2, right].every(x => [top, (top + bottom) / 2, bottom].every((y) => {
    if (x < 0 || y < 0 || x > from.width || y > from.height) return false;
    const over = document.elementFromPoint(from.left + x, from.top + y);
    return over !== null && around.contains(over);
  }));
}

/** Where a photograph and its dot come nearest the card's corner, the lower left one: the card, clear of that, covers neither. */
function besideCard(map: maplibregl.Map, { pin, offset: [x, y] }: PhotoShown): [number, number] {
  const dot = map.project([pin.longitude, pin.latitude]);
  const { lng, lat } = map.unproject([dot.x + Math.min(0, x - PHOTO.width / 2), dot.y + Math.max(0, y)]);
  return [lng, lat];
}

/** The corner of paper that points at the place, by the side the photograph stands on. */
const CORNER: Record<Side, object | null> = {
  above: { bottom: -4, left: 'calc(50% - 5px)' },
  below: { top: -4, left: 'calc(50% - 5px)' },
  right: { left: -4, top: 'calc(50% - 5px)' },
  left: { right: -4, top: 'calc(50% - 5px)' },
  on: null,
};

function Photo({ photo: { pin, url, side, offset }, isPale, open, point }: { photo: PhotoShown; isPale: boolean; open: PlacePhotosProps['open']; point: (pin: MarkerData | null) => void }) {
  const paper = MAP[useTheme().palette.mode].road;
  const [isHere, setIsHere] = useState(false);
  const pointed = useRef(false);
  const tell = (isOn: boolean) => {
    if (pointed.current === isOn) return;
    pointed.current = isOn;
    point(isOn ? pin : null);
  };
  // A photograph that goes from under the pointer sends no leave.
  const tellRef = useRef(tell);
  tellRef.current = tell;
  useEffect(() => () => tellRef.current(false), []);
  return (
    <Marker longitude={pin.longitude} latitude={pin.latitude} offset={offset}>
      <Box
        // The map under a photograph hears nothing of it, else a press would open the ground it lies on as well.
        onClick={event => event.stopPropagation()}
        onMouseMove={event => event.stopPropagation()}
        onMouseEnter={() => tell(true)}
        onMouseLeave={() => tell(false)}
        sx={{
          position: 'relative', width: PHOTO.width, height: PHOTO.height, visibility: isHere ? 'visible' : 'hidden', filter: 'drop-shadow(0 1px 2px rgba(30, 22, 10, 0.5))',
          ...(isPale && { opacity: PALE, '&:hover, &:focus-within': { opacity: 1 } }),
        }}
      >
        {CORNER[side] && <Box sx={{ position: 'absolute', width: 10, height: 10, transform: 'rotate(45deg)', bgcolor: paper, ...CORNER[side] }} />}
        <ButtonBase
          aria-label={pin.words.title}
          onClick={() => open(pin.experienceId, pin.locationId)}
          onFocus={event => event.target.matches(':focus-visible') && tell(true)}
          onBlur={() => tell(false)}
          sx={{ position: 'relative', width: 1, height: 1, border: `3px solid ${paper}`, borderRadius: '3px', bgcolor: paper }}
        >
          <Box component="img" src={toThumbnailUrl(url, 250)} alt="" onLoad={() => setIsHere(true)} sx={{ width: 1, height: 1, objectFit: 'cover', display: 'block' }} />
        </ButtonBase>
        {isHere && <ImageCreditLine credit={pointPicture(pin.experience, pin.location).imageCredit} surface="badge" />}
      </Box>
    </Marker>
  );
}
