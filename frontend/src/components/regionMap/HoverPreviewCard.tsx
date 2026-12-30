/**
 * The card that names what the pointer is over, drawn on top of the map.
 *
 * Its own component, and its own subscriber to the hover context, so that the
 * map does not have to be. Read as `hoverPreview` in `RegionMapVT` and rendered
 * inline, a mouse move across a list of places re-renders the
 * whole map — react-map-gl reconciling every `<Source>` and `<Layer>` per event,
 * which on the Historic Centre of Saint Petersburg's 112 places is seconds of
 * lag between the pointer and the ring. Here, the only thing a hover re-renders
 * on the map side is this card.
 *
 * It keeps one corner, so the eye knows where to look, and leaves the dot its
 * ring alone: a card or a name at the dot covers the places round it (#3722).
 * It still needs the map, which says whether the place lies in that corner.
 */

import { useEffect, useMemo, useState } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { Box, Typography, alpha, keyframes } from '@mui/material';
import type { MapRef } from 'react-map-gl/maplibre';
import { useHoverSelector, type HoverPreview } from '../../hooks/useHoverContext';
import { useWholePreview } from './useWholePreview';
import { HoverPictures, HoverPicturesCredit } from './HoverPictures';
import { placePersonOf, type PlacePerson } from '../shared/placePerson';
import { useExperienceContext } from '../../hooks/useExperienceContext';
import { extractImageUrl, toThumbnailUrl } from '../../utils/imageUrl';
import { pictureOfObjectWords } from '../../utils/pointPicture';
import { ImageCreditLine } from '../shared/ImageCreditLine';
import { PlaceSubtitle } from '../shared/PlaceSubtitle';
import { PlaceTitleLine } from '../shared/PlaceTitle';
import { TreasuresInsideChip } from '../shared/TreasuresInsideChip';
import { FindsOnViewChip } from '../shared/FindsOnViewChip';
import { HoverMarks } from '../shared/OpeningMarks';
import { useVisitedExperiences } from '../../hooks/useVisitedExperiences';
import { GroundPlacesList, PLACES_LISTED } from '../experienceMarkers/GroundChooser';

/**
 * The card's entrance, defined next to the thing that plays it.
 *
 * A `<style>` block inside `RegionMapVT` would work only while that component
 * is the sole renderer and the block renders unconditionally. This component is
 * exported and standalone: a second caller would get a card that appears with
 * no animation and no error to say why.
 */
const cardIn = keyframes`
  from { opacity: 0; transform: translateY(8px) scale(0.98); }
  to { opacity: 1; transform: translateY(0) scale(1); }
`;

const WIDTH = 260;
/** The height a picture is given while it is on its way: that of most of them, three high to four or five wide. */
const FRAME = 172;
const EDGE = 16;
/** The tallest the card gets with its picture, and the ring round a dot. */
const TALLEST = 340;
/** With a list of the places under the pointer: its picture, credit and hint, and a row for each and for how many more there are. */
const tallestList = (places: number) => 230 + 40 * Math.min(places, PLACES_LISTED + 1);
const RING = 24;

/** The card's own corner, beside the list and clear of the map's buttons, and above its credits. */
const CORNER = { left: EDGE, bottom: 'calc(32px + var(--map-covered, 0px))' } as const;
/** Where it stands aside to. The world layer's controls say how far down they reach. */
const ABOVE = { left: EDGE, top: 'calc(var(--tyr-map-chrome-bottom, 8px) + 8px)' } as const;
/** How far down that is at the most. */
const CHROME = 72;
/** And where a card so tall that it would reach the place from above too goes: under the map's buttons, across the map. */
const ACROSS = { right: EDGE, bottom: CORNER.bottom } as const;
type Stand = typeof CORNER | typeof ABOVE | typeof ACROSS;

/** The first place for a card this tall where it leaves this point of the map in sight; its corner where a narrow map has none. */
function standClearOf(map: maplibregl.Map, { x, y }: { x: number; y: number }, tallest: number): Stand {
  const { clientWidth, clientHeight } = map.getCanvas();
  const isLow = y > clientHeight - (map.getPadding().bottom ?? 0) - EDGE * 2 - tallest - RING;
  if (x >= EDGE + WIDTH + RING || !isLow) return CORNER;
  if (y > CHROME + tallest + RING) return ABOVE;
  return x < clientWidth - EDGE - WIDTH - RING ? ACROSS : CORNER;
}

/**
 * Where the card stands: in its corner, or aside where the pointer is there or, with the pointer off the
 * map and on a row of the list, the place is. Along an outline the pointer moves while the place's point,
 * where it came in, stays.
 */
function useStand(preview: HoverPreview | null, map: maplibregl.Map | undefined): Stand {
  const [pointed, setPointed] = useState<Stand | null>(null);
  const shown = preview !== null;
  const listed = preview?.placesHere?.length ?? 0;
  const tallest = listed > 1 ? tallestList(listed) : TALLEST;
  useEffect(() => {
    if (!map || !shown) return undefined;
    const follow = (event: maplibregl.MapMouseEvent) => setPointed(standClearOf(map, event.point, tallest));
    const forget = () => setPointed(null);
    map.on('mousemove', follow);
    map.on('mouseout', forget);
    return () => {
      map.off('mousemove', follow);
      map.off('mouseout', forget);
      forget();
    };
  }, [map, shown, tallest]);
  if (pointed !== null || !preview || !map) return pointed ?? CORNER;
  return standClearOf(map, map.project([preview.longitude, preview.latitude]), tallest);
}

/**
 * Whose face stands for the place named (#3836), from its row in the region's list, or as the world
 * layer read it with the photo. A part's card is of the part, which is nobody's.
 */
function usePerson(preview: HoverPreview | null): PlacePerson | null {
  const { getExperienceById, portraits } = useExperienceContext();
  if (!preview || preview.words?.isPart) return null;
  const row = getExperienceById(preview.experienceId);
  return preview.person ?? (row ? placePersonOf({ name: row.name, people: row.marked_lives ?? [] }, portraits) : null);
}

interface HoverPreviewCardProps {
  mapRef: React.RefObject<MapRef | null>;
  mapLoaded: boolean;
}

export function HoverPreviewCard({ mapRef, mapLoaded }: HoverPreviewCardProps) {
  // The store holds this object, so the selector hands back the same reference
  // until the preview itself changes — which is what keeps the card still while
  // the pointer crosses places of the object it already describes.
  const { preview: hoverPreview, waits } = useWholePreview(useHoverSelector(s => s.hoverPreview));

  // Held as *which* picture failed, not as a flag: this card stays mounted while
  // the pointer crosses objects, so a flag would blank every picture after the
  // first refusal — and four of these URLs in five refuse (#557).
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  // The picture that has come: until then its frame is kept, or the words under it would jump up and back.
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const image = useMemo(() => {
    if (!hoverPreview) return null;
    const imageUrl = extractImageUrl(hoverPreview.imageUrl);
    const url = imageUrl ? toThumbnailUrl(imageUrl, 720) : null;
    return url && url !== failedUrl ? url : null;
  }, [hoverPreview, failedUrl]);

  const heldPerson = usePerson(hoverPreview);
  const [failedFace, setFailedFace] = useState<string | null>(null);
  const person = heldPerson?.portrait.image_url === failedFace ? null : heldPerson;
  // Its frame is kept only for a photo the place has.
  const photoWaits = waits && !image && Boolean(hoverPreview?.apart?.has_picture);

  const stand = useStand(hoverPreview, mapLoaded ? mapRef.current?.getMap() : undefined);
  // Put away with Escape for as long as the pointer stays: the preview of the same place may be written
  // again meanwhile, when its outline comes in.
  const [putAway, setPutAway] = useState<string | null>(null);
  const target = hoverPreview && `${hoverPreview.experienceId}:${hoverPreview.locationId ?? ''}`;
  if (putAway !== null && putAway !== target) setPutAway(null);
  useEffect(() => {
    if (target === null) return undefined;
    const away = (event: KeyboardEvent) => { if (event.key === 'Escape') setPutAway(target); };
    window.addEventListener('keydown', away);
    return () => window.removeEventListener('keydown', away);
  }, [target]);

  if (!hoverPreview || putAway === target) return null;

  return (
    <Box
      data-hover-card=""
      sx={{
        position: 'absolute',
        ...stand,
        zIndex: 3,
        width: WIDTH,
        maxWidth: 'calc(100% - 32px)',
        // The theme's surface, so the card's text is read on it in either theme.
        bgcolor: theme => alpha(theme.palette.background.paper, 0.97),
        backdropFilter: 'blur(10px)',
        border: 1,
        borderColor: 'divider',
        borderRadius: 2,
        overflow: 'hidden',
        boxShadow: '0 10px 30px rgba(0,0,0,0.20)',
        pointerEvents: 'none',
        // Late, so that a pointer crossing a crowd of dots flashes no cards; from one dot straight to
        // the next the card stays mounted and only its words change.
        animation: `${cardIn} 170ms cubic-bezier(0.2, 0.8, 0.2, 1) 100ms backwards`,
      }}
    >
      {person && (
        <HoverPictures
          person={person}
          photo={image}
          photoWaits={photoWaits}
          photoAlt={hoverPreview.experienceName}
          onPhotoFail={() => setFailedUrl(image)}
          onPortraitFail={() => setFailedFace(person.portrait.image_url)}
        />
      )}
      {!person && waits && !image && <Box data-frame="" sx={{ height: FRAME, backgroundColor: 'action.hover' }} />}
      {!person && image && (
        <Box
          component="img"
          // Keyed on the address: another object mounts a fresh <img>, which shows
          // nothing until its own picture decodes, where a reused one keeps drawing
          // the last object's photograph meanwhile (#844).
          key={image}
          src={image}
          alt={(hoverPreview.pictureOfObject ? null : hoverPreview.words?.title) ?? hoverPreview.experienceName}
          sx={{
            width: '100%',
            maxHeight: 180,
            minHeight: loadedUrl === image ? undefined : FRAME,
            objectFit: 'contain',
            display: 'block',
            backgroundColor: 'action.hover',
          }}
          onLoad={() => setLoadedUrl(image)}
          onError={() => setFailedUrl(image)}
        />
      )}
      <Box sx={{ p: 1, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
        {/* Outlines overlap under the pointer: every place there, under the
            first one's picture, and a click asks which (#2776). */}
        {hoverPreview.placesHere && hoverPreview.placesHere.length > 1
          ? <GroundPlacesList places={hoverPreview.placesHere} />
          : <OnePlace preview={hoverPreview} waits={waits} />}
        {/* The largest picture the map ever shows, so the licence condition
            applies here as much as on the detail panel: the author is named
            wherever the work appears. */}
        {image && hoverPreview.pictureOfObject && hoverPreview.locationName && (
          // A part with no picture of its own shows the whole site's, and says
          // so where the credit is read (#1270): one pile dwelling's photograph
          // standing for another's is the claim this would otherwise make.
          <Typography variant="caption" sx={{ color: 'text.secondary', lineHeight: 1.2 }}>
            {pictureOfObjectWords(hoverPreview.castGroup === true, 'part')}
          </Typography>
        )}
        {person
          ? <HoverPicturesCredit person={person} photo={image} photoWaits={photoWaits} photoCredit={hoverPreview.imageCredit} />
          : image && <ImageCreditLine credit={hoverPreview.imageCredit} surface="line" />}
      </Box>
    </Box>
  );
}

/** The card's body for one place: what a pin's hover names. */
function OnePlace({ preview: hoverPreview, waits }: { preview: HoverPreview; waits: boolean }) {
  const { title, under } = hoverPreview.words ?? { title: hoverPreview.experienceName, under: hoverPreview.locationName };
  return (
    <>
      <PlaceTitleLine name={title} variant="subtitle2" sx={{ fontWeight: 700, lineHeight: 1.2 }} />
      <PlaceSubtitle subtitle={hoverPreview.subtitle} saysWho={hoverPreview.saysWho} />
      {waits && hoverPreview.subtitle === null && hoverPreview.apart?.subtitle === undefined && <Typography aria-hidden variant="caption" sx={{ lineHeight: 1.3 }}>{'\u00a0'}</Typography>}
      {under && (
        // Two lines, since a World Heritage site's name is long and this is where a part says it.
        <Typography variant="caption" sx={{ color: 'text.secondary', lineHeight: 1.3, display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden', overflowWrap: 'anywhere' }}>
          {under}
        </Typography>
      )}
      <HoverMarks marks={hoverPreview.marks} />
      {hoverPreview.castGroup && <SeenWorkLine experienceId={hoverPreview.experienceId} />}
      {Boolean(hoverPreview.kindName || hoverPreview.treasureCount || hoverPreview.findsCount) && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
          {hoverPreview.kindName && (
            <Typography variant="caption" sx={{ color: 'text.secondary', opacity: 0.85 }} noWrap>
              {hoverPreview.kindName}
            </Typography>
          )}
          <TreasuresInsideChip count={hoverPreview.treasureCount} kindId={hoverPreview.kindId} />
          <FindsOnViewChip count={hoverPreview.findsCount} />
        </Box>
      )}
    </>
  );
}

/**
 * "You have seen it" on a cast's pin of a work the traveller has seen at any
 * one cast (ADR-0232 decision 4): *Maman*'s pin in Minato, after a tick in
 * Bilbao. Nothing for a work not seen, nor for a visitor not signed in. Its own
 * component, so the visit read is asked only of a work cast more than once.
 */
function SeenWorkLine({ experienceId }: { experienceId: number }) {
  const { visitedStatusOf } = useVisitedExperiences();
  if (visitedStatusOf(experienceId) !== 'visited') return null;
  return (
    <Typography variant="caption" sx={{ color: 'success.main', fontWeight: 600, lineHeight: 1.2 }}>
      You have seen it
    </Typography>
  );
}
